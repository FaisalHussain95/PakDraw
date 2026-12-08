/**
 * Codegen spec for the PakStore TurboModule: the typed, encrypted event
 * repository (SQLCipher, native only).
 *
 * CONTRACT: docs/adr/0001-parsing-hmac-location-and-bridge-contract.md
 * Amendment A4 §11.3 (names, shapes, error codes) and
 * docs/adr/0005-encrypted-storage-pakstore.md.
 * - No SQL, file path, key, alias or row id ever crosses the bridge.
 * - `ref` goes JS -> native only (findByRef, commitRegistration); no method
 *   returns or lists references. Native accepts only refs it issued in the
 *   last 10 minutes for that event (E_REF_NOT_ISSUED).
 * - Every method rejects with a closed code only (ADR-0001 §8.4, A4 §11.7),
 *   E_DEVICE_NOT_SECURE included while the screen lock is off.
 *
 * Step 3 of admin mode: the §11.3 methods. Event creation is
 * PakEvent.createEvent (step 5); PIN windows come from PakAuth (step 4).
 *
 * @flow strict
 * @format
 */

import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

export type PinsSet = {|
  admin: boolean,
  agent: boolean,
  supervisor: boolean,
|};

export type ActiveEvent = {|
  eventId: string,
  mode: string, // 'admin' | 'agent'
  deviceCode: string,
  state: string, // 'active'
  name: string,
  eventDate: string, // 'YYYY-MM-DD'
  minAge: number,
  cap: number,
  display: string, // 'ticket' | 'ticket_name'
  expiredCards: string, // always 'refuse' (D-36)
  rulesLocked: boolean,
  supervisorContact: ?string,
  fingerprint: ?string,
  pinsSet: PinsSet,
|};

export type EventSummary = {|
  eventId: string,
  state: string, // 'active' | 'closed' | 'purged'
  name: ?string, // null after purge
  eventDate: ?string,
|};

export type RefHit = {|
  ticket: string,
  deviceCode: string,
|};

export type NewRegistration = {|
  ref: string,
  birthYear: number,
  presenceChecked: boolean, // must be true (D-28)
|};

export type CommittedRegistration = {|
  ticket: string,
  seq: number,
|};

export type RefusalRecorded = {|
  seq: number,
|};

export type LastOutcome = {|
  ticket: string,
  at: number, // epoch ms
|};

export type DeviceCount = {|
  deviceCode: string,
  accepted: number,
|};

export type Counts = {|
  accepted: number,
  refusedByReason: {| [code: string]: number |},
  perDevice: Array<DeviceCount>,
|};

export type ManualLookupState = {|
  locked: boolean,
  remaining: number,
|};

export interface Spec extends TurboModule {
  +getActiveEvent: () => Promise<?ActiveEvent>;
  +listEvents: () => Promise<Array<EventSummary>>;
  +findByRef: (eventId: string, ref: string) => Promise<?RefHit>;
  +commitRegistration: (
    eventId: string,
    registration: NewRegistration,
  ) => Promise<CommittedRegistration>;
  +recordRefusal: (
    eventId: string,
    reasonCode: string,
  ) => Promise<RefusalRecorded>;
  +lastOutcome: (eventId: string) => Promise<?LastOutcome>;
  +getCounts: (eventId: string) => Promise<Counts>;
  +getManualLookupState: (eventId: string) => Promise<ManualLookupState>;
  +resetManualLookup: (eventId: string) => Promise<void>;
}

export default (TurboModuleRegistry.getEnforcing<Spec>('PakStore'): Spec);
