/**
 * PD-037 / PD-063 / PD-038 / PD-019 — Agent flow state machine (pure
 * reducer, like the design's `go()`). Screens: pin, start, scan, flip, dup,
 * confirm, refuse, ticket, manual, stopped. Side effects (native calls
 * through the agent session, scan source, timers, logs) live in
 * AgentFlow.jsx; this file only computes the next state.
 *
 * Privacy (CLAUDE.md "No PII at rest", ADR-0001 §4.5): identity values exist
 * only in `participant`, `front`, `man` and `manLookup`, in memory. Every
 * exit from a participant (next, rescan, refusal, ticket, lock, background,
 * leaving the scanner) resets them to their initial values. Nothing here is
 * persisted or logged.
 *
 * PINs (ADR-0001 A4 §11.6): typed digits live in `pin`. OK moves them into
 * `pinCheck.pin` for exactly one native call; PIN_SENT, dispatched right
 * after the call is made, drops them. A new PIN typed twice is kept in
 * `newPin` only until its call: dropped at PIN_SENT when it is the PIN sent,
 * or with the result of the approval call (kept only when the approver's
 * PIN was refused, so nothing was sent and the approver can retry). Every
 * cancel, lock and background drops all of them.
 *
 * PIN purposes (`pinPurpose`):
 *  unlock             agent PIN -> Start (PD-063)
 *  newAgent(Confirm)  agent types a new agent PIN twice (reset, or the first
 *                     A01 agent PIN), then
 *  approveAgent       supervisor PIN -> setPin('agent') in that window
 *                     (PD-091 AC2, ADR-0001 §11.9 item 2)
 *  setupAgent(Confirm), setupSup(Confirm)
 *                     first agent and supervisor PINs on an agent device in
 *                     pins_pending, no window (D-37)
 *  lookupReset        supervisor PIN -> resetManualLookup (PD-091 AC1)
 *  release            supervisor PIN, acknowledgment only (duplicate
 *                     escalation, "PakDraw stopped")
 */
import { isIdInputComplete } from '@pakdraw/domain';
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

export const PIN_PURPOSES = Object.freeze([
  'unlock',
  'newAgent',
  'newAgentConfirm',
  'approveAgent',
  'setupAgent',
  'setupAgentConfirm',
  'setupSup',
  'setupSupConfirm',
  'lookupReset',
  'release',
]);

/** Purposes typed by the supervisor (dark PIN pad). */
export const SUPERVISOR_PURPOSES = Object.freeze([
  'approveAgent',
  'setupSup',
  'setupSupConfirm',
  'lookupReset',
  'release',
]);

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
  ref: null,
  pendingScan: null,
  man: '',
  manLookup: null,
  manError: null,
  saveError: null,
  // Any exit from the participant also orphans a pending save (F3).
  pendingSave: null,
});

const NO_PIN = Object.freeze({
  pin: '',
  pinCheck: null,
  newPin: null,
  pinError: null,
  pinWait: null,
  pinNotice: null,
  pinReturn: null,
});

const EMPTY_EDITS = Object.freeze({
  relation: null,
  gender: null,
  dob: null,
  presence: false,
});

/** Where the PIN lock starts for this device's PIN state. */
export function entryPurpose(mode, pinsSet) {
  const set = pinsSet || {};
  if (mode === 'agent') {
    if (!set.agent) {
      return 'setupAgent';
    }
    return set.supervisor ? 'unlock' : 'setupSup';
  }
  // A01 (admin device): the first agent PIN needs a supervisor window.
  return set.agent ? 'unlock' : 'newAgent';
}

export function createInitialState({
  screen = 'pin',
  banner = null,
  count = 0,
  lastTicket = null,
  mode = 'agent',
  pinsSet = { agent: true, supervisor: true },
} = {}) {
  const set = { agent: !!pinsSet.agent, supervisor: !!pinsSet.supervisor };
  const purpose = entryPurpose(mode, set);
  return {
    screen: SCREENS.includes(screen) && purpose === 'unlock' ? screen : 'pin',
    deviceMode: mode,
    pinsSet: set,
    pinPurpose: purpose,
    pinSeq: 0,
    summarySeq: 0,
    ...NO_PIN,
    banner,
    lastTicket,
    count,
    scan: FRESH_SCAN,
    ...NO_PARTICIPANT,
    dup: null,
    refuse: null,
    ticket: null,
    countdown: TICKET_COUNTDOWN,
    manLocked: false,
    manRemaining: null,
    manStateSeq: 0,
  };
}

/** Back to the PIN lock: drops identity and every PIN value (lock, background). */
const toLock = state => ({
  ...state,
  ...NO_PARTICIPANT,
  ...NO_PIN,
  screen: 'pin',
  pinPurpose: entryPurpose(state.deviceMode, state.pinsSet),
});

const toPin = (state, purpose, extra) => ({
  ...state,
  ...NO_PIN,
  screen: 'pin',
  pinPurpose: purpose,
  ...(extra || {}),
});

const openConfirm = (state, fields, ref) => ({
  ...state,
  ...NO_PARTICIPANT,
  screen: 'confirm',
  ref: ref || null,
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
  // A back scan keeps the front fields and their ref; anything else starts
  // clean.
  ...(side === 'back'
    ? { participant: null, pendingScan: null, saveError: null }
    : NO_PARTICIPANT),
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

const dupState = (state, d) => ({
  ...state,
  ...NO_PARTICIPANT,
  screen: 'dup',
  dup: {
    ticket: d.ticket,
    device: d.device,
    justNow: !!d.justNow,
  },
});

/** Error kind shown for a closed code (fixed texts only, never the code). */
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
    default:
      return 'failed';
  }
}

function pinOk(state) {
  const p = state.pinPurpose;
  const pin = state.pin;
  if (pin.length < PIN_MIN) {
    return state;
  }
  const id = state.pinSeq + 1;
  const base = { ...state, pin: '', pinSeq: id, pinError: null };
  // First entry of a new PIN: keep it for the confirmation step.
  if (p === 'newAgent' || p === 'setupAgent' || p === 'setupSup') {
    return {
      ...base,
      newPin: pin,
      pinNotice: null,
      pinPurpose: `${p}Confirm`,
    };
  }
  if (
    p === 'newAgentConfirm' ||
    p === 'setupAgentConfirm' ||
    p === 'setupSupConfirm'
  ) {
    const first = p.replace('Confirm', '');
    if (pin !== state.newPin) {
      return {
        ...base,
        newPin: null,
        pinPurpose: first,
        pinError: { kind: 'mismatch' },
      };
    }
    if (p === 'newAgentConfirm') {
      // The supervisor approves next; the new PIN waits in `newPin`.
      return { ...base, pinPurpose: 'approveAgent' };
    }
  }
  return {
    ...base,
    pinWait: null,
    pinCheck: { id, purpose: p, pin, newPin: state.newPin },
  };
}

function pinKey(state, key) {
  if (state.pinCheck) {
    return state;
  }
  const pin = state.pin;
  if (key === 'back') {
    return { ...state, pin: pin.slice(0, -1) };
  }
  if (key === 'ok') {
    return pinOk(state);
  }
  if (/^[0-9]$/.test(key) && pin.length < PIN_MAX) {
    return { ...state, pin: pin + key };
  }
  return state;
}

/** Cancel on the PIN pad: back to where the PIN was asked. */
function pinCancel(state) {
  switch (state.pinPurpose) {
    case 'newAgent':
    case 'newAgentConfirm':
    case 'approveAgent':
      return state.pinsSet.agent ? toPin(state, 'unlock') : state;
    case 'lookupReset':
      return {
        ...state,
        ...NO_PIN,
        screen: 'manual',
        manStateSeq: state.manStateSeq + 1,
      };
    case 'release':
      return state.pinReturn === 'stopped'
        ? { ...state, ...NO_PIN, screen: 'stopped' }
        : { ...state, ...NO_PIN, ...NO_PARTICIPANT, screen: 'start' };
    default:
      return state;
  }
}

/** A refused verifyPin: same purpose, error or wait shown. */
function refusedVerify(state, outcome) {
  if (outcome.status === 'wait') {
    return {
      ...state,
      pinWait: { sec: outcome.retryAfterSec },
      pinError: null,
    };
  }
  return {
    ...state,
    pinWait: null,
    pinError: {
      kind: outcome.status === 'agentLocked' ? 'agentLocked' : 'wrong',
    },
  };
}

function pinResult(state, action) {
  if (
    state.screen !== 'pin' ||
    !state.pinCheck ||
    state.pinCheck.id !== action.id
  ) {
    return state;
  }
  const outcome = action.outcome || { status: 'error', code: 'E_UNKNOWN' };
  const purpose = state.pinCheck.purpose;
  const done = { ...state, pinCheck: null, pin: '' };
  const verifyRefused =
    outcome.status === 'wrong' ||
    outcome.status === 'wait' ||
    outcome.status === 'agentLocked';

  switch (purpose) {
    case 'unlock':
    case 'release':
      if (outcome.status === 'ok') {
        return {
          ...done,
          ...NO_PIN,
          screen: 'start',
          pinPurpose: 'unlock',
          summarySeq: state.summarySeq + 1,
        };
      }
      if (verifyRefused) {
        return refusedVerify(done, outcome);
      }
      if (purpose === 'unlock' && outcome.code === 'E_PINS_PENDING') {
        // AgentFlow re-reads which PINs exist (getActiveEvent().pinsSet).
        const read = action.pinsSet || {};
        const pinsSet = {
          agent: !!read.agent,
          supervisor: state.deviceMode === 'agent' ? !!read.supervisor : true,
        };
        return toPin(
          { ...done, pinsSet },
          entryPurpose(state.deviceMode, pinsSet),
        );
      }
      return { ...done, pinError: { kind: pinErrorKind(outcome.code) } };

    case 'lookupReset':
      if (outcome.status === 'ok') {
        return {
          ...done,
          ...NO_PIN,
          screen: 'manual',
          manLocked: false,
          manRemaining: null,
          manStateSeq: state.manStateSeq + 1,
        };
      }
      if (verifyRefused) {
        return refusedVerify(done, outcome);
      }
      return { ...done, pinError: { kind: pinErrorKind(outcome.code) } };

    case 'approveAgent':
      if (outcome.status === 'ok') {
        return toPin(
          { ...done, pinsSet: { ...state.pinsSet, agent: true } },
          'unlock',
          { pinNotice: 'saved' },
        );
      }
      if (outcome.status === 'wait') {
        // A wait (L3): the new PIN is not kept through it; type it again.
        return toPin(done, 'newAgent', {
          pinWait: { sec: outcome.retryAfterSec },
        });
      }
      if (verifyRefused) {
        // A wrong PIN sent nothing to setPin: the new PIN stays for a retry.
        return refusedVerify(done, outcome);
      }
      return toPin(done, 'newAgent', {
        pinError: { kind: pinErrorKind(outcome.code) },
      });

    case 'setupAgentConfirm':
    case 'setupSupConfirm': {
      const role = purpose === 'setupAgentConfirm' ? 'agent' : 'supervisor';
      if (outcome.status === 'ok') {
        const pinsSet = { ...state.pinsSet, [role]: true };
        const next = entryPurpose(state.deviceMode, pinsSet);
        return toPin({ ...done, pinsSet }, next, {
          pinNotice: next === 'unlock' ? 'saved' : null,
        });
      }
      return toPin(done, role === 'agent' ? 'setupAgent' : 'setupSup', {
        pinError: { kind: pinErrorKind(outcome.code) },
      });
    }
    default:
      return done;
  }
}

function manKey(state, key) {
  const m = state.man;
  if (key === 'back') {
    return { ...state, man: m.slice(0, -1), manError: null };
  }
  if (key === 'clear') {
    return { ...state, man: '', manError: null };
  }
  if (/^[0-9]$/.test(key) && m.length < 13) {
    return { ...state, man: m + key, manError: null };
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

/** Fields of a scan whose ref (if any) was already checked: flip or Confirm. */
function applyFields(state, outcome, ref) {
  if (outcome.needsBack && state.scan.side === 'front') {
    return {
      ...state,
      ...NO_PARTICIPANT,
      screen: 'flip',
      front: outcome.fields,
      ref,
    };
  }
  const merged =
    state.scan.side === 'back' && state.front
      ? mergeSides(state.front, outcome.fields)
      : outcome.fields;
  return openConfirm(state, merged, ref);
}

function scanResult(state, outcome) {
  if (state.screen !== 'scan' || !outcome || state.pendingScan) {
    return state;
  }
  if (outcome.kind === 'duplicate') {
    return dupState(state, outcome);
  }
  if (outcome.kind === 'fields' && outcome.fields) {
    // T-dup: a new ref is looked up before any form (PD-019).
    if (typeof outcome.ref === 'string' && outcome.ref !== state.ref) {
      return {
        ...state,
        pendingScan: { ref: outcome.ref, outcome },
        scan: { ...state.scan, phase: 'capture', guide: 'got' },
      };
    }
    return applyFields(state, outcome, state.ref);
  }
  // 'none': nothing usable, keep searching.
  return {
    ...state,
    scan: { ...state.scan, phase: 'search', guide: 'whole' },
  };
}

function refResult(state, action) {
  const p = state.pendingScan;
  if (state.screen !== 'scan' || !p || p.ref !== action.ref) {
    return state;
  }
  const verdict = action.verdict || {};
  if (verdict.kind === 'duplicate') {
    return dupState(state, verdict);
  }
  if (verdict.kind === 'new') {
    return applyFields({ ...state, pendingScan: null }, p.outcome, p.ref);
  }
  // Fail closed: an unchecked card never reaches the form. Scan again.
  return {
    ...state,
    pendingScan: null,
    scan: {
      ...state.scan,
      phase: 'search',
      guide: 'whole',
      attempt: state.scan.attempt + 1,
    },
  };
}

function saveFailedKind(code) {
  if (code === 'E_REF_NOT_ISSUED') {
    return 'rescan';
  }
  if (code === 'E_DEVICE_NOT_SECURE') {
    return 'notSecure';
  }
  return 'failed';
}

export function agentFlowReducer(state, action) {
  switch (action.type) {
    case 'PIN_KEY':
      return state.screen === 'pin' ? pinKey(state, action.key) : state;
    case 'PIN_SENT':
      // The PIN is with native now: drop it (A4 §11.6).
      if (!state.pinCheck || state.pinCheck.id !== action.id) {
        return state;
      }
      return {
        ...state,
        pin: '',
        pinCheck: { id: state.pinCheck.id, purpose: state.pinCheck.purpose },
        // A confirmed new PIN was the one sent; an approval keeps it until
        // its result (see the header).
        newPin: state.pinCheck.purpose === 'approveAgent' ? state.newPin : null,
      };
    case 'PIN_RESULT':
      return pinResult(state, action);
    case 'PIN_CANCEL':
      return state.screen === 'pin' && !state.pinCheck
        ? pinCancel(state)
        : state;
    case 'PIN_NEW_AGENT':
      // "Supervisor" on the agent PIN pad: reset the agent PIN.
      return state.screen === 'pin' &&
        state.pinPurpose === 'unlock' &&
        !state.pinCheck
        ? toPin(state, 'newAgent')
        : state;
    case 'SUP_LOOKUP':
      return state.screen === 'manual' && state.manLocked
        ? toPin({ ...state, ...NO_PARTICIPANT }, 'lookupReset')
        : state;
    case 'SUP_RELEASE':
      return state.screen === 'dup' || state.screen === 'stopped'
        ? toPin({ ...state, ...NO_PARTICIPANT }, 'release', {
            pinReturn: state.screen === 'stopped' ? 'stopped' : 'start',
          })
        : state;
    case 'LOCK':
    case 'IDLE':
    case 'BACKGROUND':
      // Auto-lock and blank on background (ADR-0001 §4.5): drop identity
      // and PIN state and require the PIN again. The stopped screen stays.
      // IDLE is the inactivity auto-lock (PD-063), same as LOCK.
      if (action.type === 'BACKGROUND' && state.screen === 'stopped') {
        return { ...state, ...NO_PARTICIPANT, ...NO_PIN };
      }
      return toLock(state);
    case 'SUMMARY':
      return action.summary
        ? {
            ...state,
            count: action.summary.count,
            lastTicket: action.summary.lastTicket,
          }
        : state;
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
      if (state.screen !== 'scan' || state.pendingScan) {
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
      if (state.screen !== 'scan' || state.pendingScan) {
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
    case 'REF_RESULT':
      return refResult(state, action);
    case 'SCAN_BACK':
      return state.screen === 'flip'
        ? { ...freshScan(state, 'back'), front: state.front, ref: state.ref }
        : state;
    case 'SKIP_BACK':
      return state.screen === 'flip' && state.front
        ? openConfirm(state, state.front, state.ref)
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
        ? { ...state, pendingSave: action.id, saveError: null }
        : state;
    case 'REGISTERED':
      // F3: a save that resolves after the agent left Confirm (lock,
      // background, rescan…) never moves the screen. The registration did
      // happen, so the count and the start-screen "saved" banner follow.
      if (state.screen !== 'confirm' || state.pendingSave !== action.id) {
        return {
          ...state,
          count: state.count + 1,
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
        count: state.count + 1,
        countdown: TICKET_COUNTDOWN,
      };
    case 'SAVE_DUP':
      return state.screen === 'confirm' && state.pendingSave === action.id
        ? dupState(state, action.dup)
        : state;
    case 'SAVE_FAILED':
      if (state.screen !== 'confirm' || state.pendingSave !== action.id) {
        return state;
      }
      return {
        ...state,
        pendingSave: null,
        saveError: saveFailedKind(action.code),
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
        manStateSeq: state.manStateSeq + 1,
      };
    case 'MAN_STATE':
      return action.lookup
        ? {
            ...state,
            manLocked: action.lookup.locked,
            manRemaining: action.lookup.remaining,
          }
        : state;
    case 'MAN_FAILED':
      // F2: a failed lookup never opens Confirm. Stay on manual entry, keep
      // the typed digits for a retry, show "Not checked".
      return state.screen === 'manual' && state.manLookup
        ? { ...state, manLookup: null, manError: 'failed' }
        : state;
    case 'MAN_KEY':
      return state.screen === 'manual' && !state.manLocked && !state.manLookup
        ? manKey(state, action.key)
        : state;
    case 'MAN_CHECK':
      // UX check only: the limit is enforced natively (A4 §11.3, L12).
      if (
        state.screen !== 'manual' ||
        state.manLocked ||
        state.manLookup ||
        !isIdInputComplete(state.man)
      ) {
        return state;
      }
      return { ...state, manLookup: state.man, manError: null };
    case 'MAN_RESULT': {
      if (state.screen !== 'manual' || !state.manLookup) {
        return state;
      }
      const outcome = action.outcome || {};
      const refreshed = { ...state, manStateSeq: state.manStateSeq + 1 };
      switch (outcome.kind) {
        case 'duplicate':
          return dupState(refreshed, outcome);
        case 'new':
          return typeof outcome.canonicalId === 'string'
            ? openConfirm(
                refreshed,
                manualFields(outcome.canonicalId),
                outcome.ref,
              )
            : { ...refreshed, manLookup: null, manError: 'failed' };
        case 'locked':
          return {
            ...refreshed,
            ...NO_PARTICIPANT,
            manLocked: true,
            manRemaining: 0,
          };
        case 'invalid':
          return { ...refreshed, manLookup: null, manError: 'invalid' };
        default:
          // Fail closed: only an explicit verdict counts.
          return { ...refreshed, manLookup: null, manError: 'failed' };
      }
    }
    case 'STOP':
      return { ...state, ...NO_PARTICIPANT, screen: 'stopped' };
    default:
      return state;
  }
}
