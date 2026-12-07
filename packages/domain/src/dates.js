'use strict';

/**
 * PD-013 — Card date normalization (JS reference, ADR-0001 §2/§3) and small
 * calendar helpers shared with PD-018.
 *
 * Dates are plain `{ y, m, d }` objects held in memory. Nothing here logs or
 * persists a date (PD-013 AC4); the caller decides what to keep.
 *
 * normalizeCardDate(input) -> { ok: true, value: { y, m, d } }
 *                           | { ok: false, reason: <code> }
 *
 * Accepted card format: DD<sep>MM<sep>YYYY, day and month 1 or 2 digits, year
 * exactly 4 digits, digits in ASCII / Arabic-Indic / Urdu (mixing allowed).
 * <sep> is '.', '/' or any dash variant (see digits.js). Both separators must
 * be of the same kind ('.', '/' or dash). Bidi controls are removed anywhere,
 * outer spaces are trimmed, inner spaces are not allowed.
 *
 * Reasons, checked in this order (the Kotlin port must use the same order):
 *  'not_a_string' -> 'invalid_format' (input longer than 32 UTF-16 units)
 *  -> 'empty' -> 'invalid_character' (anything but digit/separator/space)
 *  -> 'invalid_format' -> 'year_out_of_range' (outside 1900..2099)
 *  -> 'invalid_date' (month 0/13, day 0, 31.04, 29.02 in a non-leap year...).
 */

const { classify } = require('./digits');

const MAX_INPUT_LENGTH = 32;
const MIN_YEAR = 1900;
const MAX_YEAR = 2099;

const REASONS = Object.freeze({
  NOT_A_STRING: 'not_a_string',
  EMPTY: 'empty',
  INVALID_CHARACTER: 'invalid_character',
  INVALID_FORMAT: 'invalid_format',
  YEAR_OUT_OF_RANGE: 'year_out_of_range',
  INVALID_DATE: 'invalid_date',
});

const fail = reason => Object.freeze({ ok: false, reason });

function isLeapYear(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function daysInMonth(y, m) {
  if (m === 2) {
    return isLeapYear(y) ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(m) ? 30 : 31;
}

/** True for a real Gregorian `{y,m,d}` with integer parts (year 1..9999). */
function isValidDate(date) {
  if (!date || typeof date !== 'object') {
    return false;
  }
  const { y, m, d } = date;
  if (![y, m, d].every(Number.isInteger)) {
    return false;
  }
  if (y < 1 || y > 9999 || m < 1 || m > 12 || d < 1) {
    return false;
  }
  return d <= daysInMonth(y, m);
}

/** Negative if a < b, 0 if equal, positive if a > b. Inputs must be valid. */
function compareDates(a, b) {
  return a.y * 10000 + a.m * 100 + a.d - (b.y * 10000 + b.m * 100 + b.d);
}

const pad = (n, w) => String(n).padStart(w, '0');

/** `{y,m,d}` -> 'YYYY-MM-DD' (the bridge format, ADR-0001 §4.2). */
function formatIsoDate(date) {
  return `${pad(date.y, 4)}-${pad(date.m, 2)}-${pad(date.d, 2)}`;
}

/** 'YYYY-MM-DD' (bridge format) -> `{y,m,d}` or null if malformed/impossible. */
function parseIsoDate(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const match = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(value);
  if (!match) {
    return null;
  }
  const date = { y: +match[1], m: +match[2], d: +match[3] };
  return isValidDate(date) ? Object.freeze(date) : null;
}

/** Accepts `{y,m,d}` or 'YYYY-MM-DD'; returns a valid frozen date or null. */
function toDate(value) {
  if (typeof value === 'string') {
    return parseIsoDate(value);
  }
  if (isValidDate(value)) {
    return Object.freeze({ y: value.y, m: value.m, d: value.d });
  }
  return null;
}

function separatorKind(c) {
  if (c.kind === 'dash') {
    return 'dash';
  }
  if (c.kind === 'other' && (c.cp === 0x2e || c.cp === 0x2f)) {
    return c.cp === 0x2e ? 'dot' : 'slash';
  }
  return null;
}

function normalizeCardDate(input) {
  if (typeof input !== 'string') {
    return fail(REASONS.NOT_A_STRING);
  }
  if (input.length > MAX_INPUT_LENGTH) {
    return fail(REASONS.INVALID_FORMAT);
  }

  const chars = classify(input);
  let start = 0;
  let end = chars.length;
  while (start < end && chars[start].kind === 'space') {
    start++;
  }
  while (end > start && chars[end - 1].kind === 'space') {
    end--;
  }
  if (start === end) {
    return fail(REASONS.EMPTY);
  }

  for (let i = start; i < end; i++) {
    const c = chars[i];
    if (c.kind === 'other' && separatorKind(c) === null) {
      return fail(REASONS.INVALID_CHARACTER);
    }
  }

  // Tokenize into digit runs and single separators.
  const parts = [];
  const seps = [];
  let current = '';
  for (let i = start; i < end; i++) {
    const c = chars[i];
    if (c.kind === 'digit') {
      current += String(c.digit);
      continue;
    }
    const sep = separatorKind(c);
    if (sep === null || current === '') {
      // Inner space, leading separator or two separators in a row.
      return fail(REASONS.INVALID_FORMAT);
    }
    parts.push(current);
    seps.push(sep);
    current = '';
  }
  parts.push(current);

  if (
    parts.length !== 3 ||
    seps[0] !== seps[1] ||
    parts[0].length < 1 ||
    parts[0].length > 2 ||
    parts[1].length < 1 ||
    parts[1].length > 2 ||
    parts[2].length !== 4
  ) {
    return fail(REASONS.INVALID_FORMAT);
  }

  const date = { y: +parts[2], m: +parts[1], d: +parts[0] };
  if (date.y < MIN_YEAR || date.y > MAX_YEAR) {
    return fail(REASONS.YEAR_OUT_OF_RANGE);
  }
  if (!isValidDate(date)) {
    return fail(REASONS.INVALID_DATE);
  }
  return Object.freeze({ ok: true, value: Object.freeze(date) });
}

module.exports = {
  CARD_DATE_REASONS: REASONS,
  CARD_DATE_MIN_YEAR: MIN_YEAR,
  CARD_DATE_MAX_YEAR: MAX_YEAR,
  normalizeCardDate,
  isLeapYear,
  daysInMonth,
  isValidDate,
  compareDates,
  formatIsoDate,
  parseIsoDate,
  toDate,
};
