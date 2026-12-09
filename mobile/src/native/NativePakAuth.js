/**
 * Codegen spec for the PakAuth TurboModule: PIN verifiers, backoff and native
 * authorization windows (Kotlin only, package pk.pakdraw.auth).
 *
 * CONTRACT: docs/adr/0001-parsing-hmac-location-and-bridge-contract.md
 * Amendment A4 §11.1, §11.4, §11.6 and docs/adr/0004-event-keys-and-device-pairing.md §8.
 * - role is 'admin' | 'agent' | 'supervisor' ('admin' only on the admin device).
 * - PINs cross JS -> native only (setPin, verifyPin). They are never
 *   returned, echoed in an error or logged. Clear the PIN state right after
 *   the call. Verifiers, salts and failure counters never cross.
 * - verifyPin resolves { ok: false } on a wrong PIN; it does not reject.
 *   `locked` with `retryAfterSec > 0` is a backoff wait; `locked` with
 *   `retryAfterSec === 0` means the agent PIN is locked until a supervisor
 *   sets a new one (PD-091 AC2).
 * - A successful verifyPin opens that role's native window: valid 30 s, for
 *   one privileged call, then gone. JS never receives or passes a token.
 *   lockSession and app background close every window.
 * - Every method rejects with a closed code only (ADR-0001 §8.4, A4 §11.7,
 *   §11.9): E_INVALID_ARGUMENT, E_PIN_FORMAT, E_PIN_REUSED, E_PIN_LOCKED,
 *   E_AUTH_REQUIRED, E_PINS_PENDING, E_DEVICE_NOT_SECURE, E_EVENT_NOT_FOUND,
 *   E_STORE_UNAVAILABLE, E_KEYSTORE, E_KEY_INVALIDATED, E_INTERNAL.
 * - setPin needs a window to change an existing PIN, and on the admin
 *   device (A01) also to set the first agent PIN (admin or supervisor
 *   window). The window is spent once the PIN is compared, even when the
 *   call then fails with E_PIN_REUSED or E_PIN_LOCKED.
 *
 * @flow strict
 * @format
 */

import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

export type PinCheck = {|
  ok: boolean,
  locked: boolean,
  retryAfterSec: number,
|};

export interface Spec extends TurboModule {
  +setPin: (eventId: string, role: string, pin: string) => Promise<void>;
  +verifyPin: (eventId: string, role: string, pin: string) => Promise<PinCheck>;
  +lockSession: (eventId: string) => Promise<void>;
}

export default (TurboModuleRegistry.getEnforcing<Spec>('PakAuth'): Spec);
