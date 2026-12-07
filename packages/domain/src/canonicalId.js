'use strict';

/**
 * PD-011 — Canonical ID normalization (JS reference, ADR-0001 §2/§3).
 * PLAN §1 target: enables T-dup (< 200 ms) and T-fix (< 5 % ID corrections).
 *
 * normalizeCanonicalId(input) -> { ok: true, value: '#####-#######-#' }
 *                              | { ok: false, reason: <code> }
 *
 * Rules, checked in this order (the Kotlin port must use the same order):
 *  1. Not a string                           -> 'not_a_string'
 *  2. Longer than MAX_INPUT_LENGTH UTF-16    -> 'wrong_length'
 *  3. Bidi controls (LRM, RLM, ALM, isolates, embeddings) are removed
 *     anywhere. Leading/trailing spaces are trimmed.
 *     Nothing left                           -> 'empty'
 *  4. Any char that is not a digit (ASCII, Arabic-Indic, Urdu), a dash
 *     variant or a space                     -> 'invalid_character'
 *  5. Digit count != 13                      -> 'wrong_length'
 *  6. Separators: a group of spaces with at most one dash, located after
 *     digit 5 and/or after digit 12 only. Separators may be partially or
 *     fully missing. A leading/trailing dash, a separator elsewhere or two
 *     dashes in one group                    -> 'misplaced_separator'
 *
 * No letter-to-digit substitution (AC4) and no check-digit or semantic
 * validation (AC5, OQ-9). The reason code never contains the input (AC3).
 */

const { classify } = require('./digits');

const MAX_INPUT_LENGTH = 64;
const CANONICAL_ID_PATTERN = /^[0-9]{5}-[0-9]{7}-[0-9]$/;
const SEPARATOR_POSITIONS = new Set([5, 12]);

const REASONS = Object.freeze({
  NOT_A_STRING: 'not_a_string',
  EMPTY: 'empty',
  INVALID_CHARACTER: 'invalid_character',
  WRONG_LENGTH: 'wrong_length',
  MISPLACED_SEPARATOR: 'misplaced_separator',
});

const fail = reason => Object.freeze({ ok: false, reason });

function normalizeCanonicalId(input) {
  if (typeof input !== 'string') {
    return fail(REASONS.NOT_A_STRING);
  }
  if (input.length > MAX_INPUT_LENGTH) {
    return fail(REASONS.WRONG_LENGTH);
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
    if (chars[i].kind === 'other') {
      return fail(REASONS.INVALID_CHARACTER);
    }
  }

  let digits = '';
  for (let i = start; i < end; i++) {
    if (chars[i].kind === 'digit') {
      digits += String(chars[i].digit);
    }
  }
  if (digits.length !== 13) {
    return fail(REASONS.WRONG_LENGTH);
  }

  // Walk separator groups (maximal runs of dash/space between digits).
  let digitsSeen = 0;
  let i = start;
  while (i < end) {
    if (chars[i].kind === 'digit') {
      digitsSeen++;
      i++;
      continue;
    }
    let dashes = 0;
    while (i < end && chars[i].kind !== 'digit') {
      if (chars[i].kind === 'dash') {
        dashes++;
      }
      i++;
    }
    // After trimming, a group can only be leading/trailing if it holds a dash.
    const atEdge = digitsSeen === 0 || i === end;
    if (atEdge || dashes > 1 || !SEPARATOR_POSITIONS.has(digitsSeen)) {
      return fail(REASONS.MISPLACED_SEPARATOR);
    }
  }

  const value = `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(
    12,
  )}`;
  return Object.freeze({ ok: true, value });
}

/** True when `value` is already exactly `#####-#######-#` in ASCII digits. */
function isCanonicalId(value) {
  return typeof value === 'string' && CANONICAL_ID_PATTERN.test(value);
}

module.exports = {
  CANONICAL_ID_PATTERN,
  CANONICAL_ID_REASONS: REASONS,
  MAX_ID_INPUT_LENGTH: MAX_INPUT_LENGTH,
  normalizeCanonicalId,
  isCanonicalId,
};
