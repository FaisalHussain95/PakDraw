'use strict';

/**
 * PD-018 — Exact age-of-majority check (JS only, ADR-0001 §2).
 * PLAN §5.A.4 / §4.C.5. PLAN §1 target: none directly (pure, O(1)); it keeps
 * the confirmation screen free of manual calculation (T-reg).
 *
 * checkMajority({ dateOfBirth, majorityAge, referenceDateRule, leapDayRule,
 *                 eventDay, registrationDay })
 *   -> { status: 'eligible'|'underage'|'blocked', reasonCode, birthYear }
 *
 * - All three config values are required and validated. The function never
 *   applies a default (AC3): any absent value fails closed with
 *   'config_missing'. Defaults for *event creation* are exported separately
 *   (DEFAULT_MAJORITY_CONFIG, D-6, D-29).
 * - The reference date R is chosen by `referenceDateRule`: 'event_day' uses
 *   `eventDay`, 'registration_day' uses `registrationDay`. Both are injected
 *   (no clock is read here).
 * - The person is of age on R iff R >= their N-th birthday. A 29 Feb birthday
 *   in a non-leap target year falls on 28 Feb ('feb28') or 1 Mar ('mar1').
 * - The result carries the birth year only, never the full DOB (AC4).
 * - Input dates are ISO 'YYYY-MM-DD' (the confirmed DOB, already normalized
 *   by native, ADR-0001 §4.2) or `{y,m,d}`. JS does not parse card dates.
 */

const { toDate, compareDates, isLeapYear } = require('./dates');

const MAJORITY_STATUS = Object.freeze({
  ELIGIBLE: 'eligible',
  UNDERAGE: 'underage',
  BLOCKED: 'blocked',
});

const MAJORITY_REASONS = Object.freeze({
  OF_AGE: 'of_age',
  UNDER_MAJORITY_AGE: 'under_majority_age',
  CONFIG_MISSING: 'config_missing',
  CONFIG_INVALID: 'config_invalid',
  REFERENCE_DATE_MISSING: 'reference_date_missing',
  DOB_INVALID: 'dob_invalid',
  DOB_AFTER_REFERENCE: 'dob_after_reference',
});

const REFERENCE_DATE_RULES = Object.freeze(['event_day', 'registration_day']);
const LEAP_DAY_RULES = Object.freeze(['feb28', 'mar1']);
const MIN_MAJORITY_AGE = 1;
const MAX_MAJORITY_AGE = 120;

/**
 * Event-creation defaults. majorityAge: D-29 (2026-12-08, owner): 18,
 * supersedes D-6's provisional 16; still a per-event setting. event_day and
 * mar1 proposed (D-6, OQ-3 open). For the event form and the agent UI's
 * fallback only; checkMajority never reads these.
 */
const DEFAULT_MAJORITY_CONFIG = Object.freeze({
  majorityAge: 18,
  referenceDateRule: 'event_day',
  leapDayRule: 'mar1',
});

const result = (status, reasonCode, birthYear) =>
  Object.freeze({ status, reasonCode, birthYear });

const blocked = (reasonCode, birthYear = null) =>
  result(MAJORITY_STATUS.BLOCKED, reasonCode, birthYear);

const isAbsent = v => v === undefined || v === null || v === '';

/** The date on which someone born on `dob` turns `age`. */
function nthBirthday(dob, age, leapDayRule) {
  const y = dob.y + age;
  if (dob.m === 2 && dob.d === 29 && !isLeapYear(y)) {
    return leapDayRule === 'feb28' ? { y, m: 2, d: 28 } : { y, m: 3, d: 1 };
  }
  return { y, m: dob.m, d: dob.d };
}

function checkMajority(params) {
  const p = params && typeof params === 'object' ? params : {};
  const { majorityAge, referenceDateRule, leapDayRule } = p;

  if ([majorityAge, referenceDateRule, leapDayRule].some(isAbsent)) {
    return blocked(MAJORITY_REASONS.CONFIG_MISSING);
  }
  if (
    !Number.isInteger(majorityAge) ||
    majorityAge < MIN_MAJORITY_AGE ||
    majorityAge > MAX_MAJORITY_AGE ||
    !REFERENCE_DATE_RULES.includes(referenceDateRule) ||
    !LEAP_DAY_RULES.includes(leapDayRule)
  ) {
    return blocked(MAJORITY_REASONS.CONFIG_INVALID);
  }

  const reference = toDate(
    referenceDateRule === 'event_day' ? p.eventDay : p.registrationDay,
  );
  if (reference === null) {
    return blocked(MAJORITY_REASONS.REFERENCE_DATE_MISSING);
  }

  const dob = toDate(p.dateOfBirth);
  if (dob === null) {
    return blocked(MAJORITY_REASONS.DOB_INVALID);
  }
  if (compareDates(dob, reference) > 0) {
    return blocked(MAJORITY_REASONS.DOB_AFTER_REFERENCE, dob.y);
  }

  const birthday = nthBirthday(dob, majorityAge, leapDayRule);
  return compareDates(reference, birthday) >= 0
    ? result(MAJORITY_STATUS.ELIGIBLE, MAJORITY_REASONS.OF_AGE, dob.y)
    : result(
        MAJORITY_STATUS.UNDERAGE,
        MAJORITY_REASONS.UNDER_MAJORITY_AGE,
        dob.y,
      );
}

/**
 * AC5: a refusal (underage or blocked) produces one redacted log entry with
 * the reason code and the attempt/ticket id only. Takes the PD-020 logger
 * (createLogger) as a parameter so this module stays free of the sink.
 *
 * @param {{ warn: Function }} logger PD-020 logger
 * @param {{ status: string, reasonCode: string }} outcome checkMajority result
 * @param {{ attemptId?: number, ticketNumber?: number|string }} [context]
 * @returns {boolean} true when a refusal was logged
 */
function logMajorityRefusal(logger, outcome, context) {
  if (!outcome || outcome.status === MAJORITY_STATUS.ELIGIBLE) {
    return false;
  }
  const fields = { reasonCode: outcome.reasonCode };
  const { attemptId, ticketNumber } = context || {};
  if (attemptId !== undefined) {
    fields.attemptId = attemptId;
  }
  if (ticketNumber !== undefined) {
    fields.ticketNumber = ticketNumber;
  }
  logger.warn('eligibility_refused', fields);
  return true;
}

module.exports = {
  logMajorityRefusal,
  MAJORITY_STATUS,
  MAJORITY_REASONS,
  REFERENCE_DATE_RULES,
  LEAP_DAY_RULES,
  DEFAULT_MAJORITY_CONFIG,
  MIN_MAJORITY_AGE,
  MAX_MAJORITY_AGE,
  checkMajority,
};
