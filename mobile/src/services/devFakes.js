/**
 * DEV and test fakes of the native modules, ADR-0001 A4 (§11.2 PakEvent,
 * §11.3 PakStore, §11.4 PakAuth, clarifications §11.9) plus the two
 * PakScanner entry points the registration path needs (§4: `hmacReference`
 * and the `onIdStable` ref, neither on the PakScanner spec yet).
 *
 * DEV-ONLY MODULE: required only behind a literal
 * `__DEV__ ? require('./devFakes') : null` (services/pakServices.js), so
 * Metro drops it from the field bundle (scripts/check-field-bundle.js
 * markers). Tests import it directly.
 *
 * Two layers, so a test can "restart the app" over the same phone:
 *  - createFakeDevice(seed): what native persists (events, PIN records,
 *    failure counters, reuse-check budgets, registrations, refusals, the
 *    PD-038 lookup counter). Survives a restart.
 *  - createFakeServices(device, options): one JS runtime's modules plus the
 *    in-process native state that does NOT survive a restart or a
 *    background: the single authorization window (§11.1, §11.9 item 6) and
 *    the issued-ref set (ADR-0005 §7, M6).
 *
 * Semantics copied from the Kotlin sources (pk.pakdraw.auth.PakAuth,
 * PinBackoff, PinPolicy, AuthWindows; pk.pakdraw.store.PakStoreRepository):
 *  - verifyPin: E_PINS_PENDING until the device mode's PINs exist; a wait in
 *    force or a locked agent PIN returns `locked` without comparing; the
 *    failure is counted before the comparison; a malformed PIN is a wrong
 *    guess; success clears the count and the reuse budget and opens that
 *    role's window (replacing any other), valid 30 s, for one call.
 *  - backoff (ADR-0004 §8): 1–4 none, 5: 30 s, 6: 1 min, 7: 5 min,
 *    8: 15 min, 9+: 1 h; the agent PIN locks for good at 10 failures
 *    (`locked: true, retryAfterSec: 0`) until a supervisor window sets a new
 *    one.
 *  - setPin: E_PIN_FORMAT; first agent/supervisor PIN on an agent device
 *    needs no window; first A01 agent PIN needs an admin or supervisor
 *    window; changing a PIN needs its own window, or a supervisor window for
 *    the agent PIN; first admin/supervisor PIN on A01 only via createEvent.
 *    The window is spent before any comparison. Reuse comparisons are
 *    charged to the other roles' reuse budgets (same schedule, no permanent
 *    lock): a wait in force -> E_PIN_LOCKED, a match -> E_PIN_REUSED.
 *  - windows (AuthWindows): lockSession and background() close the window
 *    and bump a generation; a verifyPin made before that opens no window
 *    even if it succeeds after it (review L1). background() also pauses the
 *    host: no window opens until foreground() (onHostResume). background()
 *    forgets the issued refs.
 *  - refs: 43-char canonical base64url (last char's low 2 bits zero, as
 *    pk.pakdraw.refs.Ref), else E_INVALID_ARGUMENT; well formed but not
 *    issued in the last 10 min -> E_REF_NOT_ISSUED.
 *  - an agent event seeded `finishing: true` (final batch sent, ADR-0004
 *    §10.2) refuses registration writes with E_EVENT_FINISHING.
 *  - registration-path writes need agent + supervisor PINs (and the admin
 *    PIN on A01): E_PINS_PENDING otherwise.
 *  - manual lookups: 3 per 60 min per device and event (OQ-39 proposal,
 *    native default), the 3rd one allowed then locked until a supervisor
 *    reset (E_LOOKUP_LOCKED).
 *
 * Known differences from native (do not copy into native):
 *  - monotonic time and boot count are one injected `now()`; no reboot
 *    re-arm; the window generation is read when verifyPin is called (as
 *    native reads it on the JS thread), with an optional `authDelayMs` gap
 *    before the result to model the store thread;
 *  - eventId is checked for 22 base64url chars only (native also checks the
 *    low bits of the last char);
 *  - refs are a deterministic non-cryptographic hash of eventId + canonical
 *    digits (never the digits themselves); normalization here only maps
 *    Latin/Arabic-Indic/Extended digits and drops separators (the real one
 *    is Kotlin, PD-011 vectors);
 *  - PINs are kept as plain strings in this closure (native stores only a
 *    Keystore HMAC verifier).
 * Fictitious data only.
 */
import { validateEventConfig } from '@pakdraw/domain';

/** Admin device code (PD-083 AC7, D-37); agents get A02–A11. */
export const ADMIN_DEVICE_CODE = 'A01';

export const AUTH_WINDOW_MS = 30000;
export const AGENT_LOCK_AFTER = 10;
export const LOOKUP_LIMIT = 3;
export const LOOKUP_WINDOW_MS = 60 * 60 * 1000;
export const REF_TTL_MS = 10 * 60 * 1000;

const PIN_RE = /^[0-9]{4,6}$/;
const EVENT_ID_RE = /^[A-Za-z0-9_-]{22}$/;
const REF_RE = /^[A-Za-z0-9_-]{43}$/;
const REFUSAL_REASONS = Object.freeze([
  'under_majority_age',
  'card_expired',
  'ticket_limit_reached',
  'photo_mismatch',
  'duplicate',
]);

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

/** ADR-0004 §8 backoff (PinBackoff.waitMs). */
export function backoffMs(failures) {
  if (failures <= 4) {
    return 0;
  }
  if (failures === 5) {
    return 30000;
  }
  if (failures === 6) {
    return 60000;
  }
  if (failures === 7) {
    return 5 * 60000;
  }
  if (failures === 8) {
    return 15 * 60000;
  }
  return 60 * 60000;
}

/** A4 error: literal message, closed code on `.code` (§8.4, §11.7). */
function fail(code) {
  const e = new Error('PakDraw DEV fake rejected the call');
  e.code = code;
  return e;
}

const pad = (n, w) => String(n).padStart(w, '0');
const toSec = ms => Math.ceil(ms / 1000);

const ROLES = Object.freeze({
  admin: Object.freeze(['admin', 'agent', 'supervisor']),
  agent: Object.freeze(['agent', 'supervisor']),
});
const REQUIRED_FOR_STATE = Object.freeze({
  admin: Object.freeze(['admin', 'supervisor']),
  agent: Object.freeze(['agent', 'supervisor']),
});
const REQUIRED_FOR_REGISTRATION = Object.freeze({
  admin: Object.freeze(['admin', 'supervisor', 'agent']),
  agent: Object.freeze(['agent', 'supervisor']),
});
/** PinPolicy.mustDiffer (§11.9 item 7). */
function mustDiffer(mode, role) {
  if (mode === 'agent') {
    return role === 'agent'
      ? ['supervisor']
      : role === 'supervisor'
      ? ['agent']
      : [];
  }
  return ['admin', 'agent', 'supervisor'].filter(r => r !== role);
}

const newPinRecord = pin => ({
  pin,
  failures: 0,
  lastFailureAt: 0,
  reuse: 0,
  lastReuseAt: 0,
});

/** Latin, Arabic-Indic and Extended Arabic-Indic digits; separators dropped. */
function fakeCanonical(input) {
  if (typeof input !== 'string') {
    return null;
  }
  let digits = '';
  for (const ch of input) {
    const c = ch.codePointAt(0);
    if (c >= 0x30 && c <= 0x39) {
      digits += ch;
    } else if (c >= 0x660 && c <= 0x669) {
      digits += String(c - 0x660);
    } else if (c >= 0x6f0 && c <= 0x6f9) {
      digits += String(c - 0x6f0);
    } else if (!/[\s\-‐-―−]/.test(ch)) {
      return null;
    }
  }
  if (digits.length !== 13) {
    return null;
  }
  return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
}

const B64URL =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** pk.pakdraw.refs.Ref.isValid: 43 base64url chars decoding to 32 bytes. */
const isRef = ref =>
  typeof ref === 'string' &&
  REF_RE.test(ref) &&
  B64URL.indexOf(ref[ref.length - 1]) % 4 === 0;

/** Deterministic 43-char base64url stand-in for HMAC(K_ref, canonical). */
function fakeRef(eventId, canonical) {
  const MOD = 2147483647;
  let h = 7;
  let out = '';
  const text = `PDREF|${eventId}|${canonical}`;
  for (let round = 1; out.length < 43; round += 1) {
    for (let i = 0; i < text.length; i += 1) {
      h = (h * 31 + text.charCodeAt(i) + round) % MOD;
    }
    for (let k = 0; k < 4 && out.length < 43; k += 1) {
      out += B64URL[Math.floor(h / Math.pow(64, k)) % 64];
    }
  }
  // Canonical last char (32 bytes): its low 2 bits are zero.
  const last = B64URL.indexOf(out[42]);
  return out.slice(0, 42) + B64URL[last - (last % 4)];
}

/**
 * What native persists on one phone.
 * @param {object} [seed]
 * @param {Array} [seed.events] [{ eventId, mode, deviceCode, name, eventDate,
 *        minAge, state, cap, display, supervisorContact, fingerprint,
 *        pins: { admin?, agent?, supervisor? } (fictitious),
 *        perDevice: { code: accepted } imported counts (dashboard),
 *        paired: [A4 paired device], seq: last op seq of this device }]
 * @param {string|null} [seed.active] eventId of the active event
 * @param {boolean} [seed.secure] screen lock set (H1); default true
 */
export function createFakeDevice({
  events = [],
  active = null,
  secure = true,
} = {}) {
  const device = {
    secure,
    active,
    created: 0,
    events: new Map(),
  };
  events.forEach(e => addEvent(device, e));
  return device;
}

function addEvent(device, e) {
  const pins = {};
  for (const [role, pin] of Object.entries(e.pins || {})) {
    if (pin !== null && pin !== undefined) {
      pins[role] = newPinRecord(String(pin));
    }
  }
  device.events.set(e.eventId, {
    info: {
      eventId: e.eventId,
      mode: e.mode,
      deviceCode: e.deviceCode,
      state: e.state || 'active',
      name: e.name,
      eventDate: e.eventDate,
      minAge: e.minAge,
      cap: e.cap || 1,
      display: e.display || 'ticket',
      supervisorContact: e.supervisorContact || null,
      fingerprint: e.fingerprint || '0000 0000 0000 0000',
    },
    finishing: !!e.finishing,
    pins,
    imported: { ...(e.perDevice || {}) },
    paired: (e.paired || []).map(p => ({ ...p })),
    seq: e.seq || 0,
    registrations: [],
    refusals: [],
    lookups: [],
    lookupLocked: false,
    audit: [],
  });
}

/**
 * One JS runtime's view of the native modules over `device`.
 * @param {object} device createFakeDevice()
 * @param {object} [options]
 * @param {()=>number} [options.now] ms clock (monotonic and wall in one)
 * @param {number} [options.delayMs] simulated key-creation / wipe time
 * @param {(ms:number)=>Promise} [options.wait]
 * @param {string|null} [options.failCreateWith] code createEvent rejects with
 * @param {Array} [options.pairedDevices] paired devices of a new event
 */
export function createFakeServices(device, options = {}) {
  const {
    now = () => Date.now(),
    delayMs = 0,
    wait = ms =>
      new Promise(resolve => {
        setTimeout(resolve, ms);
      }),
    failCreateWith = null,
    pairedDevices = [],
    authDelayMs = 0,
  } = options;

  // In-process native state: lost on restart (a new createFakeServices).
  let win = null; // { eventId, role, openedAt }
  let hostActive = true; // AuthWindows.hostActive (onHostResume / Pause)
  let generation = 0; // AuthWindows.generation, bumped by closeAll
  const closeAll = () => {
    win = null;
    generation += 1;
  };
  let issued = { eventId: null, refs: new Map() };

  const guard = () => {
    if (!device.secure) {
      throw fail('E_DEVICE_NOT_SECURE');
    }
  };
  const requireEvent = eventId => {
    if (typeof eventId !== 'string' || !EVENT_ID_RE.test(eventId)) {
      throw fail('E_INVALID_ARGUMENT');
    }
    const e = device.events.get(eventId);
    if (!e || (e.info.state !== 'active' && e.info.state !== 'closed')) {
      throw fail('E_EVENT_NOT_FOUND');
    }
    return e;
  };
  const hasPins = (e, roles) => roles.every(r => !!e.pins[r]);
  const requireWritable = eventId => {
    const e = requireEvent(eventId);
    if (e.info.state !== 'active') {
      throw fail('E_INVALID_ARGUMENT');
    }
    if (e.finishing && e.info.mode === 'agent') {
      throw fail('E_EVENT_FINISHING');
    }
    if (!hasPins(e, REQUIRED_FOR_REGISTRATION[e.info.mode])) {
      throw fail('E_PINS_PENDING');
    }
    return e;
  };
  const applicableRole = (e, role) => {
    if (!ROLES[e.info.mode] || !ROLES[e.info.mode].includes(role)) {
      throw fail('E_INVALID_ARGUMENT');
    }
    return role;
  };

  // AuthWindows: one window per process.
  const isOpen = (eventId, role) => {
    if (!win) {
      return false;
    }
    const age = now() - win.openedAt;
    if (age < 0 || age >= AUTH_WINDOW_MS) {
      win = null;
      return false;
    }
    return win.eventId === eventId && win.role === role;
  };
  const consume = (eventId, role) => {
    if (!isOpen(eventId, role)) {
      return false;
    }
    win = null;
    return true;
  };
  /** PakAuth.requireWindow: pins_pending first, then the window. */
  const requireWindow = (e, role) => {
    if (!hasPins(e, REQUIRED_FOR_STATE[e.info.mode])) {
      throw fail('E_PINS_PENDING');
    }
    if (!consume(e.info.eventId, role)) {
      throw fail('E_AUTH_REQUIRED');
    }
  };

  const issue = (eventId, ref) => {
    if (issued.eventId !== eventId) {
      issued = { eventId, refs: new Map() };
    }
    issued.refs.delete(ref);
    issued.refs.set(ref, now());
    while (issued.refs.size > 64) {
      issued.refs.delete(issued.refs.keys().next().value);
    }
  };
  const wasIssued = (eventId, ref) => {
    if (issued.eventId !== eventId || !issued.refs.has(ref)) {
      return false;
    }
    if (now() - issued.refs.get(ref) > REF_TTL_MS) {
      issued.refs.delete(ref);
      return false;
    }
    return true;
  };

  const lookupState = e => {
    const t = now();
    const used = e.lookups.filter(at => at > t - LOOKUP_WINDOW_MS).length;
    const remaining = Math.max(0, LOOKUP_LIMIT - used);
    return {
      locked: e.lookupLocked || remaining === 0,
      remaining: e.lookupLocked ? 0 : remaining,
    };
  };

  const remainingWait = (count, last) => {
    const w = backoffMs(count);
    return w === 0 ? 0 : Math.max(0, w - Math.max(0, now() - last));
  };
  const agentLocked = (role, rec) =>
    role === 'agent' && rec.failures >= AGENT_LOCK_AFTER;

  const pakAuth = {
    async verifyPin(eventId, role, pin) {
      // Read when the call is made, as native does on the JS thread.
      const gen = generation;
      if (authDelayMs > 0) {
        await wait(authDelayMs);
      }
      guard();
      const e = requireEvent(eventId);
      applicableRole(e, role);
      if (!hasPins(e, REQUIRED_FOR_STATE[e.info.mode])) {
        throw fail('E_PINS_PENDING');
      }
      const rec = e.pins[role];
      if (!rec) {
        throw fail('E_PINS_PENDING');
      }
      if (agentLocked(role, rec)) {
        return { ok: false, locked: true, retryAfterSec: 0 };
      }
      const left = remainingWait(rec.failures, rec.lastFailureAt);
      if (left > 0) {
        return { ok: false, locked: true, retryAfterSec: toSec(left) };
      }
      // Pessimistic: counted before the comparison (§11.9 item 4).
      rec.failures += 1;
      rec.lastFailureAt = now();
      const ok = typeof pin === 'string' && PIN_RE.test(pin) && pin === rec.pin;
      if (ok) {
        rec.failures = 0;
        rec.lastFailureAt = 0;
        rec.reuse = 0;
        rec.lastReuseAt = 0;
        // AuthWindows.open: refused while paused or after a closeAll since
        // the call was made; the PIN was still right.
        if (hostActive && gen === generation) {
          win = { eventId, role, openedAt: now() };
        }
        return { ok: true, locked: false, retryAfterSec: 0 };
      }
      if (agentLocked(role, rec)) {
        e.audit.push({ reason: 'locked_agent_pin', role });
        return { ok: false, locked: true, retryAfterSec: 0 };
      }
      const w = backoffMs(rec.failures);
      return { ok: false, locked: w > 0, retryAfterSec: toSec(w) };
    },

    async setPin(eventId, role, pin) {
      guard();
      const e = requireEvent(eventId);
      applicableRole(e, role);
      if (e.info.state !== 'active') {
        throw fail('E_INVALID_ARGUMENT');
      }
      if (typeof pin !== 'string' || !PIN_RE.test(pin)) {
        throw fail('E_PIN_FORMAT');
      }
      const existing = e.pins[role];
      let by = null;
      if (!existing) {
        if (e.info.mode === 'agent') {
          by = null;
        } else if (role === 'agent' && isOpen(eventId, 'admin')) {
          by = 'admin';
        } else if (role === 'agent' && isOpen(eventId, 'supervisor')) {
          by = 'supervisor';
        } else {
          throw fail('E_AUTH_REQUIRED');
        }
      } else if (isOpen(eventId, role)) {
        by = role;
      } else if (role === 'agent' && isOpen(eventId, 'supervisor')) {
        by = 'supervisor';
      } else {
        throw fail('E_AUTH_REQUIRED');
      }
      if (by && !consume(eventId, by)) {
        throw fail('E_AUTH_REQUIRED');
      }
      // Reuse comparisons, charged before comparing (§11.9 item 3).
      const live = mustDiffer(e.info.mode, role)
        .filter(r => e.pins[r] && !agentLocked(r, e.pins[r]))
        .map(r => e.pins[r]);
      if (live.some(rec => remainingWait(rec.reuse, rec.lastReuseAt) > 0)) {
        throw fail('E_PIN_LOCKED');
      }
      live.forEach(rec => {
        rec.reuse += 1;
        rec.lastReuseAt = now();
      });
      if (live.some(rec => rec.pin === pin)) {
        throw fail('E_PIN_REUSED');
      }
      if (existing && by === 'supervisor' && role === 'agent') {
        e.audit.push({ reason: 'reset_agent_pin', role });
      }
      e.pins[role] = newPinRecord(pin);
    },

    async lockSession(eventId) {
      // Windows close before anything else, even with a bad id (§11.9 item 6).
      closeAll();
      guard();
      requireEvent(eventId);
    },
  };

  const pakStore = {
    async getActiveEvent() {
      guard();
      const e = device.active && device.events.get(device.active);
      if (!e || e.info.state !== 'active') {
        return null;
      }
      return {
        ...e.info,
        expiredCards: 'refuse',
        rulesLocked: false,
        pinsSet: {
          admin: !!e.pins.admin,
          agent: !!e.pins.agent,
          supervisor: !!e.pins.supervisor,
        },
      };
    },

    async listEvents() {
      guard();
      return [...device.events.values()].map(e => ({
        eventId: e.info.eventId,
        state: e.info.state,
        name: e.info.name,
        eventDate: e.info.eventDate,
      }));
    },

    async findByRef(eventId, ref) {
      guard();
      const e = requireEvent(eventId);
      if (!isRef(ref)) {
        throw fail('E_INVALID_ARGUMENT');
      }
      if (!wasIssued(eventId, ref)) {
        throw fail('E_REF_NOT_ISSUED');
      }
      const hit = e.registrations.find(r => r.ref === ref);
      return hit ? { ticket: hit.ticket, deviceCode: hit.deviceCode } : null;
    },

    async commitRegistration(eventId, registration) {
      guard();
      const e = requireWritable(eventId);
      const { ref, birthYear, presenceChecked } = registration || {};
      if (presenceChecked !== true) {
        throw fail('E_INVALID_ARGUMENT');
      }
      if (!isRef(ref)) {
        throw fail('E_STORE_INVALID_VALUE');
      }
      if (
        !Number.isInteger(birthYear) ||
        birthYear < 1900 ||
        birthYear > new Date(now()).getFullYear()
      ) {
        throw fail('E_STORE_INVALID_VALUE');
      }
      if (!wasIssued(eventId, ref)) {
        throw fail('E_REF_NOT_ISSUED');
      }
      if (e.registrations.some(r => r.ref === ref)) {
        throw fail('E_STORE_DUPLICATE');
      }
      e.seq += 1;
      const ticket = `${e.info.deviceCode}-${pad(e.seq, 4)}`;
      e.registrations.push({
        ticket,
        ref,
        birthYear,
        deviceCode: e.info.deviceCode,
        seq: e.seq,
        at: now(),
      });
      return { ticket, seq: e.seq };
    },

    async recordRefusal(eventId, reasonCode) {
      guard();
      const e = requireWritable(eventId);
      if (!REFUSAL_REASONS.includes(reasonCode)) {
        throw fail('E_STORE_INVALID_VALUE');
      }
      e.seq += 1;
      e.refusals.push({ reasonCode, seq: e.seq });
      return { seq: e.seq };
    },

    async lastOutcome(eventId) {
      guard();
      const e = requireEvent(eventId);
      const own = e.registrations.filter(
        r => r.deviceCode === e.info.deviceCode,
      );
      const last = own[own.length - 1];
      return last ? { ticket: last.ticket, at: last.at } : null;
    },

    async getCounts(eventId) {
      guard();
      const e = requireEvent(eventId);
      const per = { ...e.imported };
      e.registrations.forEach(r => {
        per[r.deviceCode] = (per[r.deviceCode] || 0) + 1;
      });
      const refusedByReason = {};
      e.refusals.forEach(r => {
        refusedByReason[r.reasonCode] =
          (refusedByReason[r.reasonCode] || 0) + 1;
      });
      const perDevice = Object.keys(per)
        .sort()
        .map(deviceCode => ({ deviceCode, accepted: per[deviceCode] }));
      return {
        accepted: perDevice.reduce((n, d) => n + d.accepted, 0),
        refusedByReason,
        perDevice,
      };
    },

    async getManualLookupState(eventId) {
      guard();
      return lookupState(requireEvent(eventId));
    },

    async resetManualLookup(eventId) {
      guard();
      const e = requireWritable(eventId);
      if (!consume(eventId, 'supervisor')) {
        throw fail('E_AUTH_REQUIRED');
      }
      e.lookups = [];
      e.lookupLocked = false;
      e.audit.push({ reason: 'lookup_reset', role: 'supervisor' });
    },
  };

  /** The PakScanner entry points of the registration path (not on the spec yet). */
  const scanner = {
    /** §4.1 + L12: every call consumes one manual lookup, then normalizes. */
    async hmacReference(eventId, idInput) {
      guard();
      const e = requireWritable(eventId);
      if (lookupState(e).locked) {
        throw fail('E_LOOKUP_LOCKED');
      }
      e.lookups.push(now());
      if (lookupState(e).remaining === 0) {
        e.lookupLocked = true;
        e.audit.push({ reason: 'lookup_locked', role: 'agent' });
      }
      const canonicalId = fakeCanonical(idInput);
      if (!canonicalId) {
        throw fail('E_INVALID_ID');
      }
      const ref = fakeRef(eventId, canonicalId);
      issue(eventId, ref);
      return { ref, canonicalId };
    },

    /** DEV demo only: what `onIdStable { ref }` gives for a scanned card. */
    issueScanRef(eventId, idValue) {
      const canonicalId = fakeCanonical(idValue);
      if (!canonicalId) {
        return null;
      }
      const ref = fakeRef(eventId, canonicalId);
      issue(eventId, ref);
      return ref;
    },
  };

  const getEvent = eventId => requireEvent(eventId);

  const pakEvent = {
    async createEvent(config, adminPin, supervisorPin) {
      await wait(delayMs);
      guard();
      const a = device.active && device.events.get(device.active);
      if (a && a.info.state === 'active') {
        throw fail('E_EVENT_EXISTS');
      }
      for (const p of [adminPin, supervisorPin]) {
        if (typeof p !== 'string' || !PIN_RE.test(p)) {
          throw fail('E_PIN_FORMAT');
        }
      }
      if (adminPin === supervisorPin) {
        throw fail('E_PIN_REUSED');
      }
      if (!validateEventConfig(config).ok) {
        throw fail('E_STORE_INVALID_VALUE');
      }
      if (failCreateWith) {
        throw fail(failCreateWith);
      }
      device.created += 1;
      const eventId = `DevEvent${pad(device.created, 14)}`; // 22 chars
      const fingerprint = `0000 0000 0000 ${pad(device.created, 4)}`;
      const t = now();
      addEvent(device, {
        ...config,
        eventId,
        mode: 'admin',
        deviceCode: ADMIN_DEVICE_CODE,
        fingerprint,
        perDevice: Object.fromEntries(
          pairedDevices.map(d => [d.deviceCode, d.accepted || 0]),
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
        pins: { admin: adminPin, supervisor: supervisorPin },
      });
      device.active = eventId;
      return { eventId, deviceCode: ADMIN_DEVICE_CODE, fingerprint };
    },

    async getPairedDevices(eventId) {
      guard();
      return getEvent(eventId).paired.map(p => ({ ...p }));
    },

    async abandonEvent(eventId) {
      guard();
      const e = getEvent(eventId);
      if (e.info.mode !== 'agent') {
        // A4 lists no wrong-mode code for abandon (open question).
        throw fail('E_INVALID_ARGUMENT');
      }
      requireWindow(e, 'supervisor');
      await wait(delayMs);
      device.events.delete(eventId);
      if (device.active === eventId) {
        device.active = null;
      }
      issued = { eventId: null, refs: new Map() };
    },
  };

  return {
    pakEvent,
    pakStore,
    pakAuth,
    scanner,
    /**
     * Host pause (app background): no window may open, the open one is
     * closed (generation bumped), issued refs forgotten.
     */
    background() {
      hostActive = false;
      closeAll();
      issued = { eventId: null, refs: new Map() };
    },
    /** Host resume: windows may open again (none is reopened). */
    foreground() {
      hostActive = true;
    },
  };
}

// One phone and one set of fakes per JS runtime, so a fatal reset (AppRoot
// remount) keeps the in-memory event, as the native store will.
let devFakeSingleton = null;

/** The debug build's default services: a fresh install. */
export function devFakeServices() {
  if (!devFakeSingleton) {
    devFakeSingleton = createFakeServices(createFakeDevice(), {
      delayMs: 2500,
      pairedDevices: DEV_ADMIN_DEMO_DEVICES,
    });
  }
  return devFakeSingleton;
}
