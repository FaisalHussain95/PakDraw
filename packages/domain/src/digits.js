'use strict';

/**
 * Shared character classes for ID and date normalization (PD-011, PD-013).
 *
 * This is the reference for the Kotlin port in `scanner-core` (ADR-0001 §3).
 * Any change here must be mirrored there and covered by a golden vector in
 * `packages/domain/test-vectors/`.
 *
 * Digit scripts accepted: ASCII 0-9, Arabic-Indic U+0660-U+0669 and Extended
 * Arabic-Indic (Urdu/Persian) U+06F0-U+06F9. Nothing else is mapped (no
 * fullwidth digits, no letter-to-digit substitution: that is fusion, PD-051).
 */

const ARABIC_INDIC_ZERO = 0x0660;
const URDU_ZERO = 0x06f0;

/** Hyphen-minus plus the PD-011 AC2 dash variants. */
const DASH_CODE_POINTS = Object.freeze([
  0x002d, // HYPHEN-MINUS
  0x2010, // HYPHEN
  0x2011, // NON-BREAKING HYPHEN
  0x2012, // FIGURE DASH
  0x2013, // EN DASH
  0x2014, // EM DASH
  0x2015, // HORIZONTAL BAR
  0x2212, // MINUS SIGN
  0xfe63, // SMALL HYPHEN-MINUS
  0xff0d, // FULLWIDTH HYPHEN-MINUS
]);

/** Space characters that may stand in for a separator or surround the value. */
const SPACE_CODE_POINTS = Object.freeze([
  0x0020, // SPACE
  0x0009, // TAB
  0x00a0, // NO-BREAK SPACE
  0x2007, // FIGURE SPACE
  0x2009, // THIN SPACE
  0x202f, // NARROW NO-BREAK SPACE
]);

/**
 * Invisible bidi controls that Urdu keyboards and OCR insert around numbers.
 * They are removed anywhere in the input before parsing.
 */
const BIDI_CODE_POINTS = Object.freeze([
  0x061c, // ARABIC LETTER MARK
  0x200e, // LEFT-TO-RIGHT MARK
  0x200f, // RIGHT-TO-LEFT MARK
  0x202a, // LRE
  0x202b, // RLE
  0x202c, // PDF
  0x202d, // LRO
  0x202e, // RLO
  0x2066, // LRI
  0x2067, // RLI
  0x2068, // FSI
  0x2069, // PDI
]);

const DASHES = new Set(DASH_CODE_POINTS);
const SPACES = new Set(SPACE_CODE_POINTS);
const BIDI = new Set(BIDI_CODE_POINTS);

/**
 * @param {number} cp code point
 * @returns {number|null} digit value 0-9, or null if not a digit we accept
 */
function digitValue(cp) {
  if (cp >= 0x30 && cp <= 0x39) {
    return cp - 0x30;
  }
  if (cp >= ARABIC_INDIC_ZERO && cp <= ARABIC_INDIC_ZERO + 9) {
    return cp - ARABIC_INDIC_ZERO;
  }
  if (cp >= URDU_ZERO && cp <= URDU_ZERO + 9) {
    return cp - URDU_ZERO;
  }
  return null;
}

const isDash = cp => DASHES.has(cp);
const isSpace = cp => SPACES.has(cp);
const isBidiControl = cp => BIDI.has(cp);

/**
 * Classifies every code point of `input` (bidi controls removed).
 * @param {string} input
 * @returns {Array<{kind: 'digit'|'dash'|'space'|'other', cp: number, digit?: number}>}
 */
function classify(input) {
  const out = [];
  for (const ch of input) {
    const cp = ch.codePointAt(0);
    if (isBidiControl(cp)) {
      continue;
    }
    const d = digitValue(cp);
    if (d !== null) {
      out.push({ kind: 'digit', cp, digit: d });
    } else if (isDash(cp)) {
      out.push({ kind: 'dash', cp });
    } else if (isSpace(cp)) {
      out.push({ kind: 'space', cp });
    } else {
      out.push({ kind: 'other', cp });
    }
  }
  return out;
}

module.exports = {
  DASH_CODE_POINTS,
  SPACE_CODE_POINTS,
  BIDI_CODE_POINTS,
  digitValue,
  isDash,
  isSpace,
  isBidiControl,
  classify,
};
