'use strict';

/**
 * Calendar helpers for PD-018 (and later expiry rules).
 *
 * Card date normalization (PD-013) is NOT done in JS: it runs only in Kotlin
 * `scanner-core` (owner decision, option A). JS receives dates already
 * normalized by native as ISO 'YYYY-MM-DD' (ADR-0001 §4.2) and works on
 * plain `{ y, m, d }` objects in memory. Nothing here logs or persists a date.
 */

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

/**
 * 'YYYY-MM-DD' (bridge format, ASCII digits only) -> frozen `{y,m,d}`, or
 * null if malformed or impossible. This is a strict format check of a value
 * native already normalized, not a card-date parser.
 */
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

module.exports = {
  isLeapYear,
  daysInMonth,
  isValidDate,
  compareDates,
  formatIsoDate,
  parseIsoDate,
  toDate,
};
