/**
 * Which implementation of the ADR-0001 A4 modules the app talks to.
 *
 * Shape (every member optional except pakStore and pakAuth):
 *   { pakStore, pakAuth, pakEvent, scanner }
 *  - pakStore / pakAuth: the TurboModules of mobile/src/native/NativePakStore.js
 *    and NativePakAuth.js (A4 §11.3, §11.4).
 *  - pakEvent: A4 §11.2. Not built yet (admin-mode step 5): null natively.
 *  - scanner: the registration-path PakScanner methods `hmacReference`
 *    (ADR-0001 §4.1) and, DEV fakes only, `issueScanRef` (stands for the
 *    `onIdStable { ref }` event). Not on the PakScanner spec yet: null
 *    natively, so manual lookups fail closed ("Not checked").
 *
 * Choice (`defaultServices`):
 *  - field build (`!__DEV__`): the native modules, or null when PakStore or
 *    PakAuth is missing (the app then shows "cannot open the event data").
 *    The fakes are never required, so Metro leaves them out of the bundle.
 *  - debug build: the native modules only when the set is complete
 *    (PakEvent included), else the in-memory DEV fakes (services/devFakes),
 *    so the admin shell can still create an event on a debug phone.
 * Every `__DEV__` below stays literal (F6, scripts/check-field-bundle.js).
 */
import { AppState, TurboModuleRegistry } from 'react-native';

function getModule(name) {
  try {
    return TurboModuleRegistry.get(name) || null;
  } catch (e) {
    return null;
  }
}

/** The native set, or null when PakStore or PakAuth is not linked. */
export function nativeServices(get = getModule) {
  const pakStore = get('PakStore');
  const pakAuth = get('PakAuth');
  if (!pakStore || !pakAuth) {
    return null;
  }
  const scannerModule = get('PakScanner');
  return {
    pakStore,
    pakAuth,
    pakEvent: get('PakEvent'),
    scanner:
      scannerModule && typeof scannerModule.hmacReference === 'function'
        ? {
            hmacReference: (eventId, idInput) =>
              scannerModule.hmacReference(eventId, idInput),
          }
        : null,
  };
}

let devBackgroundHooked = false;

/** DEV fakes: native's "host pause" (background) wired to AppState. */
function hookBackground(fakes) {
  if (!devBackgroundHooked) {
    devBackgroundHooked = true;
    AppState.addEventListener('change', next => {
      if (next === 'background') {
        fakes.background();
      } else if (next === 'active') {
        fakes.foreground();
      }
    });
  }
  return fakes;
}

export function defaultServices(get = getModule) {
  const native = nativeServices(get);
  if (native && (!__DEV__ || native.pakEvent)) {
    return native;
  }
  return __DEV__
    ? hookBackground(require('./devFakes').devFakeServices())
    : null;
}
