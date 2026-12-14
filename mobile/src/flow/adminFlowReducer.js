/**
 * PD-082 / PD-083 / PD-086 / PD-091 / PD-092 — Admin-shell state machine
 * (pure reducer; side effects live in RoleRouter.jsx).
 *
 * Screens:
 *  loading   reading PakStore.getActiveEvent()
 *  chooser   "Create an event" / "Join an event" (PD-082)
 *  join      stub: pairing comes later (PD-085)
 *  create    new-event form, design screen 11 (PD-083)
 *  creating  PakEvent.createEvent in progress
 *  home      admin home (PD-086, V1 scope)
 *  pair      stub: pairing comes later (PD-084)
 *  agent     the agent flow (agent device, or the admin phone as A01)
 *  tools     supervisor tools menu (PD-091); opening it needs no PIN
 *  abandon   abandon event, agent device only (PD-092 AC1, D-25)
 *  supPin    supervisor PIN, asked right before ONE privileged call
 *  adminPin  admin PIN lock (PD-086 AC5b, PD-070 AC7): cold start and
 *            fatal reset (every ROUTE to an admin event), background,
 *            and leaving A01 via "Admin home"; also the current admin PIN
 *            before a change (`adminPurpose` 'change')
 *  newPin    type a new PIN twice: the admin and supervisor PINs of a new
 *            event (PD-083 AC1, PD-070 AC2), or a new admin PIN
 *  unavailable  the device state cannot be read (E_DEVICE_NOT_SECURE or
 *            another code): no route at all
 *
 * Supervisor authorization follows ADR-0001 A4 §11.1: PakAuth.verifyPin
 * opens a native window valid for one call, so the PIN is asked before
 * each privileged action (`pending`: 'lookup' | 'abandon') and the action
 * runs right after a successful check. There is no JS "tools session".
 *
 * Nothing here is persisted. The form holds event settings only (no
 * identity data). PIN digits (A4 §11.6): typed into `pin`, moved into
 * `pinCheck.pin` on OK, dropped by PIN_SENT right after the native call is
 * made; a new PIN typed twice waits in `newPin` / `createAdminPin` /
 * `pendingPins` only until its call (createEvent: CREATE_SENT; admin
 * change: the result, kept only when the current admin PIN was refused so
 * nothing was sent). Every exit, lock and background drops them.
 */
import {
  daysInMonth,
  defaultEventConfig,
  EVENT_DISPLAY,
  formatIsoDate,
  MAX_MAJORITY_AGE,
  MIN_MAJORITY_AGE,
  parseIsoDate,
  validateEventConfig,
} from '@pakdraw/domain';
import { ROUTES } from './roleRoute';

export const ADMIN_SCREENS = Object.freeze([
  'loading',
  'chooser',
  'join',
  'create',
  'creating',
  'home',
  'pair',
  'agent',
  'tools',
  'abandon',
  'supPin',
  'adminPin',
  'newPin',
  'unavailable',
]);

/** Screens behind the admin PIN on the admin device (PD-086 AC5b). */
export const ADMIN_LOCKED_SCREENS = Object.freeze([
  'home',
  'pair',
  'tools',
  'abandon',
  'supPin',
  'adminPin',
  'newPin',
]);

/** Screens that belong to the supervisor (leaving them locks the session). */
export const SUPERVISOR_SCREENS = Object.freeze(['tools', 'abandon', 'supPin']);

/**
 * Active-event states in which the admin phone may not register (D-33,
 * PD-086 AC6). TODO(PD-072/PD-073 amendment): A4 does not enumerate
 * `state` yet; these names follow the backlog.
 */
export const REGISTRATION_BLOCKED_STATES = Object.freeze(['draw', 'handover']);

export const PIN_MIN = 4;
export const PIN_MAX = 6;

/** Years offered by the event-date picker, relative to today. */
const DATE_YEARS_BACK = 1;
const DATE_YEARS_AHEAD = 5;

const SCREEN_FOR_ROUTE = Object.freeze({
  [ROUTES.CHOOSER]: 'chooser',
  [ROUTES.ADMIN]: 'home',
  [ROUTES.AGENT]: 'agent',
});

const NO_GATE = Object.freeze({
  pin: '',
  pinCheck: null,
  pinError: null,
  pinWait: null,
  pending: null,
  newPin: null,
  newPinFor: null,
  newPinStep: null,
  adminPurpose: null,
  createAdminPin: null,
});

const NO_FORM = Object.freeze({
  form: null,
  formAck: false,
  dateDraft: null,
  askNames: false,
  pendingConfig: null,
  pendingPins: null,
  createError: null,
});

export function createAdminState({ today }) {
  return {
    screen: 'loading',
    role: null,
    event: null,
    today,
    dashboard: null,
    ...NO_FORM,
    ...NO_GATE,
    pinSeq: 0,
    homeNotice: null,
    createInterrupted: false,
    unavailable: null,
    toolsNotice: null,
    lookupBusy: false,
    abandonTyped: '',
    abandonBusy: false,
    abandonError: null,
  };
}

/** Why "Create event" is disabled, or null (PD-083 AC1, AC3). */
export function createBlockReason(state) {
  if (!state.form) {
    return 'form';
  }
  const { errors } = validateEventConfig(state.form);
  if (errors.length) {
    return errors[0];
  }
  return state.formAck ? null : 'ack';
}

export const canRegisterA01 = dashboard =>
  !!dashboard && !REGISTRATION_BLOCKED_STATES.includes(dashboard.state);

/** Case- and space-insensitive match of the typed device code. */
export const abandonConfirmed = (typed, deviceCode) =>
  !!deviceCode &&
  String(typed || '')
    .replace(/\s+/g, '')
    .toUpperCase() === String(deviceCode).toUpperCase();

/**
 * Admin home model from the A4 reads: getActiveEvent, getCounts and
 * getPairedDevices. Counts, codes and times only. Discarded and revoked
 * devices are left out of the V1 list (PD-071 lists them).
 */
export function buildDashboard(active, counts, paired) {
  const per = new Map(
    ((counts && counts.perDevice) || []).map(d => [d.deviceCode, d.accepted]),
  );
  const self = active.deviceCode;
  const devices = [
    { code: self, count: per.get(self) || 0, lastImportAt: null, self: true },
  ].concat(
    (paired || [])
      .filter(p => p.state !== 'discarded' && p.state !== 'revoked')
      .map(p => ({
        code: p.deviceCode,
        count: per.get(p.deviceCode) || 0,
        lastImportAt: p.lastImportAt,
        self: false,
      })),
  );
  return {
    name: active.name,
    eventDate: active.eventDate,
    state: active.state,
    total: counts ? counts.accepted : 0,
    devices,
  };
}

/** Day/month wrap within their range; the day is clamped to the month. */
export function stepDate(date, part, delta, today) {
  let { y, m, d } = date;
  if (part === 'd') {
    const n = daysInMonth(y, m);
    d = ((d - 1 + delta + n) % n) + 1;
  } else if (part === 'm') {
    m = ((m - 1 + delta + 12) % 12) + 1;
  } else if (part === 'y') {
    y = Math.min(
      today.y + DATE_YEARS_AHEAD,
      Math.max(today.y - DATE_YEARS_BACK, y + delta),
    );
  }
  return { y, m, d: Math.min(d, daysInMonth(y, m)) };
}

/** Error kind shown for a closed code (fixed texts, never the code). */
export function pinErrorKind(code) {
  switch (code) {
    case 'E_PIN_REUSED':
      return 'reused';
    case 'E_PIN_LOCKED':
      return 'paused';
    case 'E_AUTH_REQUIRED':
      return 'expired';
    case 'E_DEVICE_NOT_SECURE':
      return 'notSecure';
    case 'E_PINS_PENDING':
      return 'pending';
    case 'E_PIN_FORMAT':
      return 'failed';
    default:
      return 'failed';
  }
}

const adminLock = state => ({
  ...state,
  ...NO_GATE,
  ...NO_FORM,
  screen: 'adminPin',
  adminPurpose: 'unlock',
  toolsNotice: null,
  homeNotice: null,
  abandonTyped: '',
  abandonError: null,
});

const toNewPin = (state, newPinFor, extra) => ({
  ...state,
  ...NO_GATE,
  createAdminPin: newPinFor === 'createSup' ? state.createAdminPin : null,
  screen: 'newPin',
  newPinFor,
  newPinStep: 'enter',
  ...(extra || {}),
});

/** OK on the new-PIN pad: first entry, then the confirmation. */
function newPinOk(state) {
  const pin = state.pin;
  if (state.newPinStep !== 'confirm') {
    return {
      ...state,
      pin: '',
      pinError: null,
      newPin: pin,
      newPinStep: 'confirm',
    };
  }
  if (pin !== state.newPin) {
    return toNewPin(state, state.newPinFor, { pinError: { kind: 'mismatch' } });
  }
  switch (state.newPinFor) {
    case 'adminChange':
      // The current admin PIN opens the window for setPin, right before it.
      return {
        ...state,
        pin: '',
        pinError: null,
        newPinStep: null,
        screen: 'adminPin',
        adminPurpose: 'change',
      };
    case 'createAdmin':
      return toNewPin({ ...state, createAdminPin: pin }, 'createSup');
    case 'createSup':
      return {
        ...state,
        ...NO_GATE,
        screen: 'creating',
        pendingPins: { admin: state.createAdminPin, supervisor: pin },
        createError: null,
      };
    default:
      return state;
  }
}

function pinKey(state, key) {
  if (state.pinCheck) {
    return state;
  }
  if (key === 'back') {
    return { ...state, pin: state.pin.slice(0, -1), pinError: null };
  }
  if (key === 'ok') {
    if (state.pin.length < PIN_MIN) {
      return state;
    }
    if (state.screen === 'newPin') {
      return newPinOk(state);
    }
    const id = state.pinSeq + 1;
    return {
      ...state,
      pin: '',
      pinSeq: id,
      pinError: null,
      pinWait: null,
      pinCheck: {
        id,
        purpose: state.screen === 'supPin' ? 'supervisor' : state.adminPurpose,
        pin: state.pin,
        newPin: state.newPin,
      },
    };
  }
  if (/^[0-9]$/.test(key) && state.pin.length < PIN_MAX) {
    return { ...state, pin: state.pin + key, pinError: null };
  }
  return state;
}

/** A refused verifyPin: same screen, error or wait shown. */
function refused(state, outcome) {
  return outcome.status === 'wait'
    ? { ...state, pinWait: { sec: outcome.retryAfterSec }, pinError: null }
    : { ...state, pinWait: null, pinError: { kind: 'wrong' } };
}

function pinResult(state, action) {
  if (!state.pinCheck || state.pinCheck.id !== action.id) {
    return state;
  }
  const outcome = action.outcome || { status: 'error', code: 'E_UNKNOWN' };
  const purpose = state.pinCheck.purpose;
  const done = { ...state, pin: '', pinCheck: null };
  const verifyRefused =
    outcome.status === 'wrong' ||
    outcome.status === 'wait' ||
    outcome.status === 'agentLocked';
  if (purpose === 'unlock') {
    if (outcome.status === 'ok') {
      return { ...done, ...NO_GATE, screen: 'home' };
    }
    return verifyRefused
      ? refused(done, outcome)
      : { ...done, pinError: { kind: pinErrorKind(outcome.code) } };
  }
  if (purpose === 'change') {
    if (outcome.status === 'ok') {
      return { ...done, ...NO_GATE, screen: 'home', homeNotice: 'pinChanged' };
    }
    if (outcome.status === 'wait') {
      // A wait (L3): the new PIN is not kept through it; type it again.
      return toNewPin(done, 'adminChange', {
        pinWait: { sec: outcome.retryAfterSec },
      });
    }
    if (verifyRefused) {
      // A wrong PIN sent nothing to setPin: the new PIN stays for a retry.
      return refused(done, outcome);
    }
    return toNewPin(done, 'adminChange', {
      pinError: { kind: pinErrorKind(outcome.code) },
    });
  }
  // Supervisor gate (PD-070 AC4/AC8).
  if (state.screen !== 'supPin') {
    return done;
  }
  if (outcome.status !== 'ok') {
    return verifyRefused
      ? refused(done, outcome)
      : { ...done, pinError: { kind: pinErrorKind(outcome.code) } };
  }
  // The native window is open for one call: run the action now.
  return state.pending === 'abandon'
    ? { ...done, ...NO_GATE, screen: 'abandon', abandonBusy: true }
    : { ...done, ...NO_GATE, screen: 'tools', lookupBusy: true };
}

/** Where the supervisor screens return: admin home, or the agent flow. */
const toolsHome = state => (state.role === 'admin' ? 'home' : 'agent');

/** Leave every supervisor screen (background, Done). */
const leaveSupervisor = state => ({
  ...state,
  ...NO_GATE,
  screen: toolsHome(state),
  toolsNotice: null,
  abandonTyped: '',
  abandonError: null,
});

export function adminFlowReducer(state, action) {
  switch (action.type) {
    case 'ROUTE': {
      const route = action.route;
      const next = {
        ...createAdminState({ today: state.today }),
        pinSeq: state.pinSeq,
        screen: SCREEN_FOR_ROUTE[route] || 'agent',
        role: route === ROUTES.ADMIN ? 'admin' : 'agent',
        event: action.event || null,
      };
      // Admin home is behind the admin PIN on every entry (cold start,
      // fatal reset remount, PD-086 AC5b), except right after creation,
      // where the admin has just chosen it.
      // L4: if the app went to the background while the event was being
      // created, admin home is locked like any other entry.
      return route === ROUTES.ADMIN &&
        !(action.unlocked && !state.createInterrupted)
        ? { ...next, screen: 'adminPin', adminPurpose: 'unlock' }
        : next;
    }
    case 'UNAVAILABLE':
      return {
        ...createAdminState({ today: state.today }),
        pinSeq: state.pinSeq,
        screen: 'unavailable',
        unavailable: action.variant || 'unavailable',
      };
    case 'CHOOSE_CREATE':
      return state.screen === 'chooser'
        ? {
            ...state,
            ...NO_FORM,
            screen: 'create',
            form: defaultEventConfig(state.today),
          }
        : state;
    case 'CHOOSE_JOIN':
      return state.screen === 'chooser' ? { ...state, screen: 'join' } : state;
    case 'BACK':
      switch (state.screen) {
        case 'join':
        case 'create':
          // Nothing was created: the form is discarded (PD-082 AC2).
          return { ...state, ...NO_FORM, screen: 'chooser' };
        case 'pair':
          return { ...state, screen: 'home' };
        case 'newPin':
          return state.newPinFor === 'adminChange'
            ? { ...state, ...NO_GATE, screen: 'home' }
            : { ...state, ...NO_GATE, screen: 'create' };
        case 'adminPin':
          return state.adminPurpose === 'change' && !state.pinCheck
            ? { ...state, ...NO_GATE, screen: 'home' }
            : state;
        case 'supPin':
          // Cancel the pending action, back to where it was asked.
          return {
            ...state,
            ...NO_GATE,
            screen: state.pending === 'abandon' ? 'abandon' : 'tools',
          };
        case 'tools':
          return leaveSupervisor(state);
        case 'abandon':
          return state.abandonBusy
            ? state
            : {
                ...state,
                screen: 'tools',
                abandonTyped: '',
                abandonError: null,
              };
        default:
          return state;
      }

    // Create-event form (PD-083), in the A4 createEvent config shape.
    case 'FORM_NAME':
      return state.form
        ? { ...state, form: { ...state.form, name: String(action.value) } }
        : state;
    case 'FORM_AGE': {
      if (!state.form) {
        return state;
      }
      const minAge = Math.min(
        MAX_MAJORITY_AGE,
        Math.max(MIN_MAJORITY_AGE, state.form.minAge + action.delta),
      );
      return { ...state, form: { ...state.form, minAge } };
    }
    case 'FORM_DISPLAY':
      if (!state.form) {
        return state;
      }
      // Ticket + name is public data: it needs a second confirmation
      // before it is selected (PD-083 AC2).
      return action.value === EVENT_DISPLAY.TICKET_NAME
        ? { ...state, askNames: true }
        : {
            ...state,
            askNames: false,
            form: { ...state.form, display: EVENT_DISPLAY.TICKET },
          };
    case 'NAMES_CONFIRM':
      return state.form && state.askNames
        ? {
            ...state,
            askNames: false,
            form: { ...state.form, display: EVENT_DISPLAY.TICKET_NAME },
          }
        : state;
    case 'NAMES_CANCEL':
      return { ...state, askNames: false };
    case 'FORM_ACK':
      return state.form ? { ...state, formAck: !state.formAck } : state;
    case 'DATE_OPEN': {
      const date = state.form && parseIsoDate(state.form.eventDate);
      return date ? { ...state, dateDraft: { ...date } } : state;
    }
    case 'DATE_STEP':
      return state.dateDraft
        ? {
            ...state,
            dateDraft: stepDate(
              state.dateDraft,
              action.part,
              action.delta,
              state.today,
            ),
          }
        : state;
    case 'DATE_USE':
      return state.form && state.dateDraft
        ? {
            ...state,
            form: { ...state.form, eventDate: formatIsoDate(state.dateDraft) },
            dateDraft: null,
          }
        : state;
    case 'DATE_CANCEL':
      return { ...state, dateDraft: null };
    case 'CREATE_START': {
      if (state.screen !== 'create' || createBlockReason(state) !== null) {
        return state;
      }
      const { config } = validateEventConfig(state.form);
      // The admin and supervisor PINs come next (PD-083 AC1, PD-070 AC2).
      return toNewPin(
        { ...state, pendingConfig: config, createError: null },
        'createAdmin',
      );
    }
    case 'CREATE_SENT':
      return { ...state, pendingPins: null };
    case 'CREATE_FAILED':
      if (state.screen !== 'creating') {
        return state;
      }
      if (action.code === 'E_PIN_REUSED' || action.code === 'E_PIN_FORMAT') {
        return toNewPin(
          { ...state, pendingPins: null, createInterrupted: false },
          'createAdmin',
          { pinError: { kind: pinErrorKind(action.code) } },
        );
      }
      return {
        ...state,
        screen: 'create',
        pendingConfig: null,
        pendingPins: null,
        createInterrupted: false,
        createError: action.code || 'E_INTERNAL',
      };

    // Admin home (PD-086)
    case 'DASHBOARD':
      return { ...state, dashboard: action.dashboard };
    case 'REGISTER_A01':
      return state.screen === 'home' && canRegisterA01(state.dashboard)
        ? { ...state, screen: 'agent' }
        : state;
    case 'EXIT_A01':
      // Leaving A01 needs the admin PIN (PD-086 AC5b): the agent PIN never
      // opens admin home.
      return state.role === 'admin' && state.screen === 'agent'
        ? adminLock(state)
        : state;
    case 'CHANGE_ADMIN_PIN':
      return state.screen === 'home' && state.role === 'admin'
        ? toNewPin({ ...state, homeNotice: null }, 'adminChange')
        : state;
    case 'PAIR':
      return state.screen === 'home' ? { ...state, screen: 'pair' } : state;

    // Supervisor tools (PD-091) and the per-call PIN gate (PD-070 AC4).
    case 'TOOLS':
      // From the agent flow only on an agent device (L2): on A01, "Done"
      // would otherwise lead to admin home without the admin PIN.
      return state.screen === 'home' ||
        (state.screen === 'agent' && state.role === 'agent')
        ? { ...state, ...NO_GATE, screen: 'tools', toolsNotice: null }
        : state;
    case 'LOOKUP_REQUEST':
      return state.screen === 'tools' && !state.lookupBusy
        ? {
            ...state,
            ...NO_GATE,
            screen: 'supPin',
            pending: 'lookup',
            toolsNotice: null,
          }
        : state;
    case 'ABANDON_OPEN':
      // Admin abandon comes after V1 (PD-092 AC2, D-37 / OQ-34).
      if (state.screen !== 'tools') {
        return state;
      }
      return state.role === 'admin'
        ? { ...state, toolsNotice: 'abandonLater' }
        : {
            ...state,
            screen: 'abandon',
            abandonTyped: '',
            abandonError: null,
          };
    case 'ABANDON_TYPE':
      return state.screen === 'abandon' && !state.abandonBusy
        ? { ...state, abandonTyped: String(action.value), abandonError: null }
        : state;
    case 'ABANDON_REQUEST':
      return state.screen === 'abandon' &&
        !state.abandonBusy &&
        state.role === 'agent' &&
        state.event &&
        abandonConfirmed(state.abandonTyped, state.event.deviceCode)
        ? { ...state, ...NO_GATE, screen: 'supPin', pending: 'abandon' }
        : state;
    case 'PIN_KEY':
      return state.screen === 'supPin' ||
        state.screen === 'adminPin' ||
        state.screen === 'newPin'
        ? pinKey(state, action.key)
        : state;
    case 'PIN_SENT':
      if (!state.pinCheck || state.pinCheck.id !== action.id) {
        return state;
      }
      return {
        ...state,
        pin: '',
        pinCheck: { id: state.pinCheck.id, purpose: state.pinCheck.purpose },
      };
    case 'PIN_RESULT':
      return pinResult(state, action);
    case 'LOOKUP_RESET_DONE':
      return {
        ...state,
        lookupBusy: false,
        toolsNotice: action.ok
          ? 'lookupDone'
          : action.code === 'E_AUTH_REQUIRED'
          ? 'authRequired'
          : 'lookupFail',
      };
    case 'ABANDON_FAILED':
      return {
        ...state,
        abandonBusy: false,
        abandonError: action.code || 'E_INTERNAL',
      };
    case 'BACKGROUND':
    case 'IDLE':
      // Background, and inactivity in the foreground (PD-063): the same
      // lock. Admin device: admin home and its screens lock (PD-086 AC5b).
      // The A01 agent flow locks itself on its agent PIN.
      if (state.screen === 'creating') {
        // L4: creation finishes behind the admin PIN.
        return { ...state, createInterrupted: true };
      }
      if (
        state.role === 'admin' &&
        ADMIN_LOCKED_SCREENS.includes(state.screen)
      ) {
        return adminLock(state);
      }
      // New-event PINs typed so far are dropped (back to the form).
      if (state.screen === 'newPin') {
        return { ...state, ...NO_GATE, screen: 'create' };
      }
      // Leaving the app ends any supervisor screen and typed PIN.
      return SUPERVISOR_SCREENS.includes(state.screen) &&
        !state.abandonBusy &&
        !state.lookupBusy
        ? leaveSupervisor(state)
        : state;
    default:
      return state;
  }
}
