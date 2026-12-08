'use strict';

/**
 * @pakdraw/domain public entry point.
 *
 * Rules (PD-002, ADR-0001):
 * - Pure functions only. No React / React Native, no I/O, no network, no
 *   storage, no clock or randomness read implicitly (inject them).
 * - No side effects at import time: this file only re-exports.
 * - Identity values (full ID, DOB, names) may pass through these functions in
 *   memory, but nothing here logs or persists them.
 */

const DOMAIN_VERSION = '0.0.1';

module.exports = Object.freeze({
  DOMAIN_VERSION,
  ...require('./dates'),
  ...require('./idInputMask'),
  ...require('./majority'),
  ...require('./eventConfig'),
  ...require('./dedup'),
  ...require('./logger'),
});
