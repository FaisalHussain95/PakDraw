/**
 * PD-063 / PD-070 / PD-091 — PIN calls over PakAuth (ADR-0001 A4 §11.4,
 * §11.9), shared by the agent flow and the admin shell.
 *
 * Every function resolves (never rejects) to one closed outcome:
 *   { status: 'ok' }
 *   { status: 'wrong' }                       verifyPin ok:false, no wait
 *   { status: 'wait', retryAfterSec }         backoff in force (> 0 s)
 *   { status: 'agentLocked' }                 locked, retryAfterSec 0: the
 *                                             agent PIN needs a supervisor
 *   { status: 'error', code }                 closed code (toErrorCode)
 *
 * PINs: the caller passes them in and must drop them from its state right
 * after the call starts (§11.6). Each native call is made synchronously
 * inside these functions (before their first `await`), so a caller that
 * clears its state right after calling them has already handed the PIN to
 * native. The PIN is never logged, returned or put in an outcome.
 */
import { toErrorCode } from '@pakdraw/domain';

export const OK = Object.freeze({ status: 'ok' });

export const errorOutcome = e =>
  Object.freeze({ status: 'error', code: toErrorCode(e) });

/** verifyPin result -> outcome (§11.9 item 5). */
export function verifyOutcome(r) {
  if (r && r.ok === true) {
    return OK;
  }
  if (r && r.locked === true) {
    const sec = Number(r.retryAfterSec);
    return sec > 0
      ? Object.freeze({ status: 'wait', retryAfterSec: Math.ceil(sec) })
      : Object.freeze({ status: 'agentLocked' });
  }
  return Object.freeze({ status: 'wrong' });
}

const call = fn => {
  try {
    return Promise.resolve(fn());
  } catch (e) {
    return Promise.reject(e);
  }
};

/**
 * verifyPin for `role`, then `action()` in the window it opened (one
 * privileged call, §11.1). Without `action` the window is closed again at
 * once (lockSession): an unlock must not leave a 30 s window behind. If
 * the action fails, lockSession runs too, so no window survives a failure.
 */
export function verifyThen(pakAuth, eventId, role, pin, action) {
  return call(() => pakAuth.verifyPin(eventId, role, pin))
    .then(r => {
      const v = verifyOutcome(r);
      if (v.status !== 'ok') {
        return v;
      }
      if (!action) {
        return call(() => pakAuth.lockSession(eventId)).then(
          () => OK,
          () => OK,
        );
      }
      // A failed action closes the window it may have left open (L1).
      return call(action).then(
        () => OK,
        e =>
          call(() => pakAuth.lockSession(eventId))
            .catch(() => undefined)
            .then(() => errorOutcome(e)),
      );
    })
    .catch(errorOutcome);
}

/** setPin with no window (first PINs on an agent device, D-37). */
export function setFirstPin(pakAuth, eventId, role, pin) {
  return call(() => pakAuth.setPin(eventId, role, pin)).then(
    () => OK,
    errorOutcome,
  );
}

/**
 * setPin under a window of `approverRole`, opened right before it by
 * `approverPin` (agent PIN reset by the supervisor, PD-091 AC2; first A01
 * agent PIN, §11.9 item 2; admin PIN change, A4 §11.4).
 */
export function approvedSetPin(
  pakAuth,
  eventId,
  approverRole,
  approverPin,
  role,
  newPin,
) {
  return verifyThen(pakAuth, eventId, approverRole, approverPin, () =>
    pakAuth.setPin(eventId, role, newPin),
  );
}

/** Close every native window; failures are ignored (best effort). */
export function lockSession(pakAuth, eventId) {
  return call(() => pakAuth.lockSession(eventId)).then(
    () => undefined,
    () => undefined,
  );
}
