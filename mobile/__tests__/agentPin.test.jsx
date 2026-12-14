/**
 * PD-063 / PD-070 / PD-091 / PD-019 — Agent PIN flows and persistence over
 * the DEV fakes (native PakAuth / PakStore semantics): unlock, wrong PIN,
 * backoff countdown, permanent agent lock, supervisor reset, first PINs in
 * pins_pending, PIN state cleared after each call, background, and a
 * registration that survives a restart. Fictitious data only.
 */
import React from 'react';
import { AppState } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import AgentFlow from '../src/flow/AgentFlow';
import { fixedClock } from '../src/flow/clock';
import { createDemoScanSource, DEMO_TIMINGS } from '../src/flow/demoScanSource';
import { STRINGS } from '../src/i18n/strings';
import { fillTemplate } from '../src/ui/Tpl';
import {
  AGENT_EVENT_ID,
  AGENT_PIN,
  agentSession,
  allText,
  byId,
  fakePhone,
  flush,
  has,
  press,
  render,
  SUPERVISOR_PIN,
  testEvent,
  typePin,
  unlock,
} from '../test-utils/flow';

const { act } = ReactTestRenderer;
const EN = STRINGS.en;

const phoneWith = extra =>
  fakePhone({
    events: [testEvent(AGENT_EVENT_ID, 'agent', extra)],
    active: AGENT_EVENT_ID,
  });

async function mount(phone = phoneWith(), props = {}) {
  const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
  const session = await agentSession(phone.services);
  const renderer = await render(
    <AgentFlow
      session={session}
      scanSource={createDemoScanSource({
        scenario: 'cnic',
        issueRef: session.devIssueScanRef,
      })}
      clock={fixedClock({ y: 2026, m: 12, d: 8 })}
      logger={logger}
      {...props}
    />,
  );
  await flush();
  return { renderer, logger, phone };
}

const filledDots = r =>
  byId(r, 'pin-dot-filled').filter(n => typeof n.type === 'string').length;

/** Fake-timer seconds, one per act so each countdown step re-renders. */
async function seconds(n) {
  for (let i = 0; i < n; i += 1) {
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
  }
}
const title = r => allText(r);

/** Every log call, as one string (to scan for PINs). */
const logged = logger =>
  JSON.stringify([
    logger.info.mock.calls,
    logger.warn.mock.calls,
    logger.error.mock.calls,
  ]);

function captureAppState() {
  const listeners = [];
  const spy = jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation((type, fn) => {
      listeners.push(fn);
      return { remove: () => {} };
    });
  return {
    background: () =>
      act(async () => listeners.forEach(fn => fn('background'))),
    restore: () => spy.mockRestore(),
  };
}

describe('agent unlock (PD-063)', () => {
  it('the agent PIN goes to verifyPin; a wrong one is refused', async () => {
    const { renderer, phone, logger } = await mount();
    const verify = jest.spyOn(phone.services.pakAuth, 'verifyPin');
    await unlock(renderer, '9999');
    expect(verify).toHaveBeenLastCalledWith(AGENT_EVENT_ID, 'agent', '9999');
    expect(has(renderer, 'pin-screen-agent')).toBe(true);
    expect(allText(renderer)).toContain(EN.pinWrong);
    expect(allText(renderer)).not.toContain('9999');
    await unlock(renderer, AGENT_PIN);
    expect(has(renderer, 'start-screen')).toBe(true);
    expect(logged(logger)).not.toMatch(/9999|1234/);
  });

  it('a successful unlock leaves no native window behind', async () => {
    const { renderer, phone } = await mount();
    const lock = jest.spyOn(phone.services.pakAuth, 'lockSession');
    await unlock(renderer);
    expect(lock).toHaveBeenCalledWith(AGENT_EVENT_ID);
    // The agent window it opened cannot change the agent PIN any more.
    await expect(
      phone.services.pakAuth.setPin(AGENT_EVENT_ID, 'agent', '5678'),
    ).rejects.toMatchObject({ code: 'E_AUTH_REQUIRED' });
  });

  it('PIN digits leave the screen state as soon as the call is made', async () => {
    const { renderer, phone } = await mount();
    let answer;
    jest.spyOn(phone.services.pakAuth, 'verifyPin').mockImplementation(
      () =>
        new Promise(resolve => {
          answer = resolve;
        }),
    );
    await typePin(renderer, AGENT_PIN);
    expect(filledDots(renderer)).toBe(4);
    await press(renderer, 'pin-key-ok');
    // The call is pending: no digit is held any more.
    expect(filledDots(renderer)).toBe(0);
    await act(async () =>
      answer({ ok: true, locked: false, retryAfterSec: 0 }),
    );
    await flush();
    expect(has(renderer, 'start-screen')).toBe(true);
  });

  it('backoff: the wait counts down, OK is ignored until it ends', async () => {
    jest.useFakeTimers();
    try {
      const { renderer, phone } = await mount();
      const verify = jest.spyOn(phone.services.pakAuth, 'verifyPin');
      for (let i = 0; i < 5; i += 1) {
        await unlock(renderer, '9999');
      }
      expect(has(renderer, 'pin-wait')).toBe(true);
      expect(allText(renderer)).toContain(fillTemplate(EN.pinWait, 30));
      await seconds(10);
      expect(allText(renderer)).toContain(fillTemplate(EN.pinWait, 20));
      const calls = verify.mock.calls.length;
      await unlock(renderer, AGENT_PIN);
      expect(verify.mock.calls.length).toBe(calls);
      expect(has(renderer, 'pin-screen-agent')).toBe(true);
      // Clear the typed digits, let the wait end (native clock too).
      for (let i = 0; i < 4; i += 1) {
        await press(renderer, 'pin-key-back');
      }
      phone.clock.t += 30000;
      await seconds(20);
      expect(has(renderer, 'pin-wait')).toBe(false);
      await unlock(renderer, AGENT_PIN);
      expect(has(renderer, 'start-screen')).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  it('permanent agent lock: "Ask your supervisor", then the supervisor resets it', async () => {
    // Nine failures spread over hours (the UI makes the agent wait them
    // out), then the 10th on screen.
    const phone = phoneWith();
    for (let i = 0; i < 9; i += 1) {
      await phone.services.pakAuth.verifyPin(AGENT_EVENT_ID, 'agent', '9999');
      phone.clock.t += 3600 * 1000;
    }
    const { renderer } = await mount(phone);
    await unlock(renderer, '9999');
    expect(allText(renderer)).toContain(EN.pinAgentLocked);
    expect(has(renderer, 'pin-wait')).toBe(false);
    await unlock(renderer, AGENT_PIN);
    expect(allText(renderer)).toContain(EN.pinAgentLocked);
    expect(has(renderer, 'start-screen')).toBe(false);

    // PD-091 AC2: new agent PIN twice, then the supervisor approves.
    const setPin = jest.spyOn(phone.services.pakAuth, 'setPin');
    await press(renderer, 'pin-supervisor');
    expect(title(renderer)).toContain(EN.pinNewAgent);
    await unlock(renderer, '9753');
    expect(title(renderer)).toContain(EN.pinAgain);
    await unlock(renderer, '9753');
    expect(has(renderer, 'pin-screen-supervisor')).toBe(true);
    expect(title(renderer)).toContain(EN.pinApprove);
    expect(setPin).not.toHaveBeenCalled();
    await unlock(renderer, SUPERVISOR_PIN);
    expect(setPin).toHaveBeenCalledWith(AGENT_EVENT_ID, 'agent', '9753');
    expect(has(renderer, 'pin-screen-agent')).toBe(true);
    expect(allText(renderer)).toContain(EN.pinSaved);
    await unlock(renderer, '9753');
    expect(has(renderer, 'start-screen')).toBe(true);
  });

  it('reset: a new agent PIN equal to the supervisor PIN is refused (D-45)', async () => {
    const { renderer } = await mount();
    await press(renderer, 'pin-supervisor');
    await unlock(renderer, SUPERVISOR_PIN);
    await unlock(renderer, SUPERVISOR_PIN);
    await unlock(renderer, SUPERVISOR_PIN);
    expect(title(renderer)).toContain(EN.pinNewAgent);
    expect(allText(renderer)).toContain(EN.pinReused);
  });

  it('reset: the agent PIN cannot approve itself', async () => {
    const { renderer, phone } = await mount();
    const setPin = jest.spyOn(phone.services.pakAuth, 'setPin');
    await press(renderer, 'pin-supervisor');
    await unlock(renderer, '9753');
    await unlock(renderer, '9753');
    await unlock(renderer, AGENT_PIN);
    expect(allText(renderer)).toContain(EN.pinWrong);
    expect(setPin).not.toHaveBeenCalled();
    await press(renderer, 'pin-cancel-supervisor');
    expect(has(renderer, 'pin-screen-agent')).toBe(true);
    await unlock(renderer, AGENT_PIN);
    expect(has(renderer, 'start-screen')).toBe(true);
  });

  it('PIN changes paused (E_PIN_LOCKED): generic text, try again later', async () => {
    const { renderer, phone } = await mount();
    jest
      .spyOn(phone.services.pakAuth, 'setPin')
      .mockRejectedValue(
        Object.assign(new Error('x'), { code: 'E_PIN_LOCKED' }),
      );
    await press(renderer, 'pin-supervisor');
    await unlock(renderer, '9753');
    await unlock(renderer, '9753');
    await unlock(renderer, SUPERVISOR_PIN);
    expect(title(renderer)).toContain(EN.pinNewAgent);
    expect(allText(renderer)).toContain(EN.pinPaused);
  });
});

describe('first PINs in pins_pending (D-37)', () => {
  it('agent PIN, then supervisor PIN (twice each, no window), then unlock', async () => {
    const { renderer, phone } = await mount(phoneWith({ pins: {} }));
    expect(has(renderer, 'pin-screen-agent')).toBe(true);
    expect(title(renderer)).toContain(EN.pinFirstAgent);
    expect(has(renderer, 'pin-supervisor')).toBe(false);
    await unlock(renderer, AGENT_PIN);
    await unlock(renderer, '1235');
    expect(allText(renderer)).toContain(EN.pinMismatch);
    await unlock(renderer, AGENT_PIN);
    await unlock(renderer, AGENT_PIN);
    expect(has(renderer, 'pin-screen-supervisor')).toBe(true);
    expect(title(renderer)).toContain(EN.pinFirstSup);
    await unlock(renderer, AGENT_PIN);
    await unlock(renderer, AGENT_PIN);
    expect(allText(renderer)).toContain(EN.pinReused);
    await unlock(renderer, SUPERVISOR_PIN);
    await unlock(renderer, SUPERVISOR_PIN);
    expect(has(renderer, 'pin-screen-agent')).toBe(true);
    expect(allText(renderer)).toContain(EN.pinSaved);
    expect((await phone.services.pakStore.getActiveEvent()).pinsSet).toEqual({
      admin: false,
      agent: true,
      supervisor: true,
    });
    await unlock(renderer, AGENT_PIN);
    expect(has(renderer, 'start-screen')).toBe(true);
  });

  it('a stale "all set" event: verifyPin E_PINS_PENDING leads to the setup', async () => {
    const phone = phoneWith({ pins: { agent: AGENT_PIN } });
    const session = await agentSession(phone.services);
    const stale = {
      ...session,
      event: {
        ...session.event,
        pinsSet: { admin: false, agent: true, supervisor: true },
      },
    };
    const renderer = await render(
      <AgentFlow
        session={stale}
        clock={fixedClock({ y: 2026, m: 12, d: 8 })}
      />,
    );
    await unlock(renderer, AGENT_PIN);
    expect(has(renderer, 'pin-screen-supervisor')).toBe(true);
    expect(title(renderer)).toContain(EN.pinFirstSup);
  });
});

describe('background and lock (ADR-0001 §4.5, A4 §11.1)', () => {
  it('background: PIN lock, typed digits and new PINs dropped, lockSession', async () => {
    const appState = captureAppState();
    try {
      const { renderer, phone } = await mount();
      const lock = jest.spyOn(phone.services.pakAuth, 'lockSession');
      await press(renderer, 'pin-supervisor');
      await unlock(renderer, '9753');
      await typePin(renderer, '97');
      await appState.background();
      expect(lock).toHaveBeenCalledWith(AGENT_EVENT_ID);
      expect(has(renderer, 'pin-screen-agent')).toBe(true);
      expect(title(renderer)).toContain(EN.pinTitle);
      expect(filledDots(renderer)).toBe(0);
    } finally {
      appState.restore();
    }
  });
});

describe('registry persistence (PD-019)', () => {
  async function register(renderer) {
    await press(renderer, 'start-scan');
    await act(async () => {
      jest.advanceTimersByTime(DEMO_TIMINGS.result);
    });
    await flush();
    await press(renderer, 'confirm-presence');
    await press(renderer, 'confirm-button');
    await flush();
  }

  it('a registration survives a restart: count, then a duplicate on rescan', async () => {
    jest.useFakeTimers();
    try {
      const phone = phoneWith();
      const first = await mount(phone);
      await unlock(first.renderer);
      await register(first.renderer);
      expect(has(first.renderer, 'ticket-screen')).toBe(true);
      first.renderer.unmount();

      // Restart: a fresh JS runtime over the same phone.
      const again = await mount({ ...phone, services: phone.restart() });
      await unlock(again.renderer);
      expect(
        byId(again.renderer, 'today-count')
          .map(n => n.props.children)
          .find(c => typeof c === 'string'),
      ).toBe('1');
      await press(again.renderer, 'start-scan');
      await act(async () => {
        jest.advanceTimersByTime(DEMO_TIMINGS.result);
      });
      await flush();
      expect(has(again.renderer, 'duplicate-screen')).toBe(true);
      expect(allText(again.renderer)).toContain('#A03-0001');
    } finally {
      jest.useRealTimers();
    }
  });

  it('a commit refused natively stays on Confirm with a neutral text', async () => {
    jest.useFakeTimers();
    try {
      const { renderer, phone, logger } = await mount();
      jest
        .spyOn(phone.services.pakStore, 'commitRegistration')
        .mockRejectedValue(
          Object.assign(new Error('x'), { code: 'E_REF_NOT_ISSUED' }),
        );
      await unlock(renderer);
      await register(renderer);
      expect(has(renderer, 'confirm-screen')).toBe(true);
      expect(allText(renderer)).toContain(EN.saveRescan);
      expect(logger.error).toHaveBeenCalledWith('app_error', {
        errorCode: 'E_REF_NOT_ISSUED',
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('duplicate escalation: the supervisor PIN releases to Start', async () => {
    jest.useFakeTimers();
    try {
      const { renderer, phone } = await mount();
      await unlock(renderer);
      await register(renderer);
      await press(renderer, 'ticket-next');
      await act(async () => {
        jest.advanceTimersByTime(DEMO_TIMINGS.result);
      });
      await flush();
      expect(has(renderer, 'duplicate-screen')).toBe(true);
      const verify = jest.spyOn(phone.services.pakAuth, 'verifyPin');
      // Wording: the supervisor closes the alert; nobody validates the card
      // and no ticket is issued.
      expect(allText(renderer)).toContain(EN.dupCallSup);
      await press(renderer, 'dup-supervisor');
      expect(has(renderer, 'pin-screen-supervisor')).toBe(true);
      expect(allText(renderer)).toContain(EN.pinReleaseDup);
      for (const lang of ['en', 'ur']) {
        const text = `${STRINGS[lang].dupCallSup} ${STRINGS[lang].pinReleaseDup}`;
        expect(text).not.toMatch(/valid|verif|authentic|approve|genuine/i);
      }
      await unlock(renderer, SUPERVISOR_PIN);
      expect(verify).toHaveBeenCalledWith(
        AGENT_EVENT_ID,
        'supervisor',
        SUPERVISOR_PIN,
      );
      expect(has(renderer, 'start-screen')).toBe(true);
      // The duplicate was recorded as a refusal, reason code only.
      expect(
        (await phone.services.pakStore.getCounts(AGENT_EVENT_ID))
          .refusedByReason,
      ).toEqual({ duplicate: 1 });
    } finally {
      jest.useRealTimers();
    }
  });
});
