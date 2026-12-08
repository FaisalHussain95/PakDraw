/**
 * PD-037 — Agent flow state machine (pure reducer, like the design's `go()`).
 * Screens: pin, start, scan, flip, dup, confirm, refuse, ticket, manual,
 * stopped. Side effects (scan source, timers, registry, logs) live in
 * AgentFlow.jsx; this file only computes the next state.
 *
 * Privacy (CLAUDE.md "No PII at rest", ADR-0001 §4.5): identity values exist
 * only in `participant`, `front`, `man` and `manLookup`, in memory. Every
 * exit from a participant (next, rescan, refusal, ticket, lock, background,
 * leaving the scanner) resets them to their initial values. Nothing here is
 * persisted or logged.
 */
import { isIdInputComplete, maskIdInput } from '@pakdraw/domain';
import { manualFields } from './confirmModel';

export const SCREENS = Object.freeze([
  'pin',
  'start',
  'scan',
  'flip',
  'dup',
  'confirm',
  'refuse',
  'ticket',
  'manual',
  'stopped',
]);

/**
 * Manual lookups allowed before the supervisor must unlock (design: the 3rd
 * locks). Only the supervisor PIN resets the counter (ADR-0001 A2: the
 * lookup is a membership oracle).
 * TODO(PD-038): persist the counter per device and event, so force-stop,
 * restart or agent re-login cannot reset it (it is in memory only here).
 */
export const MANUAL_LOOKUP_LIMIT = 3;
export const PIN_MIN = 4;
export const PIN_MAX = 6;
export const TICKET_COUNTDOWN = 2;

const FRESH_SCAN = Object.freeze({
  side: 'front',
  phase: 'search',
  guide: 'whole',
  torch: false,
  attempt: 0,
  trigger: 'auto',
});

const NO_PARTICIPANT = Object.freeze({
  participant: null,
  front: null,
  man: '',
  manLookup: null,
  manError: false,
  // Any exit from the participant also orphans a pending save (F3).
  pendingSave: null,
});

const EMPTY_EDITS = Object.freeze({
  relation: null,
  gender: null,
  dob: null,
  presence: false,
});

export function createInitialState({
  screen = 'pin',
  banner = null,
  count = 0,
  lastTicket = null,
} = {}) {
  return {
    screen: SCREENS.includes(screen) ? screen : 'pin',
    pinMode: 'agent',
    pin: '',
    banner,
    lastTicket,
    count,
    scan: FRESH_SCAN,
    ...NO_PARTICIPANT,
    dup: null,
    refuse: null,
    ticket: null,
    countdown: TICKET_COUNTDOWN,
    manCount: 0,
    manLocked: false,
  };
}

const openConfirm = (state, fields) => ({
  ...state,
  ...NO_PARTICIPANT,
  screen: 'confirm',
  participant: {
    fields,
    edits: EMPTY_EDITS,
    dobDraft: null,
  },
});

const freshScan = (state, side = 'front') => ({
  ...state,
  screen: 'scan',
  scan: {
    ...FRESH_SCAN,
    side,
    attempt: state.scan.attempt + 1,
  },
  // A back scan keeps the front fields; anything else starts clean.
  ...(side === 'back' ? { participant: null } : NO_PARTICIPANT),
  dup: null,
  refuse: null,
});

const withEdits = (state, patch) =>
  state.participant
    ? {
        ...state,
        participant: {
          ...state.participant,
          edits: { ...state.participant.edits, ...patch },
        },
      }
    : state;

function pinKey(state, key) {
  const pin = state.pin;
  if (key === 'back') {
    return { ...state, pin: pin.slice(0, -1) };
  }
  if (key === 'ok') {
    if (pin.length < PIN_MIN) {
      return state;
    }
    // TODO(PD-063): real PIN check (agent and supervisor PINs, attempt
    // limits). Any 4-6 digits unlock, as in the approved prototype.
    const supervisor = state.pinMode === 'supervisor';
    return {
      ...state,
      screen: 'start',
      pin: '',
      pinMode: 'agent',
      // Only the supervisor PIN re-arms manual lookups (ADR-0001 A2).
      manCount: supervisor ? 0 : state.manCount,
      manLocked: supervisor ? false : state.manLocked,
    };
  }
  if (/^[0-9]$/.test(key) && pin.length < PIN_MAX) {
    return { ...state, pin: pin + key };
  }
  return state;
}

function manKey(state, key) {
  const m = state.man;
  if (key === 'back') {
    return { ...state, man: m.slice(0, -1), manError: false };
  }
  if (key === 'clear') {
    return { ...state, man: '', manError: false };
  }
  if (/^[0-9]$/.test(key) && m.length < 13) {
    return { ...state, man: m + key, manError: false };
  }
  return state;
}

const hasValue = f => !!f && f.value !== null && f.value !== undefined;

/**
 * Back over front, field by field (F8a). Interim JS rule until fusion moves
 * to native (PD-034, FieldReconciler): a side without a value never erases
 * the other; when both sides have a value and they differ, the field becomes
 * 'uncertain' (the agent must check it); when they agree, the back pass's
 * field is kept as sent (native decides 'confirmed', D-27). Never upgrades.
 */
export function mergeSides(front, back) {
  const out = { ...front };
  for (const key of Object.keys(back || {})) {
    const f = front ? front[key] : undefined;
    const b = back[key];
    if (!hasValue(b)) {
      out[key] = hasValue(f) ? f : b;
    } else if (hasValue(f) && f.value !== b.value) {
      out[key] = { value: b.value, status: 'uncertain' };
    } else {
      out[key] = b;
    }
  }
  return out;
}

function scanResult(state, outcome) {
  if (state.screen !== 'scan' || !outcome) {
    return state;
  }
  if (outcome.kind === 'duplicate') {
    return {
      ...state,
      ...NO_PARTICIPANT,
      screen: 'dup',
      dup: {
        ticket: outcome.ticket,
        device: outcome.device,
        justNow: !!outcome.justNow,
      },
    };
  }
  if (outcome.kind === 'fields' && outcome.fields) {
    if (outcome.needsBack && state.scan.side === 'front') {
      return {
        ...state,
        ...NO_PARTICIPANT,
        screen: 'flip',
        front: outcome.fields,
      };
    }
    const merged =
      state.scan.side === 'back' && state.front
        ? mergeSides(state.front, outcome.fields)
        : outcome.fields;
    return openConfirm(state, merged);
  }
  // 'none': nothing usable, keep searching.
  return {
    ...state,
    scan: { ...state.scan, phase: 'search', guide: 'whole' },
  };
}

export function agentFlowReducer(state, action) {
  switch (action.type) {
    case 'PIN_KEY':
      return state.screen === 'pin' ? pinKey(state, action.key) : state;
    case 'PIN_SUPERVISOR':
      return {
        ...state,
        ...NO_PARTICIPANT,
        screen: 'pin',
        pinMode: 'supervisor',
        pin: '',
      };
    case 'PIN_AGENT':
    case 'LOCK':
      return {
        ...state,
        ...NO_PARTICIPANT,
        screen: 'pin',
        pinMode: 'agent',
        pin: '',
      };
    case 'BACKGROUND':
      // Auto-lock and blank on background (ADR-0001 §4.5): drop identity
      // state and require the PIN again. The stopped screen stays.
      if (state.screen === 'stopped') {
        return { ...state, ...NO_PARTICIPANT };
      }
      return {
        ...state,
        ...NO_PARTICIPANT,
        screen: 'pin',
        pinMode: 'agent',
        pin: '',
      };
    case 'GO_START':
      return {
        ...state,
        ...NO_PARTICIPANT,
        screen: 'start',
        scan: { ...FRESH_SCAN, attempt: state.scan.attempt },
      };
    case 'DISMISS_BANNER':
      return { ...state, banner: null };
    case 'START_SCAN':
    case 'NEXT':
      return { ...freshScan(state, 'front'), banner: null };
    case 'SCAN_PHASE':
      if (state.screen !== 'scan') {
        return state;
      }
      return {
        ...state,
        scan: {
          ...state.scan,
          phase: action.phase || state.scan.phase,
          guide: action.guide || state.scan.guide,
        },
      };
    case 'TORCH':
      return { ...state, scan: { ...state.scan, torch: !state.scan.torch } };
    case 'SHUTTER':
      if (state.screen !== 'scan') {
        return state;
      }
      return {
        ...state,
        scan: {
          ...state.scan,
          phase: 'capture',
          guide: 'got',
          trigger: 'shutter',
          attempt: state.scan.attempt + 1,
        },
      };
    case 'SCAN_RESULT':
      return scanResult(state, action.outcome);
    case 'SCAN_BACK':
      return state.screen === 'flip'
        ? { ...freshScan(state, 'back'), front: state.front }
        : state;
    case 'SKIP_BACK':
      return state.screen === 'flip' && state.front
        ? openConfirm(state, state.front)
        : state;
    case 'PICK_RELATION':
      return withEdits(state, { relation: action.value });
    case 'PICK_GENDER':
      return withEdits(state, { gender: action.value });
    case 'TOGGLE_PRESENCE':
      return state.participant
        ? withEdits(state, { presence: !state.participant.edits.presence })
        : state;
    case 'DOB_OPEN':
      return state.participant
        ? {
            ...state,
            participant: { ...state.participant, dobDraft: action.draft },
          }
        : state;
    case 'DOB_DRAFT':
      return state.participant && state.participant.dobDraft
        ? {
            ...state,
            participant: { ...state.participant, dobDraft: action.draft },
          }
        : state;
    case 'DOB_CANCEL':
      return state.participant
        ? { ...state, participant: { ...state.participant, dobDraft: null } }
        : state;
    case 'DOB_USE':
      if (!state.participant) {
        return state;
      }
      return {
        ...state,
        participant: {
          ...state.participant,
          dobDraft: null,
          edits: { ...state.participant.edits, dob: action.iso },
        },
      };
    case 'REFUSE':
      return {
        ...state,
        ...NO_PARTICIPANT,
        screen: 'refuse',
        refuse: action.reason,
      };
    case 'SAVE_START':
      return state.screen === 'confirm' && state.participant
        ? { ...state, pendingSave: action.id }
        : state;
    case 'REGISTERED':
      // F3: a save that resolves after the agent left Confirm (lock,
      // background, rescan…) never moves the screen. The registration did
      // happen, so the count and the start-screen "saved" banner follow.
      if (state.screen !== 'confirm' || state.pendingSave !== action.id) {
        return {
          ...state,
          count: action.count,
          lastTicket: action.ticket,
          banner: 'saved',
        };
      }
      return {
        ...state,
        ...NO_PARTICIPANT,
        screen: 'ticket',
        ticket: action.ticket,
        lastTicket: action.ticket,
        count: action.count,
        countdown: TICKET_COUNTDOWN,
      };
    case 'TICK':
      return state.screen === 'ticket'
        ? { ...state, countdown: Math.max(0, state.countdown - 1) }
        : state;
    case 'MANUAL_OPEN':
      return {
        ...state,
        ...NO_PARTICIPANT,
        screen: 'manual',
      };
    case 'MAN_FAILED':
      // F2: a failed lookup never opens Confirm. Stay on manual entry, keep
      // the typed digits for a retry, show "Not checked".
      return state.screen === 'manual' && state.manLookup
        ? { ...state, manLookup: null, manError: true }
        : state;
    case 'MAN_KEY':
      return state.screen === 'manual' && !state.manLocked
        ? manKey(state, action.key)
        : state;
    case 'MAN_CHECK': {
      if (
        state.screen !== 'manual' ||
        state.manLocked ||
        state.manLookup ||
        !isIdInputComplete(state.man)
      ) {
        return state;
      }
      const manCount = state.manCount + 1;
      if (manCount >= MANUAL_LOOKUP_LIMIT) {
        return { ...state, ...NO_PARTICIPANT, manCount, manLocked: true };
      }
      return { ...state, manCount, manLookup: state.man, manError: false };
    }
    case 'MAN_RESULT': {
      if (state.screen !== 'manual' || !state.manLookup) {
        return state;
      }
      const outcome = action.outcome;
      // Fail closed: only an explicit 'new' or 'duplicate' verdict counts.
      if (
        !outcome ||
        (outcome.kind !== 'new' && outcome.kind !== 'duplicate')
      ) {
        return { ...state, manLookup: null, manError: true };
      }
      if (outcome.kind === 'duplicate') {
        return {
          ...state,
          ...NO_PARTICIPANT,
          screen: 'dup',
          dup: {
            ticket: outcome.ticket,
            device: outcome.device,
            justNow: !!outcome.justNow,
          },
        };
      }
      // TODO(PD-038/PD-019): the typed string goes to native hmacReference,
      // which returns the canonical ID shown here; JS only masks it.
      return openConfirm(state, manualFields(maskIdInput(state.manLookup)));
    }
    case 'STOP':
      return { ...state, ...NO_PARTICIPANT, screen: 'stopped' };
    default:
      return state;
  }
}
