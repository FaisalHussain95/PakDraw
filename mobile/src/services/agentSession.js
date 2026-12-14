/**
 * PD-019 / PD-038 / PD-063 / PD-091 — The agent flow's view of one event on
 * this phone, over the native modules (ADR-0001 A4 §11.3, §11.4; ADR-0005).
 * No SQL, no storage in JS: every value lives in PakStore.
 *
 * createAgentSession({ pakStore, pakAuth, scanner, event }) where `event` is
 * PakStore.getActiveEvent()'s result. Every method resolves (never rejects)
 * to a closed outcome; error codes go through toErrorCode (closed list).
 *
 * Privacy: `ref` goes JS -> native only (findByRef, commitRegistration).
 * The typed ID goes JS -> native only, to `hmacReference` (§4.1, §8.3); the
 * canonical ID it returns is shown on Confirm and kept in the flow's
 * in-memory participant state only. Nothing here logs.
 *
 * PLAN §1: T-dup — `checkRef` is one findByRef call (indexed, ADR-0005 §9),
 * made as soon as the scan yields a ref, before any form.
 */
import { toErrorCode } from '@pakdraw/domain';
import {
  approvedSetPin,
  errorOutcome,
  lockSession,
  setFirstPin,
  verifyThen,
} from './pinActions';

const call = fn => {
  try {
    return Promise.resolve(fn());
  } catch (e) {
    return Promise.reject(e);
  }
};

const dupOf = hit => ({
  kind: 'duplicate',
  ticket: hit.ticket,
  device: hit.deviceCode,
});

export function createAgentSession({ pakStore, pakAuth, scanner, event }) {
  const eventId = event.eventId;
  const deviceCode = event.deviceCode;

  const checkRef = ref =>
    call(() => pakStore.findByRef(eventId, ref)).then(
      hit => (hit ? dupOf(hit) : { kind: 'new' }),
      e => ({ kind: 'error', code: toErrorCode(e) }),
    );

  return Object.freeze({
    event,

    // ---- PINs (outcomes of ./pinActions)
    /** Agent unlock (PD-063), or a supervisor acknowledgment. */
    unlock: (role, pin) => verifyThen(pakAuth, eventId, role, pin),
    /** Supervisor PIN, then resetManualLookup in that window (PD-091 AC1). */
    resetLookup: supervisorPin =>
      verifyThen(pakAuth, eventId, 'supervisor', supervisorPin, () =>
        pakStore.resetManualLookup(eventId),
      ),
    /** Supervisor PIN, then the new agent PIN (PD-091 AC2, first A01 PIN). */
    approveAgentPin: (supervisorPin, newPin) =>
      approvedSetPin(
        pakAuth,
        eventId,
        'supervisor',
        supervisorPin,
        'agent',
        newPin,
      ),
    /** First agent or supervisor PIN on an agent device (pins_pending). */
    setFirstPin: (role, pin) => setFirstPin(pakAuth, eventId, role, pin),
    lockSession: () => lockSession(pakAuth, eventId),
    /** Which PINs exist now ({ admin, agent, supervisor }), or null. */
    readPinsSet: () =>
      call(() => pakStore.getActiveEvent()).then(
        e => (e && e.eventId === eventId && e.pinsSet ? e.pinsSet : null),
        () => null,
      ),

    // ---- Registry (PD-019)
    /** { count, lastTicket } of this device, or null when unreadable. */
    summary: () =>
      Promise.all([
        call(() => pakStore.getCounts(eventId)),
        call(() => pakStore.lastOutcome(eventId)),
      ]).then(
        ([counts, last]) => {
          const own = ((counts && counts.perDevice) || []).find(
            d => d.deviceCode === deviceCode,
          );
          return {
            count: own ? own.accepted : 0,
            lastTicket: last ? last.ticket : null,
          };
        },
        () => null,
      ),
    /** T-dup on a scanned ref: { kind: 'new' } | duplicate | error. */
    checkRef,
    /**
     * Commit (atomic natively). A race lost to another commit of the same
     * person comes back as the duplicate verdict when it can be read.
     */
    commit: (ref, birthYear) => {
      if (typeof ref !== 'string') {
        return Promise.resolve({ kind: 'error', code: 'E_REF_NOT_ISSUED' });
      }
      return call(() =>
        pakStore.commitRegistration(eventId, {
          ref,
          birthYear,
          presenceChecked: true,
        }),
      ).then(
        r => ({ kind: 'saved', ticket: r.ticket }),
        e => {
          const code = toErrorCode(e);
          if (code !== 'E_STORE_DUPLICATE') {
            return { kind: 'error', code };
          }
          return checkRef(ref).then(v =>
            v.kind === 'duplicate' ? v : { kind: 'error', code },
          );
        },
      );
    },
    /** Reason code only (closed list). Resolves to an outcome. */
    refuse: reasonCode =>
      call(() => pakStore.recordRefusal(eventId, reasonCode)).then(
        () => ({ status: 'ok' }),
        errorOutcome,
      ),

    // ---- Manual lookup (PD-038; limit enforced natively, L12)
    /** { locked, remaining } or null when unreadable. */
    lookupState: () =>
      call(() => pakStore.getManualLookupState(eventId)).then(
        s => ({ locked: !!s.locked, remaining: Number(s.remaining) || 0 }),
        () => null,
      ),
    /**
     * Typed digits -> native hmacReference (consumes one lookup) -> findByRef.
     * { kind: 'new', ref, canonicalId } | duplicate | { kind: 'locked' }
     * | { kind: 'invalid' } | { kind: 'error', code }
     */
    manualLookup: typed => {
      if (!scanner || typeof scanner.hmacReference !== 'function') {
        // PakScanner.hmacReference is not built yet: fail closed.
        return Promise.resolve({ kind: 'error', code: 'E_INTERNAL' });
      }
      return call(() => scanner.hmacReference(eventId, typed)).then(
        r =>
          checkRef(r.ref).then(v =>
            v.kind === 'new'
              ? { kind: 'new', ref: r.ref, canonicalId: r.canonicalId }
              : v,
          ),
        e => {
          const code = toErrorCode(e);
          if (code === 'E_LOOKUP_LOCKED') {
            return { kind: 'locked' };
          }
          if (code === 'E_INVALID_ID') {
            return { kind: 'invalid' };
          }
          return { kind: 'error', code };
        },
      );
    },

    /** DEV demo scan source only: the fake `onIdStable` ref. */
    devIssueScanRef:
      scanner && typeof scanner.issueScanRef === 'function'
        ? idValue => scanner.issueScanRef(eventId, idValue)
        : null,
  });
}
