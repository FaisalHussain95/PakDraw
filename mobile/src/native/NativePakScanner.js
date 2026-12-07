/**
 * Codegen spec for the PakScanner TurboModule (Flow-typed so the app stays
 * JavaScript; codegen requires Flow or TypeScript specs).
 *
 * BRIDGE CONTRACT: docs/adr/0001-parsing-hmac-location-and-bridge-contract.md
 * Never add a method that accepts or returns image bytes, base64, frames,
 * image file paths/URIs, raw OCR text/blocks or MRZ lines.
 *
 * Skeleton for PD-003: only getInfo() exists. Further methods are added by
 * android-native-dev exactly as specified in ADR-0001 §4.
 *
 * @flow strict
 * @format
 */

import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

export type ScannerInfo = {|
  moduleVersion: string,
  newArch: boolean,
|};

export interface Spec extends TurboModule {
  +getInfo: () => ScannerInfo;
}

export default (TurboModuleRegistry.getEnforcing<Spec>('PakScanner'): Spec);
