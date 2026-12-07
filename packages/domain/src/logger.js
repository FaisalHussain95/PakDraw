'use strict';

/**
 * PD-020 — Redacted logger (logger part; the PII scanner is qa-engineer's).
 * PLAN §5.B.4, §7. CLAUDE.md "Logs and exports are redacted".
 *
 * The logger does not try to *find* PII in free text: it refuses free text.
 * A record is an allow-listed event code plus allow-listed fields whose values
 * are codes from a closed set, small bounded numbers or short constrained
 * tokens. None of the shapes can hold a 13-digit ID, a full date, a name or an
 * address:
 *   - reasonCode   one of the registered domain reason codes (closed set)
 *   - errorCode    native code 'E_[A-Z0-9_]+' with at most 2 digits
 *   - ticketNumber integer 0..999999, or '0042' / 'A01-0042'-style token
 *                  (prefix = deviceCode), <= 6 digits in total
 *   - deviceCode   'A01'-style token: 1-2 uppercase letters + 1-3 digits
 *   - attemptId    integer 0..999999 (session counter, not random text)
 *   - count        integer 0..1,000,000
 *   - *Ms          duration, finite number 0..600,000
 *
 * Violations (unknown event, unknown field, bad value, non-plain fields):
 *   - strict mode (dev/test, the default): throws LogSchemaError at call time.
 *     Its message holds a violation code and, only for allow-listed field
 *     names, the field name. Never a value, never an unknown key.
 *   - non-strict (field build): the record is dropped entirely and a
 *     `log_rejected` warning with the violation code is emitted instead.
 *
 * The logger adds no timestamp (a timestamp looks like a full date to the
 * PII scanner; the platform sink adds its own). It emits a frozen record to
 * the injected `sink`; `formatLogRecord` turns it into one `k=v` line.
 */

const { MAJORITY_REASONS } = require('./majority');
const { DEDUP_REASONS } = require('./dedup');

const LOG_LEVELS = Object.freeze(['info', 'warn', 'error']);

const LOG_EVENTS = Object.freeze([
  'app_started',
  'app_error',
  'event_selected',
  'models_preloaded',
  'scanner_started',
  'scanner_stopped',
  'scanner_error',
  'id_stable',
  'scan_result',
  'id_rejected',
  'date_rejected',
  'duplicate_found',
  'lookup_completed',
  'eligibility_refused',
  'registration_saved',
  'manual_entry_used',
  'app_locked',
  'log_rejected',
]);

const DOMAIN_REASON_CODES = Object.freeze([
  ...new Set([
    ...Object.values(MAJORITY_REASONS),
    ...Object.values(DEDUP_REASONS),
  ]),
]);

const VIOLATIONS = Object.freeze({
  UNKNOWN_LEVEL: 'unknown_level',
  UNKNOWN_EVENT: 'unknown_event',
  INVALID_FIELDS: 'invalid_fields',
  UNKNOWN_FIELD: 'unknown_field',
  INVALID_VALUE: 'invalid_value',
});

const MAX_DURATION_MS = 600000;
const MAX_COUNT = 1000000;
const MAX_SMALL_INT = 999999;
const ERROR_CODE_PATTERN = /^E_[A-Z][A-Z0-9_]{0,39}$/;

const digitCount = s => (s.match(/[0-9]/g) || []).length;
const isIntIn = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const isDuration = v =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_DURATION_MS;

function makeFieldValidators(reasonCodes) {
  const reasons = new Set(reasonCodes);
  return Object.freeze({
    reasonCode: v => typeof v === 'string' && reasons.has(v),
    errorCode: v =>
      typeof v === 'string' && ERROR_CODE_PATTERN.test(v) && digitCount(v) <= 2,
    ticketNumber: v =>
      isIntIn(v, 0, MAX_SMALL_INT) ||
      (typeof v === 'string' &&
        /^(?:[A-Z]{1,2}[0-9]{1,3}-)?[0-9]{1,6}$/.test(v) &&
        digitCount(v) <= 6),
    // At least one digit: a bare word (e.g. a short name) is never a code.
    deviceCode: v => typeof v === 'string' && /^[A-Z]{1,2}[0-9]{1,3}$/.test(v),
    attemptId: v => isIntIn(v, 0, MAX_SMALL_INT),
    count: v => isIntIn(v, 0, MAX_COUNT),
    durationMs: isDuration,
    detectMs: isDuration,
    captureMs: isDuration,
    ocrMs: isDuration,
    parseMs: isDuration,
    hmacMs: isDuration,
    lookupMs: isDuration,
  });
}

/** Stable output order for formatLogRecord. */
const FIELD_ORDER = Object.freeze([
  'reasonCode',
  'errorCode',
  'ticketNumber',
  'deviceCode',
  'attemptId',
  'count',
  'durationMs',
  'detectMs',
  'captureMs',
  'ocrMs',
  'parseMs',
  'hmacMs',
  'lookupMs',
]);

class LogSchemaError extends Error {
  constructor(violation, fieldName) {
    super(
      fieldName
        ? `PD-020 log schema violation: ${violation} (${fieldName})`
        : `PD-020 log schema violation: ${violation}`,
    );
    this.name = 'LogSchemaError';
    this.violation = violation;
    this.field = fieldName || null;
  }
}

function isPlainObject(v) {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) {
    return false;
  }
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

/**
 * @param {object} options
 * @param {(record: object) => void} options.sink receives frozen records
 * @param {boolean} [options.strict=true] throw on violations (dev/test)
 * @param {string[]} [options.extraReasonCodes] app-level reason codes
 *        (snake_case only), added to the domain set
 */
function createLogger(options) {
  const { sink, strict = true, extraReasonCodes = [] } = options || {};
  if (typeof sink !== 'function') {
    throw new TypeError('createLogger: sink is required');
  }
  for (const code of extraReasonCodes) {
    if (typeof code !== 'string' || !/^[a-z][a-z_]{1,47}$/.test(code)) {
      throw new TypeError('createLogger: extraReasonCodes must be snake_case');
    }
  }
  const validators = makeFieldValidators([
    ...DOMAIN_REASON_CODES,
    ...extraReasonCodes,
  ]);
  const events = new Set(LOG_EVENTS);
  let seq = 0;

  function emit(record) {
    try {
      sink(Object.freeze(record));
    } catch (e) {
      // A failing sink must never break registration.
    }
  }

  function reject(violation, fieldName) {
    if (strict) {
      throw new LogSchemaError(violation, fieldName);
    }
    seq += 1;
    emit({
      level: 'warn',
      event: 'log_rejected',
      seq,
      reasonCode: violation,
    });
  }

  /**
   * Returns [violation, fieldName?] or a snapshot of the validated fields.
   * Each value is read exactly once, so a getter cannot pass validation and
   * then return something else when the record is built.
   */
  function validate(level, event, fields) {
    if (!LOG_LEVELS.includes(level)) {
      return { violation: [VIOLATIONS.UNKNOWN_LEVEL] };
    }
    if (typeof event !== 'string' || !events.has(event)) {
      return { violation: [VIOLATIONS.UNKNOWN_EVENT] };
    }
    const values = {};
    if (fields === undefined) {
      return { values };
    }
    if (!isPlainObject(fields)) {
      return { violation: [VIOLATIONS.INVALID_FIELDS] };
    }
    if (Object.getOwnPropertySymbols(fields).length > 0) {
      return { violation: [VIOLATIONS.UNKNOWN_FIELD] };
    }
    for (const key of Object.keys(fields)) {
      if (!Object.prototype.hasOwnProperty.call(validators, key)) {
        // Unknown keys are not echoed: a key may itself be free text.
        return { violation: [VIOLATIONS.UNKNOWN_FIELD] };
      }
      const value = fields[key];
      if (!validators[key](value)) {
        return { violation: [VIOLATIONS.INVALID_VALUE, key] };
      }
      values[key] = value;
    }
    return { values };
  }

  function log(level, event, fields) {
    let checked;
    try {
      checked = validate(level, event, fields);
    } catch (e) {
      // A throwing getter or proxy trap: treat as invalid, never rethrow it.
      checked = { violation: [VIOLATIONS.INVALID_FIELDS] };
    }
    if (checked.violation) {
      reject(checked.violation[0], checked.violation[1]);
      return;
    }
    seq += 1;
    const record = { level, event, seq };
    for (const key of FIELD_ORDER) {
      if (Object.prototype.hasOwnProperty.call(checked.values, key)) {
        record[key] = checked.values[key];
      }
    }
    emit(record);
  }

  return Object.freeze({
    info: (event, fields) => log('info', event, fields),
    warn: (event, fields) => log('warn', event, fields),
    error: (event, fields) => log('error', event, fields),
  });
}

/**
 * For `catch` blocks: returns `err.code` when it is a valid native error code
 * ('E_...', <= 2 digits), else 'E_UNKNOWN'. Never reads `err.message`, which
 * may contain a value. Use: logger.error('scanner_error', { errorCode: toErrorCode(e) }).
 */
function toErrorCode(err) {
  const code = err && typeof err === 'object' ? err.code : undefined;
  return typeof code === 'string' &&
    ERROR_CODE_PATTERN.test(code) &&
    digitCount(code) <= 2
    ? code
    : 'E_UNKNOWN';
}

/** One line, fixed key order: `level=info event=x seq=1 reasonCode=y`. */
function formatLogRecord(record) {
  const parts = [
    `level=${record.level}`,
    `event=${record.event}`,
    `seq=${record.seq}`,
  ];
  for (const key of FIELD_ORDER) {
    if (Object.prototype.hasOwnProperty.call(record, key)) {
      parts.push(`${key}=${record[key]}`);
    }
  }
  return parts.join(' ');
}

module.exports = {
  LOG_LEVELS,
  LOG_EVENTS,
  LOG_FIELDS: FIELD_ORDER,
  LOG_VIOLATIONS: VIOLATIONS,
  DOMAIN_REASON_CODES,
  LogSchemaError,
  createLogger,
  formatLogRecord,
  toErrorCode,
};
