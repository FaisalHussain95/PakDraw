'use strict';

/**
 * PD-019 — Duplicate lookup by per-event HMAC reference (ADR-0001 §2, §4.4).
 * PLAN §1 target: T-dup (< 200 ms from stable ID to verdict). The JS share of
 * that budget is one indexed lookup by `ref` (CI proxy: <= 20 ms p95 at 10k
 * refs, D-3).
 *
 * Two entry points:
 *  - lookupByRef(eventId, ref): scanner path. Native already computed `ref`
 *    with the Keystore key and sent it in `onIdStable` / `onResult`.
 *  - lookupById(eventId, idInput): manual entry / edited ID. The raw typed
 *    string is handed to the injected `hmacProvider`. JS does NOT normalize
 *    it: normalization (PD-011) runs only in Kotlin (owner decision, option
 *    A). Only the returned `ref` touches the index.
 *
 * hmacProvider(eventId, idInput) -> Promise<ref>
 *    App: native PakScanner normalizes `idInput` (any digit script, dash
 *    variant) and returns base64url HMAC-SHA256(K_event, "PDv1|" + canonical).
 *    It rejects with `code` 'E_INVALID_ID' when the input cannot be
 *    normalized (ADR-0001 A1; E_NOT_CANONICAL is retired); any other
 *    rejection is 'hmac_failed'. The native method resolves
 *    `{ ref, canonicalId }`; the app adapter passes only `ref` here.
 *    CI: deterministic fake (test/helpers/fakeHmacProvider.js).
 *
 * The index never sees the ID: every key is checked against the ref format
 * (base64url, no padding, 43 chars), which a canonical ID cannot match.
 * Results carry `{ ticketNumber, originDevice }` only: no name, ID or date.
 *
 * ReferenceIndex interface (SQLite-backed in the app, in-memory here). Each
 * method may return a value or a Promise:
 *   get(eventId, ref)          -> { ticketNumber, originDevice } | null
 *   insertIfAbsent(eventId, ref, record)
 *                              -> { inserted: true } |
 *                                 { inserted: false, existing: record }
 * `insertIfAbsent` must be atomic (SQLite: INSERT ... ON CONFLICT DO NOTHING
 * on a UNIQUE(event_id, ref) index, then SELECT on conflict).
 */

/** ADR-0001 §4.4: base64url(HMAC-SHA256) without padding = 43 chars. */
const HMAC_REF_PATTERN = /^[A-Za-z0-9_-]{43}$/;
/** ADR-0001 §4.4: HMAC input is HMAC_MESSAGE_PREFIX + canonical ID. */
const HMAC_MESSAGE_PREFIX = 'PDv1|';
/** Same cap as the Kotlin normalizer (test-vectors/canonical-id.json). */
const MAX_ID_INPUT_LENGTH = 64;
/** Native rejection codes meaning "this input is not a valid ID". */
const INVALID_ID_ERROR_CODES = Object.freeze(['E_INVALID_ID']);

const DEDUP_STATUS = Object.freeze({
  NEW: 'new',
  DUPLICATE: 'duplicate',
  REGISTERED: 'registered',
  ERROR: 'error',
});

const DEDUP_REASONS = Object.freeze({
  INVALID_EVENT: 'invalid_event',
  INVALID_REF: 'invalid_ref',
  INVALID_RECORD: 'invalid_record',
  INVALID_ID: 'invalid_id',
  HMAC_FAILED: 'hmac_failed',
  INDEX_FAILED: 'index_failed',
});

const isRef = ref => typeof ref === 'string' && HMAC_REF_PATTERN.test(ref);
const isEventId = id => typeof id === 'string' && id.length > 0;

const error = reasonCode =>
  Object.freeze({ status: DEDUP_STATUS.ERROR, reasonCode });

/** Copies the allow-listed business fields only. */
function toRecord(input) {
  if (!input || typeof input !== 'object') {
    return null;
  }
  const { ticketNumber, originDevice } = input;
  const okTicket =
    (typeof ticketNumber === 'string' && ticketNumber.length > 0) ||
    Number.isSafeInteger(ticketNumber);
  if (!okTicket || typeof originDevice !== 'string' || !originDevice) {
    return null;
  }
  return Object.freeze({ ticketNumber, originDevice });
}

/**
 * In-memory ReferenceIndex. Keys are `${eventId}\u0000${ref}`; values hold
 * the allow-listed record only.
 */
function createMemoryReferenceIndex() {
  const map = new Map();
  const key = (eventId, ref) => `${eventId}\u0000${ref}`;
  return Object.freeze({
    get(eventId, ref) {
      return map.get(key(eventId, ref)) || null;
    },
    insertIfAbsent(eventId, ref, record) {
      const k = key(eventId, ref);
      const existing = map.get(k);
      if (existing) {
        return { inserted: false, existing };
      }
      map.set(k, record);
      return { inserted: true };
    },
    get size() {
      return map.size;
    },
  });
}

/**
 * @param {{ hmacProvider: (eventId: string, idInput: string) => Promise<string>|string,
 *           index: object }} deps
 */
function createDuplicateChecker(deps) {
  const { hmacProvider, index } = deps || {};
  if (typeof hmacProvider !== 'function') {
    throw new TypeError('createDuplicateChecker: hmacProvider is required');
  }
  if (
    !index ||
    typeof index.get !== 'function' ||
    typeof index.insertIfAbsent !== 'function'
  ) {
    throw new TypeError('createDuplicateChecker: index is required');
  }

  async function lookupByRef(eventId, ref) {
    if (!isEventId(eventId)) {
      return error(DEDUP_REASONS.INVALID_EVENT);
    }
    if (!isRef(ref)) {
      return error(DEDUP_REASONS.INVALID_REF);
    }
    let found;
    try {
      found = await index.get(eventId, ref);
    } catch (e) {
      return error(DEDUP_REASONS.INDEX_FAILED);
    }
    if (!found) {
      return Object.freeze({ status: DEDUP_STATUS.NEW, ref });
    }
    return Object.freeze({
      status: DEDUP_STATUS.DUPLICATE,
      ref,
      match: toRecord(found),
    });
  }

  /** Asks the provider (native) for the ref of a raw input: { ref } or error. */
  async function referenceFor(eventId, idInput) {
    if (!isEventId(eventId)) {
      return error(DEDUP_REASONS.INVALID_EVENT);
    }
    if (
      typeof idInput !== 'string' ||
      idInput.length === 0 ||
      idInput.length > MAX_ID_INPUT_LENGTH
    ) {
      return error(DEDUP_REASONS.INVALID_ID);
    }
    let ref;
    try {
      ref = await hmacProvider(eventId, idInput);
    } catch (e) {
      const invalid = e && INVALID_ID_ERROR_CODES.includes(e.code);
      return error(
        invalid ? DEDUP_REASONS.INVALID_ID : DEDUP_REASONS.HMAC_FAILED,
      );
    }
    if (!isRef(ref)) {
      // Guards against a provider returning hex, a raw value or the ID.
      return error(DEDUP_REASONS.HMAC_FAILED);
    }
    return { ref };
  }

  async function lookupById(eventId, idInput) {
    const r = await referenceFor(eventId, idInput);
    return r.ref ? lookupByRef(eventId, r.ref) : r;
  }

  /**
   * Records `ref` for the event if absent. If another registration got there
   * first, returns 'duplicate' with that match instead of a second ticket.
   */
  async function registerRef(eventId, ref, recordInput) {
    if (!isEventId(eventId)) {
      return error(DEDUP_REASONS.INVALID_EVENT);
    }
    if (!isRef(ref)) {
      return error(DEDUP_REASONS.INVALID_REF);
    }
    const record = toRecord(recordInput);
    if (!record) {
      return error(DEDUP_REASONS.INVALID_RECORD);
    }
    let outcome;
    try {
      outcome = await index.insertIfAbsent(eventId, ref, record);
    } catch (e) {
      return error(DEDUP_REASONS.INDEX_FAILED);
    }
    if (outcome && outcome.inserted) {
      return Object.freeze({ status: DEDUP_STATUS.REGISTERED, ref });
    }
    return Object.freeze({
      status: DEDUP_STATUS.DUPLICATE,
      ref,
      match: toRecord(outcome && outcome.existing),
    });
  }

  async function registerId(eventId, idInput, recordInput) {
    const r = await referenceFor(eventId, idInput);
    return r.ref ? registerRef(eventId, r.ref, recordInput) : r;
  }

  return Object.freeze({ lookupByRef, lookupById, registerRef, registerId });
}

module.exports = {
  HMAC_REF_PATTERN,
  HMAC_MESSAGE_PREFIX,
  MAX_ID_INPUT_LENGTH,
  INVALID_ID_ERROR_CODES,
  DEDUP_STATUS,
  DEDUP_REASONS,
  isHmacRef: isRef,
  createMemoryReferenceIndex,
  createDuplicateChecker,
};
