'use strict';

/**
 * Manual-entry field mask (PD-038 UI): formats keystrokes as `#####-#######-#`
 * while the agent types on the numeric keypad.
 *
 * DISPLAY ONLY. This is NOT canonicalization: it is never used for HMAC,
 * dedup or storage. ID normalization (all digit scripts, dash variants)
 * lives only in Kotlin `scanner-core` (owner decision, option A). The app
 * sends the raw typed string to native, which normalizes it and returns the
 * HMAC ref plus the canonical display value.
 *
 * Latin digits only (the numeric keypad emits them). Any other character is
 * dropped, digits beyond 13 are dropped.
 */

const ID_INPUT_MAX_DIGITS = 13;

/** Keeps ASCII digits only, at most 13. */
function idInputDigits(text) {
  if (typeof text !== 'string') {
    return '';
  }
  return text.replace(/[^0-9]/g, '').slice(0, ID_INPUT_MAX_DIGITS);
}

/**
 * '9999912' -> '99999-12'; '9999912345671' -> '99999-1234567-1'.
 * A dash appears only once a digit follows it, so backspace behaves.
 */
function maskIdInput(text) {
  const digits = idInputDigits(text);
  if (digits.length <= 5) {
    return digits;
  }
  if (digits.length <= 12) {
    return `${digits.slice(0, 5)}-${digits.slice(5)}`;
  }
  return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
}

/** True when the field holds 13 digits (enables the "check" button). */
function isIdInputComplete(text) {
  return idInputDigits(text).length === ID_INPUT_MAX_DIGITS;
}

module.exports = {
  ID_INPUT_MAX_DIGITS,
  maskIdInput,
  isIdInputComplete,
};
