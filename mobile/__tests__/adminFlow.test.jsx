/**
 * PD-082 / PD-083 / PD-086 / PD-091 / PD-092 — the admin shell end to end
 * in the debug build, through App with the in-memory ADR-0001 A4 fakes
 * (pakEvent, pakStore, pakAuth). Fictitious event names only; nothing is
 * persisted.
 */
import React from 'react';
import { AppState } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import App from '../App';
import { fixedClock } from '../src/flow/clock';
import { createFakeAdminServices } from '../src/flow/devAdminDemo';
import { ADMIN_STRINGS } from '../src/i18n/adminStrings';
import {
  allText,
  byId,
  flush,
  has,
  press,
  render,
  unlock,
} from '../test-utils/flow';

const { act } = ReactTestRenderer;
const A = ADMIN_STRINGS.en;
const TODAY = { y: 2026, m: 12, d: 8 };
const SUP_PIN = '2468';
const ADMIN_ID = 'TestAdminEvent00000000';
const AGENT_ID = 'TestAgentEvent00000000';
const T0 = new Date(2026, 11, 8, 15, 0, 0).getTime();

/** A promise the test resolves by hand (to observe "creating"). */
function gate() {
  let open;
  const promise = new Promise(resolve => {
    open = resolve;
  });
  return { promise, open };
}

const seeded = (eventId, mode, extra = {}) => ({
  eventId,
  mode,
  deviceCode: mode === 'admin' ? 'A01' : 'A03',
  name: 'Test Event',
  eventDate: '2026-12-08',
  minAge: 21,
  perDevice: { A01: 3, A02: 40 },
  paired: [
    {
      deviceCode: 'A02',
      state: 'active',
      deviceFingerprint: '0000 0000 0000 0000',
      lastSeq: 40,
      lastImportAt: new Date(2026, 11, 8, 9, 5, 0).getTime(),
    },
  ],
  pins: { supervisor: SUP_PIN },
  ...extra,
});

function setup({
  events = [],
  active = null,
  wait = () => Promise.resolve(),
  failCreateWith = null,
} = {}) {
  const services = createFakeAdminServices({
    events,
    active,
    wait,
    failCreateWith,
    now: () => T0,
  });
  const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
  const mount = async (props = {}) => {
    const r = await render(
      <App
        {...services}
        clock={fixedClock(TODAY)}
        logger={logger}
        {...props}
      />,
    );
    await flush();
    return r;
  };
  return { ...services, logger, mount };
}
const adminSetup = (extra, options) =>
  setup({
    events: [seeded(ADMIN_ID, 'admin', extra)],
    active: ADMIN_ID,
    ...options,
  });
const agentSetup = options =>
  setup({ events: [seeded(AGENT_ID, 'agent')], active: AGENT_ID, ...options });

const typeInto = async (renderer, testID, text) => {
  const input = byId(renderer, testID).find(n => n.props.onChangeText);
  await act(() => input.props.onChangeText(text));
};

/** Text of the first node with this testID that renders a string. */
const textOf = (renderer, testID) =>
  byId(renderer, testID)
    .map(n => n.props.children)
    .find(c => typeof c === 'string');

const disabled = (renderer, testID) =>
  byId(renderer, testID).some(
    n => n.props.accessibilityState && n.props.accessibilityState.disabled,
  );

async function supervisorPin(renderer, pin = SUP_PIN) {
  for (const k of pin) {
    await press(renderer, `pin-key-${k}`);
  }
  await press(renderer, 'pin-key-ok');
  await flush();
}

describe('role router per active event (PD-082)', () => {
  it('no active event: the chooser, two actions, no registration path', async () => {
    const { mount } = setup();
    const r = await mount();
    expect(has(r, 'mode-chooser-screen')).toBe(true);
    expect(has(r, 'chooser-create')).toBe(true);
    expect(has(r, 'chooser-join')).toBe(true);
    expect(has(r, 'pin-screen-agent')).toBe(false);
    expect(has(r, 'start-scan')).toBe(false);
  });

  it('admin: the admin home with the event, total and devices', async () => {
    const { mount } = adminSetup();
    const r = await mount();
    expect(has(r, 'admin-home-screen')).toBe(true);
    const text = allText(r);
    expect(text).toContain('Test Event');
    expect(text).toContain('08/12/2026');
    expect(text).toContain('A02–A11');
    expect(textOf(r, 'home-total')).toBe('43');
    expect(textOf(r, 'home-device-A01-count')).toBe('3');
    expect(textOf(r, 'home-device-A02-count')).toBe('40');
    expect(textOf(r, 'home-device-A02-time')).toBe('09:05');
    // D-34: no Live action in V1.
    expect(text).not.toMatch(/Live/);
  });

  it('agent: the agent flow, PIN first, with its device code and no admin action', async () => {
    const { mount } = agentSetup();
    const r = await mount();
    expect(has(r, 'pin-screen-agent')).toBe(true);
    expect(textOf(r, 'device-badge-code')).toBe('A03');
    await unlock(r);
    expect(has(r, 'start-screen')).toBe(true);
    expect(has(r, 'start-admin-home')).toBe(false);
    expect(has(r, 'home-register')).toBe(false);
    expect(allText(r)).not.toContain(A.c_create);
  });

  it('an unreadable device state: the agent flow (least privilege)', async () => {
    const { mount, pakStore } = setup();
    jest
      .spyOn(pakStore, 'getActiveEvent')
      .mockRejectedValue(
        Object.assign(new Error('x'), { code: 'E_STORE_UNAVAILABLE' }),
      );
    const r = await mount();
    expect(has(r, 'pin-screen-agent')).toBe(true);
    expect(has(r, 'mode-chooser-screen')).toBe(false);
  });
});

describe('chooser (PD-082)', () => {
  it('Join an event: the pairing stub; Back returns to the chooser', async () => {
    const { mount, pakStore } = setup();
    const r = await mount();
    await press(r, 'chooser-join');
    expect(has(r, 'join-later-screen')).toBe(true);
    expect(allText(r)).toContain(A.x_later);
    await press(r, 'later-back');
    expect(has(r, 'mode-chooser-screen')).toBe(true);
    expect(await pakStore.getActiveEvent()).toBeNull();
  });

  it('Create, then Back: the chooser again, nothing created', async () => {
    const { mount, pakStore, pakEvent } = setup();
    const create = jest.spyOn(pakEvent, 'createEvent');
    const r = await mount();
    await press(r, 'chooser-create');
    expect(has(r, 'create-event-screen')).toBe(true);
    await typeInto(r, 'create-name', 'Test Event');
    await press(r, 'admin-back');
    expect(has(r, 'mode-chooser-screen')).toBe(true);
    expect(create).not.toHaveBeenCalled();
    expect(await pakStore.getActiveEvent()).toBeNull();
  });
});

describe('create event (PD-083)', () => {
  it('form: defaults, no expired-card row, fixed tickets per person', async () => {
    const { mount } = setup();
    const r = await mount();
    await press(r, 'chooser-create');
    const text = allText(r);
    expect(textOf(r, 'create-date-value')).toBe('08/12/2026');
    expect(textOf(r, 'create-minage')).toBe('18');
    expect(textOf(r, 'create-max-value')).toBe('1');
    expect(has(r, 'create-max-dec')).toBe(false);
    expect(has(r, 'create-max-inc')).toBe(false);
    expect(text).not.toMatch(/expired/i);
    expect(text).toContain(A.a_warn);
    const ticketOnly = byId(r, 'create-display-ticket').find(
      n => n.props.accessibilityState,
    );
    expect(ticketOnly.props.accessibilityState.selected).toBe(true);
  });

  it('validation and the ack gate: Create stays disabled with the reason shown', async () => {
    const { mount } = setup();
    const r = await mount();
    await press(r, 'chooser-create');
    expect(disabled(r, 'create-submit')).toBe(true);
    expect(allText(r)).toContain(A.a_needName);
    await typeInto(r, 'create-name', '   ');
    expect(disabled(r, 'create-submit')).toBe(true);
    await typeInto(r, 'create-name', 'Test Event');
    expect(disabled(r, 'create-submit')).toBe(true);
    expect(allText(r)).toContain(A.a_needAck);
    await press(r, 'create-ack');
    expect(disabled(r, 'create-submit')).toBe(false);
    expect(has(r, 'create-block-reason')).toBe(false);
    await press(r, 'create-ack');
    expect(disabled(r, 'create-submit')).toBe(true);
  });

  it('ticket + name asks for a second confirmation', async () => {
    const { mount } = setup();
    const r = await mount();
    await press(r, 'chooser-create');
    await press(r, 'create-display-names');
    expect(has(r, 'names-sheet')).toBe(true);
    await press(r, 'names-cancel');
    expect(has(r, 'names-sheet')).toBe(false);
    await press(r, 'create-display-names');
    await press(r, 'names-confirm');
    const names = byId(r, 'create-display-names').find(
      n => n.props.accessibilityState,
    );
    expect(names.props.accessibilityState.selected).toBe(true);
  });

  it('progress screen, then the admin home of the new event (A01)', async () => {
    const g = gate();
    const { mount, pakEvent, pakStore } = setup({ wait: () => g.promise });
    const create = jest.spyOn(pakEvent, 'createEvent');
    const r = await mount();
    await press(r, 'chooser-create');
    await typeInto(r, 'create-name', '  Test Event  ');
    await press(r, 'create-minage-inc');
    await press(r, 'create-minage-inc');
    await press(r, 'create-minage-inc');
    await press(r, 'create-ack');
    await press(r, 'create-submit');
    await flush();
    expect(has(r, 'creating-event-screen')).toBe(true);
    expect(allText(r)).toContain(A.a_creating);
    // A4 §11.2: createEvent(config, adminPin, supervisorPin). The PINs are
    // not collected yet (H1/M3), so they are null.
    expect(create).toHaveBeenCalledWith(
      {
        name: 'Test Event',
        eventDate: '2026-12-08',
        minAge: 21,
        cap: 1,
        display: 'ticket',
        supervisorContact: null,
      },
      null,
      null,
    );
    await act(async () => g.open());
    await flush();
    expect(has(r, 'admin-home-screen')).toBe(true);
    expect(allText(r)).toContain('Test Event');
    expect(has(r, 'home-device-A01')).toBe(true);
    expect(has(r, 'home-no-paired')).toBe(true);
    expect(await pakStore.getActiveEvent()).toMatchObject({
      mode: 'admin',
      deviceCode: 'A01',
      minAge: 21,
    });
  });

  it.each([
    ['E_DEVICE_NOT_SECURE', A.a_errNotSecure],
    ['E_KEYSTORE_NOT_HARDWARE', A.a_errNoHw],
    ['E_DEVICE_UNSUPPORTED', A.a_errOldAndroid],
    ['E_AUTH_REQUIRED', A.a_errAuth],
    ['E_INTERNAL', A.a_errCreate],
  ])(
    'a failed creation (%s) returns to the form with the fix, nothing stored',
    async (code, text) => {
      const { mount, pakStore, logger } = setup({ failCreateWith: code });
      const r = await mount();
      await press(r, 'chooser-create');
      await typeInto(r, 'create-name', 'Test Event');
      await press(r, 'create-ack');
      await press(r, 'create-submit');
      await flush();
      expect(has(r, 'create-event-screen')).toBe(true);
      expect(allText(r)).toContain(text);
      expect(await pakStore.getActiveEvent()).toBeNull();
      // Error code only: the event name never reaches a log.
      for (const call of logger.error.mock.calls) {
        expect(JSON.stringify(call)).not.toContain('Test Event');
      }
    },
  );
});

describe('Register as A01 (PD-086 AC4/AC6, D-33)', () => {
  it('opens the agent flow on the PIN, as A01, and returns home', async () => {
    const { mount } = adminSetup();
    const r = await mount();
    await press(r, 'home-register');
    expect(has(r, 'pin-screen-agent')).toBe(true);
    expect(textOf(r, 'device-badge-code')).toBe('A01');
    await unlock(r);
    expect(has(r, 'start-screen')).toBe(true);
    await press(r, 'start-admin-home');
    await flush();
    expect(has(r, 'admin-home-screen')).toBe(true);
  });

  it.each(['draw', 'handover'])(
    'is disabled during the %s, with the reason shown',
    async state => {
      const { mount } = adminSetup({ state });
      const r = await mount();
      expect(disabled(r, 'home-register')).toBe(true);
      expect(has(r, 'home-reg-paused')).toBe(true);
      // Even a press that reaches the handler is refused by the reducer.
      await press(r, 'home-register');
      expect(has(r, 'admin-home-screen')).toBe(true);
      expect(has(r, 'pin-screen-agent')).toBe(false);
    },
  );

  it('Pair a device: the stub route, no QR drawn', async () => {
    const { mount } = adminSetup();
    const r = await mount();
    await press(r, 'home-pair');
    expect(has(r, 'pair-later-screen')).toBe(true);
    expect(allText(r)).toContain(A.x_later);
    await press(r, 'later-back');
    expect(has(r, 'admin-home-screen')).toBe(true);
  });
});

describe('supervisor tools: PIN right before each call (PD-091, A4 §11.1)', () => {
  it('lookup reset: PIN, then resetManualLookup; the next reset asks again', async () => {
    const { mount, pakAuth, pakStore } = adminSetup();
    const verify = jest.spyOn(pakAuth, 'verifyPin');
    const reset = jest.spyOn(pakStore, 'resetManualLookup');
    const r = await mount();
    await press(r, 'home-tools');
    expect(has(r, 'supervisor-tools-screen')).toBe(true);
    await press(r, 'tools-reset-lookup');
    expect(has(r, 'pin-screen-supervisor')).toBe(true);
    expect(reset).not.toHaveBeenCalled();
    await supervisorPin(r, '1234');
    expect(has(r, 'pin-error')).toBe(true);
    expect(allText(r)).toContain(A.sv_wrongPin);
    expect(allText(r)).not.toContain('1234');
    expect(reset).not.toHaveBeenCalled();
    await supervisorPin(r);
    expect(verify).toHaveBeenLastCalledWith(ADMIN_ID, 'supervisor', SUP_PIN);
    expect(reset).toHaveBeenCalledTimes(1);
    expect(reset).toHaveBeenCalledWith(ADMIN_ID);
    expect(has(r, 'supervisor-tools-screen')).toBe(true);
    expect(has(r, 'tools-done')).toBe(true);
    // No tools session: a second reset needs the PIN again.
    await press(r, 'tools-reset-lookup');
    expect(has(r, 'pin-screen-supervisor')).toBe(true);
  });

  it('a locked verifier shows the wait in seconds', async () => {
    const { mount, pakAuth } = adminSetup();
    jest
      .spyOn(pakAuth, 'verifyPin')
      .mockResolvedValue({ ok: false, locked: true, retryAfterSec: 25 });
    const r = await mount();
    await press(r, 'home-tools');
    await press(r, 'tools-reset-lookup');
    await supervisorPin(r);
    expect(has(r, 'pin-screen-supervisor')).toBe(true);
    expect(allText(r)).toContain(A.sv_locked.split('{n}')[0]);
    expect(allText(r)).toContain('25');
  });

  it('admin abandon: not available in V1 (OQ-34)', async () => {
    const { mount } = adminSetup();
    const r = await mount();
    await press(r, 'home-tools');
    expect(allText(r)).toContain(A.sv_abAdminLater);
    expect(disabled(r, 'tools-abandon-open')).toBe(true);
  });

  it('leaving the tools and Cancel on the PIN call lockSession', async () => {
    const { mount, pakAuth } = adminSetup();
    const lock = jest.spyOn(pakAuth, 'lockSession');
    const r = await mount();
    await press(r, 'home-tools');
    await press(r, 'tools-reset-lookup');
    await press(r, 'pin-cancel-supervisor');
    expect(has(r, 'supervisor-tools-screen')).toBe(true);
    await flush();
    expect(lock).toHaveBeenCalledTimes(1);
    await press(r, 'tools-done-button');
    await flush();
    expect(has(r, 'admin-home-screen')).toBe(true);
    expect(lock).toHaveBeenCalledTimes(2);
    expect(lock).toHaveBeenLastCalledWith(ADMIN_ID);
  });

  it('background calls lockSession and leaves the supervisor screens', async () => {
    const listeners = [];
    const spy = jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((type, fn) => {
        listeners.push(fn);
        return { remove: () => {} };
      });
    try {
      const { mount, pakAuth } = adminSetup();
      const lock = jest.spyOn(pakAuth, 'lockSession');
      const r = await mount();
      await press(r, 'home-tools');
      await press(r, 'tools-reset-lookup');
      await press(r, 'pin-key-1');
      await act(async () => listeners.forEach(fn => fn('background')));
      await flush();
      expect(lock).toHaveBeenCalledWith(ADMIN_ID);
      expect(has(r, 'admin-home-screen')).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('abandon event on an agent device (PD-092 AC1, D-25)', () => {
  async function toAbandon() {
    const ctx = agentSetup();
    const r = await ctx.mount();
    await unlock(r);
    await press(r, 'start-supervisor-tools');
    expect(has(r, 'supervisor-tools-screen')).toBe(true);
    await press(r, 'tools-abandon-open');
    expect(has(r, 'abandon-event-screen')).toBe(true);
    return { ...ctx, r };
  }

  it('warning, typed device code, supervisor PIN, abandonEvent, chooser', async () => {
    const { r, pakEvent, pakAuth, pakStore } = await toAbandon();
    const abandon = jest.spyOn(pakEvent, 'abandonEvent');
    const verify = jest.spyOn(pakAuth, 'verifyPin');
    expect(allText(r)).toContain(A.ab_warn);
    expect(textOf(r, 'abandon-code')).toBe('A03');
    expect(disabled(r, 'abandon-confirm')).toBe(true);
    await typeInto(r, 'abandon-input', 'A02');
    expect(disabled(r, 'abandon-confirm')).toBe(true);
    await typeInto(r, 'abandon-input', 'a03');
    expect(disabled(r, 'abandon-confirm')).toBe(false);
    await press(r, 'abandon-confirm');
    // The PIN is asked only now, right before the call.
    expect(has(r, 'pin-screen-supervisor')).toBe(true);
    expect(verify).not.toHaveBeenCalled();
    expect(abandon).not.toHaveBeenCalled();
    await supervisorPin(r);
    expect(verify).toHaveBeenCalledWith(AGENT_ID, 'supervisor', SUP_PIN);
    expect(abandon).toHaveBeenCalledWith(AGENT_ID);
    expect(await pakStore.getActiveEvent()).toBeNull();
    expect(has(r, 'mode-chooser-screen')).toBe(true);
  });

  it('a wrong supervisor PIN abandons nothing', async () => {
    const { r, pakEvent, pakStore } = await toAbandon();
    const abandon = jest.spyOn(pakEvent, 'abandonEvent');
    await typeInto(r, 'abandon-input', 'A03');
    await press(r, 'abandon-confirm');
    await supervisorPin(r, '1111');
    expect(has(r, 'pin-error')).toBe(true);
    expect(abandon).not.toHaveBeenCalled();
    await press(r, 'pin-cancel-supervisor');
    expect(has(r, 'abandon-event-screen')).toBe(true);
    expect(await pakStore.getActiveEvent()).not.toBeNull();
  });

  it('Back from the confirmation keeps the event', async () => {
    const { r, pakStore } = await toAbandon();
    await press(r, 'admin-back');
    expect(has(r, 'supervisor-tools-screen')).toBe(true);
    expect(await pakStore.getActiveEvent()).not.toBeNull();
  });

  it('a failed abandon stays on the screen with the error', async () => {
    const { r, pakEvent, pakStore } = await toAbandon();
    jest
      .spyOn(pakEvent, 'abandonEvent')
      .mockRejectedValue(Object.assign(new Error('x'), { code: 'E_KEYSTORE' }));
    await typeInto(r, 'abandon-input', 'A03');
    await press(r, 'abandon-confirm');
    await supervisorPin(r);
    expect(has(r, 'abandon-event-screen')).toBe(true);
    expect(has(r, 'abandon-error')).toBe(true);
    expect(allText(r)).toContain(A.ab_fail);
    expect(await pakStore.getActiveEvent()).not.toBeNull();
  });
});
