/**
 * The DEV fakes implement the ADR-0001 A4 contract: method names, result
 * shapes, the one-call supervisor window (§11.1), backoff results and A4
 * error codes. Fictitious values only.
 */
import { createFakeAdminServices } from '../src/flow/devAdminDemo';

const AGENT_ID = 'TestAgentEvent00000000';
const CONFIG = Object.freeze({
  name: 'Test Event',
  eventDate: '2026-12-08',
  minAge: 21,
  cap: 1,
  display: 'ticket',
  supervisorContact: null,
});

function agent(options = {}) {
  let t = 1000000;
  const services = createFakeAdminServices({
    events: [
      {
        eventId: AGENT_ID,
        mode: 'agent',
        deviceCode: 'A03',
        name: 'Test Event',
        eventDate: '2026-12-08',
        minAge: 18,
        pins: { supervisor: '2468' },
      },
    ],
    active: AGENT_ID,
    now: () => t,
    ...options,
  });
  return { ...services, tick: ms => (t += ms) };
}

const codeOf = p =>
  p.then(
    () => 'resolved',
    e => e.code,
  );

describe('A4 method sets', () => {
  it('exposes only A4 names', () => {
    const { pakEvent, pakStore, pakAuth } = createFakeAdminServices();
    expect(Object.keys(pakEvent).sort()).toEqual([
      'abandonEvent',
      'createEvent',
      'getPairedDevices',
    ]);
    expect(Object.keys(pakStore).sort()).toEqual([
      'getActiveEvent',
      'getCounts',
      'resetManualLookup',
    ]);
    expect(Object.keys(pakAuth).sort()).toEqual(['lockSession', 'verifyPin']);
  });
});

describe('PakEvent.createEvent / PakStore.getActiveEvent', () => {
  it('creates the admin event as A01 and reads it back in the A4 shape', async () => {
    const { pakEvent, pakStore } = createFakeAdminServices();
    expect(await pakStore.getActiveEvent()).toBeNull();
    const r = await pakEvent.createEvent(CONFIG, '1357', '2468');
    expect(r.deviceCode).toBe('A01');
    expect(r.eventId).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(r.fingerprint).toMatch(/^[0-9A-F]{4}( [0-9A-F]{4}){3}$/);
    const active = await pakStore.getActiveEvent();
    expect(active).toEqual({
      eventId: r.eventId,
      mode: 'admin',
      deviceCode: 'A01',
      state: 'open',
      name: 'Test Event',
      eventDate: '2026-12-08',
      minAge: 21,
      cap: 1,
      display: 'ticket',
      expiredCards: 'refuse',
      rulesLocked: false,
      supervisorContact: null,
      fingerprint: r.fingerprint,
      pinsSet: { admin: true, agent: true, supervisor: true },
    });
    expect(await codeOf(pakEvent.createEvent(CONFIG, null, null))).toBe(
      'E_EVENT_EXISTS',
    );
  });

  it('rejects with A4 codes', async () => {
    const svc = () => createFakeAdminServices().pakEvent;
    expect(await codeOf(svc().createEvent(CONFIG, '12', '2468'))).toBe(
      'E_PIN_FORMAT',
    );
    expect(await codeOf(svc().createEvent(CONFIG, '2468', '2468'))).toBe(
      'E_PIN_REUSED',
    );
    expect(
      await codeOf(svc().createEvent({ ...CONFIG, acceptExpired: true })),
    ).toBe('E_STORE_INVALID_VALUE');
    const failing = createFakeAdminServices({
      failCreateWith: 'E_DEVICE_NOT_SECURE',
    });
    expect(await codeOf(failing.pakEvent.createEvent(CONFIG, null, null))).toBe(
      'E_DEVICE_NOT_SECURE',
    );
    expect(await failing.pakStore.getActiveEvent()).toBeNull();
  });

  it('unknown event: E_EVENT_NOT_FOUND', async () => {
    const { pakStore, pakAuth } = createFakeAdminServices();
    expect(await codeOf(pakStore.getCounts('nope'))).toBe('E_EVENT_NOT_FOUND');
    expect(await codeOf(pakAuth.verifyPin('nope', 'supervisor', '2468'))).toBe(
      'E_EVENT_NOT_FOUND',
    );
  });
});

describe('PakAuth one-call window (A4 §11.1)', () => {
  it('a privileged call without a window: E_AUTH_REQUIRED', async () => {
    const { pakStore, pakEvent } = agent();
    expect(await codeOf(pakStore.resetManualLookup(AGENT_ID))).toBe(
      'E_AUTH_REQUIRED',
    );
    expect(await codeOf(pakEvent.abandonEvent(AGENT_ID))).toBe(
      'E_AUTH_REQUIRED',
    );
  });

  it('verifyPin opens a window for one call only', async () => {
    const { pakStore, pakAuth } = agent();
    expect(await pakAuth.verifyPin(AGENT_ID, 'supervisor', '2468')).toEqual({
      ok: true,
      locked: false,
      retryAfterSec: 0,
    });
    expect(await codeOf(pakStore.resetManualLookup(AGENT_ID))).toBe('resolved');
    expect(await codeOf(pakStore.resetManualLookup(AGENT_ID))).toBe(
      'E_AUTH_REQUIRED',
    );
  });

  it('the window expires after 30 s, and lockSession closes it', async () => {
    const { pakStore, pakAuth, tick } = agent();
    await pakAuth.verifyPin(AGENT_ID, 'supervisor', '2468');
    tick(30001);
    expect(await codeOf(pakStore.resetManualLookup(AGENT_ID))).toBe(
      'E_AUTH_REQUIRED',
    );
    await pakAuth.verifyPin(AGENT_ID, 'supervisor', '2468');
    await pakAuth.lockSession(AGENT_ID);
    expect(await codeOf(pakStore.resetManualLookup(AGENT_ID))).toBe(
      'E_AUTH_REQUIRED',
    );
  });

  it('a window of another role does not authorize a supervisor call', async () => {
    const { pakStore, pakAuth } = agent();
    await pakAuth.verifyPin(AGENT_ID, 'agent', '1111');
    expect(await codeOf(pakStore.resetManualLookup(AGENT_ID))).toBe(
      'E_AUTH_REQUIRED',
    );
  });

  it('wrong PINs resolve ok:false, then lock with retryAfterSec', async () => {
    const { pakAuth, tick } = agent();
    for (let i = 0; i < 4; i += 1) {
      expect(await pakAuth.verifyPin(AGENT_ID, 'supervisor', '1234')).toEqual({
        ok: false,
        locked: false,
        retryAfterSec: 0,
      });
    }
    expect(await pakAuth.verifyPin(AGENT_ID, 'supervisor', '1234')).toEqual({
      ok: false,
      locked: true,
      retryAfterSec: 30,
    });
    // Even the right PIN is refused while locked.
    tick(10000);
    expect(await pakAuth.verifyPin(AGENT_ID, 'supervisor', '2468')).toEqual({
      ok: false,
      locked: true,
      retryAfterSec: 20,
    });
    tick(20001);
    expect((await pakAuth.verifyPin(AGENT_ID, 'supervisor', '2468')).ok).toBe(
      true,
    );
  });
});

describe('PakEvent.abandonEvent (PD-092 AC1)', () => {
  it('agent, in a supervisor window: the event is gone', async () => {
    const { pakEvent, pakStore, pakAuth } = agent();
    await pakAuth.verifyPin(AGENT_ID, 'supervisor', '2468');
    await pakEvent.abandonEvent(AGENT_ID);
    expect(await pakStore.getActiveEvent()).toBeNull();
  });

  it('L2: the fake itself refuses the admin, even with a window', async () => {
    const { pakEvent, pakStore, pakAuth } = createFakeAdminServices();
    const { eventId } = await pakEvent.createEvent(CONFIG, '1357', '2468');
    await pakAuth.verifyPin(eventId, 'supervisor', '2468');
    expect(await codeOf(pakEvent.abandonEvent(eventId))).toBe(
      'E_INVALID_ARGUMENT',
    );
    expect((await pakStore.getActiveEvent()).eventId).toBe(eventId);
  });
});

describe('dashboard reads', () => {
  it('getCounts and getPairedDevices in the A4 shapes', async () => {
    const { pakEvent, pakStore } = createFakeAdminServices({
      now: () => 3600000,
      pairedDevices: [
        {
          deviceCode: 'A02',
          state: 'active',
          accepted: 5,
          lastSeq: 5,
          minutesAgo: 10,
        },
      ],
    });
    const { eventId } = await pakEvent.createEvent(CONFIG, null, null);
    expect(await pakStore.getCounts(eventId)).toEqual({
      accepted: 5,
      refusedByReason: {},
      perDevice: [
        { deviceCode: 'A01', accepted: 0 },
        { deviceCode: 'A02', accepted: 5 },
      ],
    });
    expect(await pakEvent.getPairedDevices(eventId)).toEqual([
      {
        deviceCode: 'A02',
        state: 'active',
        deviceFingerprint: '0000 0000 0000 0000',
        lastSeq: 5,
        lastImportAt: 3000000,
      },
    ]);
  });
});
