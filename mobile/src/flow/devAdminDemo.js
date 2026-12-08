/**
 * DEV fakes implementing the ADR-0001 A4 contract (§11.2 PakEvent, §11.3
 * PakStore, §11.4 PakAuth), in memory, for the debug-build admin shell.
 * Only the methods the shell uses are implemented; names, arguments,
 * result shapes and error codes are A4's. Nothing is persisted: every value
 * lives in this closure and is lost when the JS runtime restarts.
 *
 * DEV-ONLY MODULE: required only behind a literal
 * `__DEV__ ? require('./src/flow/devAdminDemo') : null` (App.jsx), so Metro
 * drops it from the field bundle (scripts/check-field-bundle.js markers).
 *
 * Implemented:
 *  PakEvent.createEvent(config, adminPin, supervisorPin)
 *           -> { eventId, deviceCode: 'A01', fingerprint }
 *  PakEvent.getPairedDevices(eventId) -> [{ deviceCode, state,
 *           deviceFingerprint, lastSeq, lastImportAt }]
 *  PakEvent.abandonEvent(eventId)            agent, `supervisor` window
 *  PakStore.getActiveEvent() -> null | { eventId, mode, deviceCode, state,
 *           name, eventDate, minAge, cap, display, expiredCards,
 *           rulesLocked, supervisorContact, fingerprint, pinsSet }
 *  PakStore.getCounts(eventId) -> { accepted, refusedByReason, perDevice }
 *  PakStore.resetManualLookup(eventId)       `supervisor` window
 *  PakAuth.verifyPin(eventId, role, pin) -> { ok, locked, retryAfterSec }
 *           opens a one-call window for that role, valid 30 s (§11.1)
 *  PakAuth.lockSession(eventId)              closes every window
 *
 * DEV gaps (do not copy into native):
 *  - createEvent accepts null PINs until the create form collects them
 *    (TODO(H1, M3): admin and supervisor PIN fields, PD-083 AC1, PD-070
 *    AC2). A null supervisor PIN then makes verifyPin accept any 4–6 digits.
 *  - Backoff is a simple 5-failure, 30 s lock (native: ADR-0004 §8).
 *  - abandonEvent on the admin refuses with E_INVALID_ARGUMENT: A4 lists
 *    no dedicated wrong-mode code for it (open question for lead-dev).
 */
import { validateEventConfig } from '@pakdraw/domain';

/** Admin device code (PD-083 AC7, D-37); agents get A02–A11. */
export const ADMIN_DEVICE_CODE = 'A01';

const PIN_RE = /^[0-9]{4,6}$/;
const AUTH_WINDOW_MS = 30000;
const MAX_FAILURES = 5;
const LOCK_MS = 30000;

/** Paired devices the DEV demo shows after creating an event (fictitious). */
export const DEV_ADMIN_DEMO_DEVICES = Object.freeze([
  Object.freeze({
    deviceCode: 'A02',
    state: 'active',
    accepted: 54,
    lastSeq: 54,
    minutesAgo: 20,
  }),
  Object.freeze({
    deviceCode: 'A03',
    state: 'active',
    accepted: 0,
    lastSeq: 0,
    minutesAgo: null,
  }),
]);

/** A4 error: literal message, closed code on `.code` (§8.4, §11.7). */
function fail(code) {
  const e = new Error('PakDraw DEV fake rejected the call');
  e.code = code;
  return e;
}

const defaultWait = ms =>
  new Promise(resolve => {
    setTimeout(resolve, ms);
  });

const pad = (n, w) => String(n).padStart(w, '0');

/**
 * @param {object} [options]
 * @param {Array} [options.events] seeded events: [{ eventId, mode,
 *        deviceCode, name, eventDate, minAge, state, perDevice: {code: n},
 *        paired: [A4 paired device], pins: { supervisor } }]
 * @param {string|null} [options.active] eventId of the active event
 * @param {Array} [options.pairedDevices] paired devices of a new event
 *        ({ deviceCode, state, accepted, lastSeq, minutesAgo })
 * @param {string|null} [options.failCreateWith] A4 code createEvent rejects with
 * @param {number} [options.delayMs] simulated key-creation / wipe time
 * @param {(ms:number)=>Promise} [options.wait]
 * @param {()=>number} [options.now] epoch ms
 */
export function createFakeAdminServices({
  events: seed = [],
  active: activeId = null,
  pairedDevices = [],
  failCreateWith = null,
  delayMs = 0,
  wait = defaultWait,
  now = () => Date.now(),
} = {}) {
  const events = new Map();
  let active = activeId;
  let seq = 0;
  const auth = { failures: 0, lockedUntil: 0, window: null };

  const add = e => {
    events.set(e.eventId, {
      info: {
        eventId: e.eventId,
        mode: e.mode,
        deviceCode: e.deviceCode,
        state: e.state || 'open',
        name: e.name,
        eventDate: e.eventDate,
        minAge: e.minAge,
        cap: e.cap || 1,
        display: e.display || 'ticket',
        supervisorContact: e.supervisorContact || null,
        fingerprint: e.fingerprint || '0000 0000 0000 0000',
      },
      perDevice: { ...(e.perDevice || {}) },
      paired: (e.paired || []).map(p => ({ ...p })),
      pins: { admin: null, supervisor: null, ...(e.pins || {}) },
    });
  };
  seed.forEach(add);

  const get = eventId => {
    const e = events.get(eventId);
    if (!e) {
      throw fail('E_EVENT_NOT_FOUND');
    }
    return e;
  };

  /** Consumes the one-call window of `role` for `eventId` (§11.1). */
  const consumeWindow = (eventId, role) => {
    const w = auth.window;
    auth.window = null;
    if (!w || w.eventId !== eventId || w.role !== role || now() > w.until) {
      throw fail('E_AUTH_REQUIRED');
    }
  };

  const pakEvent = {
    async createEvent(config, adminPin, supervisorPin) {
      await wait(delayMs);
      if (active && events.has(active)) {
        throw fail('E_EVENT_EXISTS');
      }
      for (const pin of [adminPin, supervisorPin]) {
        if (pin !== null && pin !== undefined && !PIN_RE.test(String(pin))) {
          throw fail('E_PIN_FORMAT');
        }
      }
      if (adminPin && supervisorPin && adminPin === supervisorPin) {
        throw fail('E_PIN_REUSED');
      }
      if (!validateEventConfig(config).ok) {
        throw fail('E_STORE_INVALID_VALUE');
      }
      if (failCreateWith) {
        throw fail(failCreateWith);
      }
      seq += 1;
      const eventId = `DevEvent${pad(seq, 14)}`; // 22 chars, base64url set
      const fingerprint = `0000 0000 0000 ${pad(seq, 4)}`;
      const t = now();
      add({
        ...config,
        eventId,
        mode: 'admin',
        deviceCode: ADMIN_DEVICE_CODE,
        fingerprint,
        perDevice: Object.fromEntries(
          [[ADMIN_DEVICE_CODE, 0]].concat(
            pairedDevices.map(d => [d.deviceCode, d.accepted || 0]),
          ),
        ),
        paired: pairedDevices.map(d => ({
          deviceCode: d.deviceCode,
          state: d.state,
          deviceFingerprint: '0000 0000 0000 0000',
          lastSeq: d.lastSeq || 0,
          lastImportAt:
            d.minutesAgo === null || d.minutesAgo === undefined
              ? null
              : t - d.minutesAgo * 60000,
        })),
        pins: { admin: adminPin || null, supervisor: supervisorPin || null },
      });
      active = eventId;
      return { eventId, deviceCode: ADMIN_DEVICE_CODE, fingerprint };
    },

    async getPairedDevices(eventId) {
      return get(eventId).paired.map(p => ({ ...p }));
    },

    async abandonEvent(eventId) {
      const e = get(eventId);
      if (e.info.mode !== 'agent') {
        auth.window = null;
        throw fail('E_INVALID_ARGUMENT');
      }
      consumeWindow(eventId, 'supervisor');
      await wait(delayMs);
      events.delete(eventId);
      if (active === eventId) {
        active = null;
      }
    },
  };

  const pakStore = {
    async getActiveEvent() {
      if (!active || !events.has(active)) {
        return null;
      }
      const e = events.get(active);
      return {
        ...e.info,
        expiredCards: 'refuse',
        rulesLocked: false,
        pinsSet: {
          admin: !!e.pins.admin,
          agent: true,
          supervisor: !!e.pins.supervisor,
        },
      };
    },

    async getCounts(eventId) {
      const e = get(eventId);
      const perDevice = Object.entries(e.perDevice).map(
        ([deviceCode, accepted]) => ({ deviceCode, accepted }),
      );
      return {
        accepted: perDevice.reduce((n, d) => n + d.accepted, 0),
        refusedByReason: {},
        perDevice,
      };
    },

    async resetManualLookup(eventId) {
      get(eventId);
      consumeWindow(eventId, 'supervisor');
    },
  };

  const pakAuth = {
    async verifyPin(eventId, role, pin) {
      const e = get(eventId);
      const t = now();
      if (t < auth.lockedUntil) {
        return {
          ok: false,
          locked: true,
          retryAfterSec: Math.ceil((auth.lockedUntil - t) / 1000),
        };
      }
      const stored = e.pins[role];
      const ok =
        typeof pin === 'string' &&
        PIN_RE.test(pin) &&
        (stored === null || stored === undefined || pin === stored);
      if (!ok) {
        auth.failures += 1;
        auth.window = null;
        if (auth.failures >= MAX_FAILURES) {
          auth.failures = 0;
          auth.lockedUntil = t + LOCK_MS;
          return { ok: false, locked: true, retryAfterSec: LOCK_MS / 1000 };
        }
        return { ok: false, locked: false, retryAfterSec: 0 };
      }
      auth.failures = 0;
      auth.window = { eventId, role, until: t + AUTH_WINDOW_MS };
      return { ok: true, locked: false, retryAfterSec: 0 };
    },

    async lockSession() {
      auth.window = null;
    },
  };

  return { pakEvent, pakStore, pakAuth };
}

// One set of fakes per JS runtime, so a fatal reset (AppRoot remount)
// keeps the in-memory event, as the native store will.
let devServices = null;

/** The debug build's default services: a fresh install. */
export function devAdminServices() {
  if (!devServices) {
    devServices = createFakeAdminServices({
      delayMs: 2500,
      pairedDevices: DEV_ADMIN_DEMO_DEVICES,
    });
  }
  return devServices;
}
