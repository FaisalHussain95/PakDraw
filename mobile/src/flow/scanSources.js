/**
 * PD-037 — Default scan source by build.
 *
 * The native scanner (CameraX / OCR / HMAC, PD-033…PD-035) does not exist
 * yet. Until it lands:
 *  - field build (`!__DEV__`): the scanner never yields fields or a fake
 *    card. Every capture returns { kind: 'none' } and the agent uses manual
 *    entry. TODO(PD-033/PD-034): replace with the PakScanner adapter.
 *  - debug build (`__DEV__`): the design's fictitious demo scenarios.
 */
/** Field placeholder: never fields, never a duplicate. */
export function noneScanSource() {
  return Promise.resolve({ kind: 'none' });
}

/**
 * F6: the literal `__DEV__ ?` lets Metro drop the demo module (and its
 * fictitious data) from the field bundle. Do not wrap it in a helper.
 * `issueRef(idValue)` (DEV fakes only, agentSession.devIssueScanRef) gives
 * the demo cards the ref native `onIdStable` will give, so the DEV flow
 * goes through findByRef and commitRegistration like the real one.
 */
export function defaultScanSource(issueRef = null) {
  return __DEV__
    ? require('./demoScanSource').createDemoScanSource({ issueRef })
    : noneScanSource;
}
