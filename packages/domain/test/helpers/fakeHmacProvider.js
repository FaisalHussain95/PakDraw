'use strict';

/**
 * Deterministic fake of the native HMAC provider (PD-019 AC1, PD-061).
 *
 * TEST-ONLY stand-in for PakScanner: the real normalization is Kotlin-only
 * (owner decision, option A) and is specified by test-vectors/canonical-id.json.
 * This fake does a deliberately simplified version (digit mapping, separators
 * ignored, 13 digits required) just so dedup tests can feed Urdu / Arabic-Indic
 * / dash-less forms. It is not a reference and must not be imported by src/.
 *
 * ref = base64url_nopad(HMAC-SHA256(K_event, "PDv1|" + canonical)) with a
 * per-event fictitious test key (ADR-0001 §4.4).
 */

const { createHmac } = require('crypto');
const { HMAC_MESSAGE_PREFIX } = require('../../src');

function digitOf(ch) {
  const cp = ch.codePointAt(0);
  for (const zero of [0x30, 0x0660, 0x06f0]) {
    if (cp >= zero && cp <= zero + 9) {
      return String(cp - zero);
    }
  }
  return null;
}

const SEPARATORS = new Set([
  0x20,
  0x09,
  0xa0,
  0x2007,
  0x2009,
  0x202f, // spaces
  0x2d,
  0x2010,
  0x2011,
  0x2012,
  0x2013,
  0x2014,
  0x2015,
  0x2212,
  0xfe63,
  0xff0d, // dashes
]);

function fakeCanonical(input) {
  let digits = '';
  for (const ch of input) {
    const d = digitOf(ch);
    if (d !== null) {
      digits += d;
    } else if (!SEPARATORS.has(ch.codePointAt(0))) {
      return null;
    }
  }
  if (digits.length !== 13) {
    return null;
  }
  return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
}

function createFakeHmacProvider() {
  const calls = [];
  async function hmacProvider(eventId, idInput) {
    calls.push([eventId, idInput]);
    const canonical = fakeCanonical(idInput);
    if (canonical === null) {
      const err = new Error('E_INVALID_ID');
      err.code = 'E_INVALID_ID';
      throw err;
    }
    return createHmac('sha256', `fictitious-test-key|${eventId}`)
      .update(HMAC_MESSAGE_PREFIX + canonical)
      .digest('base64url');
  }
  hmacProvider.calls = calls;
  return hmacProvider;
}

module.exports = { createFakeHmacProvider };
