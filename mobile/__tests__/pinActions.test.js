/**
 * PD-070 / security review L1 — pinActions over the DEV fakes: one
 * privileged call per verify, and no window survives a failed action.
 * Fictitious PINs only.
 */
import {
  approvedSetPin,
  verifyOutcome,
  verifyThen,
} from '../src/services/pinActions';
import {
  AGENT_EVENT_ID,
  AGENT_PIN,
  agentServices,
  SUPERVISOR_PIN,
} from '../test-utils/flow';

const codeOf = p =>
  p.then(
    () => 'resolved',
    e => e.code,
  );

describe('verifyThen', () => {
  it('runs the action in the window it opened', async () => {
    const { pakAuth, pakStore } = agentServices();
    const outcome = await verifyThen(
      pakAuth,
      AGENT_EVENT_ID,
      'supervisor',
      SUPERVISOR_PIN,
      () => pakStore.resetManualLookup(AGENT_EVENT_ID),
    );
    expect(outcome).toEqual({ status: 'ok' });
  });

  it('a failed action closes the window (L1) and resolves to its code', async () => {
    const { pakAuth, pakStore } = agentServices();
    const lock = jest.spyOn(pakAuth, 'lockSession');
    const outcome = await verifyThen(
      pakAuth,
      AGENT_EVENT_ID,
      'supervisor',
      SUPERVISOR_PIN,
      () =>
        Promise.reject(Object.assign(new Error('x'), { code: 'E_KEYSTORE' })),
    );
    expect(outcome).toEqual({ status: 'error', code: 'E_KEYSTORE' });
    expect(lock).toHaveBeenCalledWith(AGENT_EVENT_ID);
    // The window the action did not spend is gone.
    expect(await codeOf(pakStore.resetManualLookup(AGENT_EVENT_ID))).toBe(
      'E_AUTH_REQUIRED',
    );
  });

  it('an action that throws synchronously is handled the same way', async () => {
    const { pakAuth } = agentServices();
    const lock = jest.spyOn(pakAuth, 'lockSession');
    const outcome = await verifyThen(
      pakAuth,
      AGENT_EVENT_ID,
      'supervisor',
      SUPERVISOR_PIN,
      () => {
        throw Object.assign(new Error('x'), { code: 'E_INTERNAL' });
      },
    );
    expect(outcome).toEqual({ status: 'error', code: 'E_INTERNAL' });
    expect(lock).toHaveBeenCalledTimes(1);
  });

  it('a refused setPin (E_PIN_REUSED) also closes the window', async () => {
    const { pakAuth } = agentServices();
    const lock = jest.spyOn(pakAuth, 'lockSession');
    const outcome = await approvedSetPin(
      pakAuth,
      AGENT_EVENT_ID,
      'supervisor',
      SUPERVISOR_PIN,
      'agent',
      SUPERVISOR_PIN,
    );
    expect(outcome).toEqual({ status: 'error', code: 'E_PIN_REUSED' });
    expect(lock).toHaveBeenCalledTimes(1);
  });

  it('a wrong PIN runs nothing', async () => {
    const { pakAuth } = agentServices();
    const action = jest.fn();
    expect(
      await verifyThen(
        pakAuth,
        AGENT_EVENT_ID,
        'supervisor',
        AGENT_PIN,
        action,
      ),
    ).toEqual({ status: 'wrong' });
    expect(action).not.toHaveBeenCalled();
  });

  it('verifyOutcome maps the A4 result', () => {
    expect(verifyOutcome({ ok: true })).toEqual({ status: 'ok' });
    expect(
      verifyOutcome({ ok: false, locked: true, retryAfterSec: 29.2 }),
    ).toEqual({ status: 'wait', retryAfterSec: 30 });
    expect(
      verifyOutcome({ ok: false, locked: true, retryAfterSec: 0 }),
    ).toEqual({ status: 'agentLocked' });
    expect(verifyOutcome(null)).toEqual({ status: 'wrong' });
  });
});
