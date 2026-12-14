/**
 * The DEV fakes mirror the native modules (ADR-0001 A4 §11.1–§11.4,
 * §11.9; ADR-0004 §8; ADR-0005 §7), so the app's Jest tests exercise the
 * same behaviours: method sets equal to the Flow specs, closed codes,
 * pins_pending, one-call 30 s windows, background, backoff, the permanent
 * agent lock, setPin authorization and reuse rules, ref provenance, the
 * persisted lookup limit and persistence across a restart.
 * Fictitious values only.
 */
import fs from 'fs';
import path from 'path';
import {
  ADMIN_EVENT_ID,
  ADMIN_PIN,
  AGENT_EVENT_ID,
  AGENT_PIN,
  fakePhone,
  SUPERVISOR_PIN,
  testEvent,
} from '../test-utils/flow';

const CONFIG = Object.freeze({
  name: 'Test Event',
  eventDate: '2026-12-08',
  minAge: 21,
  cap: 1,
  display: 'ticket',
  supervisorContact: null,
});
const ID = '99999-1234567-1';

const codeOf = p =>
  p.then(
    () => 'resolved',
    e => e.code,
  );

const agentPhone = (extra, opts) =>
  fakePhone({
    events: [testEvent(AGENT_EVENT_ID, 'agent', extra)],
    active: AGENT_EVENT_ID,
    ...opts,
  });
const adminPhone = extra =>
  fakePhone({
    events: [testEvent(ADMIN_EVENT_ID, 'admin', extra)],
    active: ADMIN_EVENT_ID,
  });

/** `+name:` members of a codegen Flow spec. */
function specMethods(file) {
  const src = fs.readFileSync(
    path.join(__dirname, '../src/native', file),
    'utf8',
  );
  return [...src.matchAll(/^\s+\+(\w+):/gm)].map(m => m[1]).sort();
}

describe('method sets equal the native Flow specs', () => {
  it('PakStore and PakAuth', () => {
    const { services } = fakePhone();
    expect(Object.keys(services.pakStore).sort()).toEqual(
      specMethods('NativePakStore.js'),
    );
    expect(Object.keys(services.pakAuth).sort()).toEqual(
      specMethods('NativePakAuth.js'),
    );
  });

  it('PakEvent: only A4 §11.2 names', () => {
    const { services } = fakePhone();
    expect(Object.keys(services.pakEvent).sort()).toEqual([
      'abandonEvent',
      'createEvent',
      'getPairedDevices',
    ]);
  });
});

describe('createEvent / getActiveEvent', () => {
  it('creates the admin event as A01 with its two PINs, A4 shape', async () => {
    const { services } = fakePhone();
    const { pakEvent, pakStore } = services;
    expect(await pakStore.getActiveEvent()).toBeNull();
    const r = await pakEvent.createEvent(CONFIG, ADMIN_PIN, SUPERVISOR_PIN);
    expect(r.deviceCode).toBe('A01');
    expect(r.eventId).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(await pakStore.getActiveEvent()).toEqual({
      eventId: r.eventId,
      mode: 'admin',
      deviceCode: 'A01',
      state: 'active',
      name: 'Test Event',
      eventDate: '2026-12-08',
      minAge: 21,
      cap: 1,
      display: 'ticket',
      expiredCards: 'refuse',
      rulesLocked: false,
      supervisorContact: null,
      fingerprint: r.fingerprint,
      // A01's agent PIN is set later, under a window (§11.9 item 2).
      pinsSet: { admin: true, agent: false, supervisor: true },
    });
    expect(
      await codeOf(pakEvent.createEvent(CONFIG, ADMIN_PIN, SUPERVISOR_PIN)),
    ).toBe('E_EVENT_EXISTS');
  });

  it('rejects with A4 codes, nothing created', async () => {
    const create = (...a) => fakePhone().services.pakEvent.createEvent(...a);
    expect(await codeOf(create(CONFIG, null, null))).toBe('E_PIN_FORMAT');
    expect(await codeOf(create(CONFIG, '12', SUPERVISOR_PIN))).toBe(
      'E_PIN_FORMAT',
    );
    expect(await codeOf(create(CONFIG, '2468', '2468'))).toBe('E_PIN_REUSED');
    expect(
      await codeOf(create({ ...CONFIG, acceptExpired: true }, '1357', '2468')),
    ).toBe('E_STORE_INVALID_VALUE');
    const failing = fakePhone({ failCreateWith: 'E_KEYSTORE_NOT_HARDWARE' });
    expect(
      await codeOf(
        failing.services.pakEvent.createEvent(CONFIG, '1357', '2468'),
      ),
    ).toBe('E_KEYSTORE_NOT_HARDWARE');
    expect(await failing.services.pakStore.getActiveEvent()).toBeNull();
  });

  it('no screen lock: E_DEVICE_NOT_SECURE everywhere (H1)', async () => {
    const { services, device } = agentPhone();
    device.secure = false;
    for (const p of [
      services.pakStore.getActiveEvent(),
      services.pakStore.getCounts(AGENT_EVENT_ID),
      services.pakAuth.verifyPin(AGENT_EVENT_ID, 'agent', AGENT_PIN),
      services.scanner.hmacReference(AGENT_EVENT_ID, ID),
    ]) {
      expect(await codeOf(p)).toBe('E_DEVICE_NOT_SECURE');
    }
  });

  it('unknown or malformed event ids', async () => {
    const { pakStore, pakAuth } = agentPhone().services;
    expect(await codeOf(pakStore.getCounts('nope'))).toBe('E_INVALID_ARGUMENT');
    expect(await codeOf(pakStore.getCounts('UnknownEvent0000000000'))).toBe(
      'E_EVENT_NOT_FOUND',
    );
    expect(
      await codeOf(pakAuth.verifyPin(AGENT_EVENT_ID, 'admin', ADMIN_PIN)),
    ).toBe('E_INVALID_ARGUMENT');
  });
});

describe('verifyPin and the one-call window (§11.1, §11.9)', () => {
  it('pins_pending: verify and registration writes are refused', async () => {
    const { services } = agentPhone({ pins: {} });
    const { pakAuth, pakStore, scanner } = services;
    expect(
      await codeOf(pakAuth.verifyPin(AGENT_EVENT_ID, 'agent', AGENT_PIN)),
    ).toBe('E_PINS_PENDING');
    expect(
      await codeOf(pakStore.recordRefusal(AGENT_EVENT_ID, 'card_expired')),
    ).toBe('E_PINS_PENDING');
    expect(await codeOf(scanner.hmacReference(AGENT_EVENT_ID, ID))).toBe(
      'E_PINS_PENDING',
    );
    expect(await codeOf(pakStore.resetManualLookup(AGENT_EVENT_ID))).toBe(
      'E_PINS_PENDING',
    );
  });

  it('a privileged call without a window: E_AUTH_REQUIRED', async () => {
    const { pakStore } = agentPhone().services;
    expect(await codeOf(pakStore.resetManualLookup(AGENT_EVENT_ID))).toBe(
      'E_AUTH_REQUIRED',
    );
  });

  it('one window, one call: a second action needs a second PIN', async () => {
    const { pakAuth, pakStore } = agentPhone().services;
    expect(
      await pakAuth.verifyPin(AGENT_EVENT_ID, 'supervisor', SUPERVISOR_PIN),
    ).toEqual({ ok: true, locked: false, retryAfterSec: 0 });
    expect(await codeOf(pakStore.resetManualLookup(AGENT_EVENT_ID))).toBe(
      'resolved',
    );
    expect(await codeOf(pakStore.resetManualLookup(AGENT_EVENT_ID))).toBe(
      'E_AUTH_REQUIRED',
    );
  });

  it('the window expires at 30 s', async () => {
    const { services, clock } = agentPhone();
    const { pakAuth, pakStore } = services;
    await pakAuth.verifyPin(AGENT_EVENT_ID, 'supervisor', SUPERVISOR_PIN);
    clock.t += 29999;
    expect(await codeOf(pakStore.resetManualLookup(AGENT_EVENT_ID))).toBe(
      'resolved',
    );
    await pakAuth.verifyPin(AGENT_EVENT_ID, 'supervisor', SUPERVISOR_PIN);
    clock.t += 30000;
    expect(await codeOf(pakStore.resetManualLookup(AGENT_EVENT_ID))).toBe(
      'E_AUTH_REQUIRED',
    );
  });

  it('lockSession and background close the window', async () => {
    const { pakAuth, pakStore, background } = agentPhone().services;
    await pakAuth.verifyPin(AGENT_EVENT_ID, 'supervisor', SUPERVISOR_PIN);
    await pakAuth.lockSession(AGENT_EVENT_ID);
    expect(await codeOf(pakStore.resetManualLookup(AGENT_EVENT_ID))).toBe(
      'E_AUTH_REQUIRED',
    );
    await pakAuth.verifyPin(AGENT_EVENT_ID, 'supervisor', SUPERVISOR_PIN);
    background();
    expect(await codeOf(pakStore.resetManualLookup(AGENT_EVENT_ID))).toBe(
      'E_AUTH_REQUIRED',
    );
  });

  it('lockSession closes windows even with a bad id', async () => {
    const { pakAuth, pakStore } = agentPhone().services;
    await pakAuth.verifyPin(AGENT_EVENT_ID, 'supervisor', SUPERVISOR_PIN);
    expect(await codeOf(pakAuth.lockSession('nope'))).toBe(
      'E_INVALID_ARGUMENT',
    );
    expect(await codeOf(pakStore.resetManualLookup(AGENT_EVENT_ID))).toBe(
      'E_AUTH_REQUIRED',
    );
  });

  it('an agent window does not authorize a supervisor call, and is kept', async () => {
    const { pakAuth, pakStore } = agentPhone().services;
    await pakAuth.verifyPin(AGENT_EVENT_ID, 'agent', AGENT_PIN);
    expect(await codeOf(pakStore.resetManualLookup(AGENT_EVENT_ID))).toBe(
      'E_AUTH_REQUIRED',
    );
    // The agent's own window still allows its own PIN change.
    expect(await codeOf(pakAuth.setPin(AGENT_EVENT_ID, 'agent', '5678'))).toBe(
      'resolved',
    );
  });

  it('a new verify replaces the open window', async () => {
    const { pakAuth, pakStore } = agentPhone().services;
    await pakAuth.verifyPin(AGENT_EVENT_ID, 'supervisor', SUPERVISOR_PIN);
    await pakAuth.verifyPin(AGENT_EVENT_ID, 'agent', AGENT_PIN);
    expect(await codeOf(pakStore.resetManualLookup(AGENT_EVENT_ID))).toBe(
      'E_AUTH_REQUIRED',
    );
  });
});

describe('backoff (ADR-0004 §8)', () => {
  const wrong = (pakAuth, role = 'supervisor') =>
    pakAuth.verifyPin(AGENT_EVENT_ID, role, '0000');

  it('5th failure: 30 s wait; nothing compared while it runs', async () => {
    const { services, clock } = agentPhone();
    const { pakAuth } = services;
    for (let i = 0; i < 4; i += 1) {
      expect(await wrong(pakAuth)).toEqual({
        ok: false,
        locked: false,
        retryAfterSec: 0,
      });
    }
    expect(await wrong(pakAuth)).toEqual({
      ok: false,
      locked: true,
      retryAfterSec: 30,
    });
    clock.t += 10000;
    // Even the right PIN is not compared during the wait.
    expect(
      await pakAuth.verifyPin(AGENT_EVENT_ID, 'supervisor', SUPERVISOR_PIN),
    ).toEqual({ ok: false, locked: true, retryAfterSec: 20 });
    clock.t += 20000;
    expect(await wrong(pakAuth)).toEqual({
      ok: false,
      locked: true,
      retryAfterSec: 60,
    });
  });

  it('a malformed PIN counts as a wrong guess (no E_PIN_FORMAT)', async () => {
    const { pakAuth } = agentPhone().services;
    expect(await pakAuth.verifyPin(AGENT_EVENT_ID, 'agent', '12')).toEqual({
      ok: false,
      locked: false,
      retryAfterSec: 0,
    });
  });

  it('the count persists across a restart (PD-070 AC3)', async () => {
    const phone = agentPhone();
    for (let i = 0; i < 4; i += 1) {
      await wrong(phone.services.pakAuth);
    }
    const restarted = phone.restart();
    expect(await wrong(restarted.pakAuth)).toMatchObject({
      locked: true,
      retryAfterSec: 30,
    });
  });

  it('the agent PIN locks for good at 10; a supervisor window resets it', async () => {
    const { services, clock, device } = agentPhone();
    const { pakAuth } = services;
    let last;
    for (let i = 0; i < 10; i += 1) {
      last = await wrong(pakAuth, 'agent');
      clock.t += 3600 * 1000;
    }
    expect(last).toEqual({ ok: false, locked: true, retryAfterSec: 0 });
    clock.t += 24 * 3600 * 1000;
    expect(await pakAuth.verifyPin(AGENT_EVENT_ID, 'agent', AGENT_PIN)).toEqual(
      { ok: false, locked: true, retryAfterSec: 0 },
    );
    // PD-091 AC2: supervisor window, new agent PIN, unlocked.
    await pakAuth.verifyPin(AGENT_EVENT_ID, 'supervisor', SUPERVISOR_PIN);
    await pakAuth.setPin(AGENT_EVENT_ID, 'agent', '9753');
    expect(
      await pakAuth.verifyPin(AGENT_EVENT_ID, 'agent', '9753'),
    ).toMatchObject({ ok: true });
    const reasons = device.events.get(AGENT_EVENT_ID).audit.map(a => a.reason);
    expect(reasons).toEqual(['locked_agent_pin', 'reset_agent_pin']);
  });
});

describe('setPin (§11.4, §11.9 items 2, 3, 7)', () => {
  it('agent device in pins_pending: first agent and supervisor PINs, no window', async () => {
    const { pakAuth, pakStore } = agentPhone({ pins: {} }).services;
    expect(await codeOf(pakAuth.setPin(AGENT_EVENT_ID, 'agent', '12'))).toBe(
      'E_PIN_FORMAT',
    );
    await pakAuth.setPin(AGENT_EVENT_ID, 'agent', AGENT_PIN);
    expect(
      await codeOf(pakAuth.setPin(AGENT_EVENT_ID, 'supervisor', AGENT_PIN)),
    ).toBe('E_PIN_REUSED');
    await pakAuth.setPin(AGENT_EVENT_ID, 'supervisor', SUPERVISOR_PIN);
    expect((await pakStore.getActiveEvent()).pinsSet).toEqual({
      admin: false,
      agent: true,
      supervisor: true,
    });
    // Changing an existing PIN needs a window.
    expect(await codeOf(pakAuth.setPin(AGENT_EVENT_ID, 'agent', '5678'))).toBe(
      'E_AUTH_REQUIRED',
    );
  });

  it('A01: the first agent PIN needs an admin or supervisor window', async () => {
    const { pakAuth } = adminPhone({
      pins: { admin: ADMIN_PIN, supervisor: SUPERVISOR_PIN },
    }).services;
    expect(
      await codeOf(pakAuth.setPin(ADMIN_EVENT_ID, 'agent', AGENT_PIN)),
    ).toBe('E_AUTH_REQUIRED');
    await pakAuth.verifyPin(ADMIN_EVENT_ID, 'supervisor', SUPERVISOR_PIN);
    // agent ≠ admin on A01: refused, and the window is spent.
    expect(
      await codeOf(pakAuth.setPin(ADMIN_EVENT_ID, 'agent', ADMIN_PIN)),
    ).toBe('E_PIN_REUSED');
    expect(
      await codeOf(pakAuth.setPin(ADMIN_EVENT_ID, 'agent', AGENT_PIN)),
    ).toBe('E_AUTH_REQUIRED');
    await pakAuth.verifyPin(ADMIN_EVENT_ID, 'admin', ADMIN_PIN);
    expect(
      await codeOf(pakAuth.setPin(ADMIN_EVENT_ID, 'agent', AGENT_PIN)),
    ).toBe('resolved');
  });

  it('admin PIN: changed only under its own window, never reset by the supervisor', async () => {
    const { pakAuth } = adminPhone().services;
    await pakAuth.verifyPin(ADMIN_EVENT_ID, 'supervisor', SUPERVISOR_PIN);
    expect(await codeOf(pakAuth.setPin(ADMIN_EVENT_ID, 'admin', '8642'))).toBe(
      'E_AUTH_REQUIRED',
    );
    await pakAuth.verifyPin(ADMIN_EVENT_ID, 'admin', ADMIN_PIN);
    await pakAuth.setPin(ADMIN_EVENT_ID, 'admin', '8642');
    expect(
      await pakAuth.verifyPin(ADMIN_EVENT_ID, 'admin', '8642'),
    ).toMatchObject({ ok: true });
  });

  it('reuse checks are budgeted: the 6th change in a row is paused (E_PIN_LOCKED)', async () => {
    const { pakAuth } = adminPhone().services;
    const change = async pin => {
      await pakAuth.verifyPin(ADMIN_EVENT_ID, 'admin', current);
      const code = await codeOf(pakAuth.setPin(ADMIN_EVENT_ID, 'admin', pin));
      if (code === 'resolved') {
        current = pin;
      }
      return code;
    };
    let current = ADMIN_PIN;
    for (const pin of ['1111', '2222', '3333', '4444', '5555']) {
      expect(await change(pin)).toBe('resolved');
    }
    expect(await change('6666')).toBe('E_PIN_LOCKED');
    // Login counters are untouched by reuse checks.
    expect(
      await pakAuth.verifyPin(ADMIN_EVENT_ID, 'supervisor', SUPERVISOR_PIN),
    ).toMatchObject({ ok: true });
  });
});

describe('registry and refs (ADR-0005 §7, PD-019)', () => {
  it('a made-up ref is refused (E_REF_NOT_ISSUED)', async () => {
    const { pakStore } = agentPhone().services;
    const madeUp = 'A'.repeat(43);
    expect(await codeOf(pakStore.findByRef(AGENT_EVENT_ID, madeUp))).toBe(
      'E_REF_NOT_ISSUED',
    );
    expect(
      await codeOf(
        pakStore.commitRegistration(AGENT_EVENT_ID, {
          ref: madeUp,
          birthYear: 1990,
          presenceChecked: true,
        }),
      ),
    ).toBe('E_REF_NOT_ISSUED');
  });

  it('commit, duplicate, and survival across a restart', async () => {
    const phone = agentPhone();
    const { pakStore, scanner } = phone.services;
    const ref = scanner.issueScanRef(AGENT_EVENT_ID, ID);
    expect(ref).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(ref).not.toContain('99999');
    expect(await pakStore.findByRef(AGENT_EVENT_ID, ref)).toBeNull();
    expect(
      await codeOf(
        pakStore.commitRegistration(AGENT_EVENT_ID, {
          ref,
          birthYear: 1990,
          presenceChecked: false,
        }),
      ),
    ).toBe('E_INVALID_ARGUMENT');
    expect(
      await pakStore.commitRegistration(AGENT_EVENT_ID, {
        ref,
        birthYear: 1990,
        presenceChecked: true,
      }),
    ).toEqual({ ticket: 'A03-0001', seq: 1 });
    expect(
      await codeOf(
        pakStore.commitRegistration(AGENT_EVENT_ID, {
          ref,
          birthYear: 1990,
          presenceChecked: true,
        }),
      ),
    ).toBe('E_STORE_DUPLICATE');

    const restarted = phone.restart();
    // Issued refs do not survive a restart…
    expect(
      await codeOf(restarted.pakStore.findByRef(AGENT_EVENT_ID, ref)),
    ).toBe('E_REF_NOT_ISSUED');
    // …the registration does.
    const again = restarted.scanner.issueScanRef(AGENT_EVENT_ID, ID);
    expect(again).toBe(ref);
    expect(await restarted.pakStore.findByRef(AGENT_EVENT_ID, again)).toEqual({
      ticket: 'A03-0001',
      deviceCode: 'A03',
    });
    expect(await restarted.pakStore.lastOutcome(AGENT_EVENT_ID)).toMatchObject({
      ticket: 'A03-0001',
    });
    expect(
      (await restarted.pakStore.getCounts(AGENT_EVENT_ID)).perDevice,
    ).toEqual([{ deviceCode: 'A03', accepted: 1 }]);
  });

  it('background forgets the issued refs (M6)', async () => {
    const { pakStore, scanner, background } = agentPhone().services;
    const ref = scanner.issueScanRef(AGENT_EVENT_ID, ID);
    background();
    expect(await codeOf(pakStore.findByRef(AGENT_EVENT_ID, ref))).toBe(
      'E_REF_NOT_ISSUED',
    );
  });

  it('refusals: closed reason codes only', async () => {
    const { pakStore } = agentPhone().services;
    expect(
      await pakStore.recordRefusal(AGENT_EVENT_ID, 'card_expired'),
    ).toEqual({ seq: 1 });
    expect(
      await codeOf(pakStore.recordRefusal(AGENT_EVENT_ID, 'free text')),
    ).toBe('E_STORE_INVALID_VALUE');
    expect((await pakStore.getCounts(AGENT_EVENT_ID)).refusedByReason).toEqual({
      card_expired: 1,
    });
  });
});

describe('manual lookups (PD-038, L12)', () => {
  it('3 allowed, then locked; Urdu digits and dashes normalize to the same ref', async () => {
    const { pakStore, scanner } = agentPhone().services;
    const a = await scanner.hmacReference(AGENT_EVENT_ID, '9999912345671');
    expect(a.canonicalId).toBe(ID);
    expect(await pakStore.getManualLookupState(AGENT_EVENT_ID)).toEqual({
      locked: false,
      remaining: 2,
    });
    const b = await scanner.hmacReference(AGENT_EVENT_ID, '۹۹۹۹۹-۱۲۳۴۵۶۷-۱');
    expect(b.ref).toBe(a.ref);
    expect(await codeOf(scanner.hmacReference(AGENT_EVENT_ID, '12345'))).toBe(
      'E_INVALID_ID',
    );
    expect(await pakStore.getManualLookupState(AGENT_EVENT_ID)).toEqual({
      locked: true,
      remaining: 0,
    });
    expect(await codeOf(scanner.hmacReference(AGENT_EVENT_ID, ID))).toBe(
      'E_LOOKUP_LOCKED',
    );
  });

  it('the lock persists across a restart and after the window; only the supervisor resets it', async () => {
    const phone = agentPhone();
    for (let i = 0; i < 3; i += 1) {
      await phone.services.scanner.hmacReference(AGENT_EVENT_ID, ID);
    }
    phone.clock.t += 2 * 3600 * 1000;
    const r = phone.restart();
    expect(await r.pakStore.getManualLookupState(AGENT_EVENT_ID)).toEqual({
      locked: true,
      remaining: 0,
    });
    // An agent re-login does not reset it.
    await r.pakAuth.verifyPin(AGENT_EVENT_ID, 'agent', AGENT_PIN);
    expect(await codeOf(r.pakStore.resetManualLookup(AGENT_EVENT_ID))).toBe(
      'E_AUTH_REQUIRED',
    );
    await r.pakAuth.verifyPin(AGENT_EVENT_ID, 'supervisor', SUPERVISOR_PIN);
    await r.pakStore.resetManualLookup(AGENT_EVENT_ID);
    expect(await r.pakStore.getManualLookupState(AGENT_EVENT_ID)).toEqual({
      locked: false,
      remaining: 3,
    });
  });
});

describe('abandonEvent and dashboard reads', () => {
  it('agent, in a supervisor window: the event is gone', async () => {
    const { pakEvent, pakAuth, pakStore } = agentPhone().services;
    expect(await codeOf(pakEvent.abandonEvent(AGENT_EVENT_ID))).toBe(
      'E_AUTH_REQUIRED',
    );
    await pakAuth.verifyPin(AGENT_EVENT_ID, 'supervisor', SUPERVISOR_PIN);
    await pakEvent.abandonEvent(AGENT_EVENT_ID);
    expect(await pakStore.getActiveEvent()).toBeNull();
  });

  it('the admin phone cannot abandon (OQ-34), even with a window', async () => {
    const { pakEvent, pakAuth } = adminPhone().services;
    await pakAuth.verifyPin(ADMIN_EVENT_ID, 'supervisor', SUPERVISOR_PIN);
    expect(await codeOf(pakEvent.abandonEvent(ADMIN_EVENT_ID))).toBe(
      'E_INVALID_ARGUMENT',
    );
  });

  it('getCounts and getPairedDevices in the A4 shapes', async () => {
    const paired = [
      {
        deviceCode: 'A02',
        state: 'active',
        deviceFingerprint: '0000 0000 0000 0000',
        lastSeq: 40,
        lastImportAt: 1,
      },
    ];
    const { pakStore, pakEvent } = adminPhone({
      perDevice: { A01: 3, A02: 40 },
      paired,
    }).services;
    expect(await pakStore.getCounts(ADMIN_EVENT_ID)).toEqual({
      accepted: 43,
      refusedByReason: {},
      perDevice: [
        { deviceCode: 'A01', accepted: 3 },
        { deviceCode: 'A02', accepted: 40 },
      ],
    });
    expect(await pakEvent.getPairedDevices(ADMIN_EVENT_ID)).toEqual(paired);
  });
});

describe('native fidelity (security review L6)', () => {
  const B64 =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

  it('refs: malformed -> E_INVALID_ARGUMENT (Ref.parse), not issued -> E_REF_NOT_ISSUED', async () => {
    const { pakStore, scanner } = agentPhone().services;
    const ref = scanner.issueScanRef(AGENT_EVENT_ID, ID);
    // Issued refs are canonical: the last char's low 2 bits are zero.
    expect(ref).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(B64.indexOf(ref[42]) % 4).toBe(0);
    for (const bad of ['short', `${'A'.repeat(42)}B`, `${'A'.repeat(42)}*`]) {
      expect(await codeOf(pakStore.findByRef(AGENT_EVENT_ID, bad))).toBe(
        'E_INVALID_ARGUMENT',
      );
    }
    expect(
      await codeOf(pakStore.findByRef(AGENT_EVENT_ID, 'A'.repeat(43))),
    ).toBe('E_REF_NOT_ISSUED');
    expect(await pakStore.findByRef(AGENT_EVENT_ID, ref)).toBeNull();
  });

  it('final batch sent: registration writes refuse with E_EVENT_FINISHING', async () => {
    const { pakStore, scanner } = agentPhone({ finishing: true }).services;
    const ref = scanner.issueScanRef(AGENT_EVENT_ID, ID);
    expect(
      await codeOf(
        pakStore.commitRegistration(AGENT_EVENT_ID, {
          ref,
          birthYear: 1990,
          presenceChecked: true,
        }),
      ),
    ).toBe('E_EVENT_FINISHING');
    expect(
      await codeOf(pakStore.recordRefusal(AGENT_EVENT_ID, 'card_expired')),
    ).toBe('E_EVENT_FINISHING');
  });

  it('host paused: a right PIN opens no window until foreground()', async () => {
    const { pakAuth, pakStore, background, foreground } = agentPhone().services;
    background();
    expect(
      await pakAuth.verifyPin(AGENT_EVENT_ID, 'supervisor', SUPERVISOR_PIN),
    ).toEqual({ ok: true, locked: false, retryAfterSec: 0 });
    expect(await codeOf(pakStore.resetManualLookup(AGENT_EVENT_ID))).toBe(
      'E_AUTH_REQUIRED',
    );
    foreground();
    await pakAuth.verifyPin(AGENT_EVENT_ID, 'supervisor', SUPERVISOR_PIN);
    expect(await codeOf(pakStore.resetManualLookup(AGENT_EVENT_ID))).toBe(
      'resolved',
    );
  });

  it.each([
    ['lockSession', s => s.pakAuth.lockSession(AGENT_EVENT_ID)],
    ['background', s => s.background()],
  ])(
    'a verify in flight when %s runs opens no window (generation)',
    async (_, close) => {
      const s = agentPhone(undefined, { authDelayMs: 5 }).services;
      s.foreground();
      const pending = s.pakAuth.verifyPin(
        AGENT_EVENT_ID,
        'supervisor',
        SUPERVISOR_PIN,
      );
      await close(s);
      s.foreground();
      expect((await pending).ok).toBe(true);
      expect(await codeOf(s.pakStore.resetManualLookup(AGENT_EVENT_ID))).toBe(
        'E_AUTH_REQUIRED',
      );
      // A verify made after it opens one as usual.
      await s.pakAuth.verifyPin(AGENT_EVENT_ID, 'supervisor', SUPERVISOR_PIN);
      expect(await codeOf(s.pakStore.resetManualLookup(AGENT_EVENT_ID))).toBe(
        'resolved',
      );
    },
  );
});
