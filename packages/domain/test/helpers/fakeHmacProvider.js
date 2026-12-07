'use strict';

/**
 * Deterministic fake of the Keystore HMAC provider (PD-019 AC1, PD-061).
 * Same scheme as ADR-0001 §4.4 with a per-event test key derived from the
 * event id: ref = base64url_nopad(HMAC-SHA256(K_event, "PDv1|" + canonicalId)).
 * Test-only: the app uses PakScanner.hmacReference (Keystore, non-exportable).
 */

const { createHmac } = require('crypto');
const { HMAC_MESSAGE_PREFIX, isCanonicalId } = require('../../src');

function createFakeHmacProvider() {
  const calls = [];
  async function hmacProvider(eventId, canonicalId) {
    calls.push([eventId, canonicalId]);
    if (!isCanonicalId(canonicalId)) {
      // Mirrors the native E_NOT_CANONICAL rejection.
      throw new Error('E_NOT_CANONICAL');
    }
    return createHmac('sha256', `fictitious-test-key|${eventId}`)
      .update(HMAC_MESSAGE_PREFIX + canonicalId)
      .digest('base64url');
  }
  hmacProvider.calls = calls;
  return hmacProvider;
}

module.exports = { createFakeHmacProvider };
