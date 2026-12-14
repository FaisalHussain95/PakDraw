import React, {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { LangProvider } from '../i18n/LangContext';
import { STRINGS } from '../i18n/strings';
import { toErrorCode } from '../log';
import ConfirmScreen from '../screens/agent/ConfirmScreen';
import DuplicateScreen from '../screens/agent/DuplicateScreen';
import FlipScreen from '../screens/agent/FlipScreen';
import ManualEntryScreen from '../screens/agent/ManualEntryScreen';
import PinScreen from '../screens/agent/PinScreen';
import RefusalScreen from '../screens/agent/RefusalScreen';
import ScannerScreen from '../screens/agent/ScannerScreen';
import StartScreen from '../screens/agent/StartScreen';
import StoppedScreen from '../screens/agent/StoppedScreen';
import TicketScreen from '../screens/agent/TicketScreen';
import {
  agentFlowReducer,
  createInitialState,
  entryPurpose,
  SUPERVISOR_PURPOSES,
  TICKET_COUNTDOWN,
} from './agentFlowReducer';
import { systemClock } from './clock';
import {
  adjustDobDraft,
  buildConfirmModel,
  DEFAULT_RULES,
  dobDraftFrom,
  draftToIso,
} from './confirmModel';
import { FLOW_REASON_CODES, flowLog } from './flowLog';
import { IDLE_LOCK_MS, useIdleLock } from './idleLock';
import { defaultScanSource } from './scanSources';

/**
 * PD-037 / PD-063 / PD-019 / PD-038 — Agent registration flow (screens 1–10
 * of the approved design) over the native store and PIN modules.
 * PLAN §1 targets on this path: T-reg (taps only, queue mode), T-dup
 * (findByRef on the scanned ref before any form), T-detect (overlay).
 * The PIN calls add no step to the registration loop (unlock happens once).
 *
 * Required:
 *  - session: services/agentSession.createAgentSession(...) for the active
 *    event (PakStore + PakAuth + PakScanner.hmacReference). Counts, tickets,
 *    the duplicate verdict and the manual-lookup limit all come from it;
 *    JS keeps no registry.
 * Injected for tests and the DEV demo:
 *  - scanSource({ side, trigger, onPhase, signal, eventId }) -> Promise<
 *    { kind: 'fields', fields, needsBack, ref? } | { kind: 'duplicate', … }
 *    | { kind: 'none' }>. Default: DEV demo scenarios (with fake refs from
 *    the DEV fakes); field build: always 'none' until PakScanner lands.
 *  - clock: { today() } for age and expiry.
 *  - rules: { majorityAge, … }; default: the event's minAge (D-29).
 *  - logger: PD-020 logger; reason codes, error codes and tickets only.
 *  - extraAction / exitAction: DEV admin shell only (Start screen link; the
 *    A01 PIN pad's "Admin home"); ignored in the field build.
 *
 * Identity values live only in this component's reducer state for the
 * current participant (ADR-0001 §4.5) and are reset on next, rescan,
 * refusal, ticket, lock and when the app goes to the background. PINs are
 * dropped from state as soon as their native call is made (A4 §11.6).
 */

const ERROR_TEXT = Object.freeze({
  wrong: 'pinWrong',
  agentLocked: 'pinAgentLocked',
  mismatch: 'pinMismatch',
  reused: 'pinReused',
  paused: 'pinPaused',
  expired: 'pinExpired',
  notSecure: 'errNotSecure',
  failed: 'errFailed',
});

const birthYearOf = iso => {
  const y = typeof iso === 'string' ? Number(iso.slice(0, 4)) : NaN;
  return Number.isInteger(y) ? y : null;
};

export default function AgentFlow({
  session,
  lang = 'en',
  scanSource: scanSourceProp,
  clock = systemClock,
  rules: rulesProp,
  logger = flowLog,
  simulatedCard: simulatedCardProp,
  initialScreen = 'pin',
  initialBanner = null,
  supervisorContact = null,
  fatalNotice = false,
  onDismissFatalNotice,
  extraAction = null,
  exitAction = null,
  idleLockMs = IDLE_LOCK_MS,
}) {
  const info = session.event;
  // F9: the test/demo props (scanSource, simulatedCard, initialScreen) are
  // ignored in the field build. `__DEV__` stays literal so Metro drops the
  // DEV-only modules from the field bundle (F6).
  const [scanSource] = useState(() =>
    __DEV__ && scanSourceProp
      ? scanSourceProp
      : defaultScanSource(session.devIssueScanRef),
  );
  const [simulatedCard] = useState(() =>
    __DEV__ ? simulatedCardProp !== false : false,
  );
  const event = useMemo(
    () => ({ name: info.name || null, deviceCode: info.deviceCode || null }),
    [info],
  );
  const rules = useMemo(
    () =>
      rulesProp ||
      (Number.isInteger(info.minAge)
        ? { ...DEFAULT_RULES, majorityAge: info.minAge }
        : DEFAULT_RULES),
    [rulesProp, info],
  );
  const t = STRINGS[lang] || STRINGS.en;
  const [state, dispatch] = useReducer(agentFlowReducer, undefined, () =>
    createInitialState({
      screen: __DEV__ ? initialScreen : 'pin',
      banner: initialBanner,
      mode: info.mode,
      pinsSet: info.pinsSet,
    }),
  );
  const saving = useRef(false);
  const saveSeq = useRef(0);

  const logError = useCallback(
    e => logger.error('app_error', { errorCode: toErrorCode(e) }),
    [logger],
  );
  const logCode = useCallback(
    code => logger.error('app_error', { errorCode: toErrorCode({ code }) }),
    [logger],
  );

  // Auto-lock and blank on background (ADR-0001 §4.5); native also closes
  // its windows on host pause, lockSession makes it explicit.
  useEffect(() => {
    const sub = AppState.addEventListener('change', next => {
      if (next === 'background') {
        dispatch({ type: 'BACKGROUND' });
        session.lockSession();
      }
    });
    return () => sub && sub.remove && sub.remove();
  }, [session]);

  // Inactivity auto-lock in the foreground (PD-063, review M2): every
  // screen but the idle PIN lock and the stopped screen, Confirm included
  // (identity values shown). Any key or touch restarts the count.
  const idleActive =
    state.screen !== 'stopped' &&
    !(
      state.screen === 'pin' &&
      state.pinPurpose === entryPurpose(state.deviceMode, state.pinsSet) &&
      state.pin === '' &&
      !state.newPin &&
      !state.pinCheck
    );
  const touch = useIdleLock(
    idleActive,
    () => {
      dispatch({ type: 'IDLE' });
      session.lockSession();
    },
    idleLockMs,
  );
  /** A user action: restarts the inactivity count, then dispatches. */
  const userDispatch = useCallback(
    action => {
      touch();
      dispatch(action);
    },
    [touch],
  );
  // A new screen restarts the count too (a card found late opens Confirm
  // with the full delay).
  useEffect(() => {
    touch();
  }, [state.screen, touch]);
  const onTouchCapture = useCallback(() => {
    touch();
    return false;
  }, [touch]);

  // PIN calls (PD-063, PD-091). The PIN leaves state right after the call.
  const { pinCheck } = state;
  useEffect(() => {
    if (!pinCheck || typeof pinCheck.pin !== 'string') {
      return;
    }
    const { id, purpose, pin, newPin } = pinCheck;
    let pending;
    switch (purpose) {
      case 'unlock':
        pending = session.unlock('agent', pin);
        break;
      case 'release':
        pending = session.unlock('supervisor', pin);
        break;
      case 'lookupReset':
        pending = session.resetLookup(pin);
        break;
      case 'approveAgent':
        pending = session.approveAgentPin(pin, newPin);
        break;
      case 'setupAgentConfirm':
        pending = session.setFirstPin('agent', pin);
        break;
      case 'setupSupConfirm':
        pending = session.setFirstPin('supervisor', pin);
        break;
      default:
        pending = Promise.resolve({ status: 'error', code: 'E_INTERNAL' });
    }
    dispatch({ type: 'PIN_SENT', id });
    pending
      .then(outcome => {
        if (outcome.status === 'error') {
          logCode(outcome.code);
        }
        if (
          purpose === 'unlock' &&
          outcome.status === 'error' &&
          outcome.code === 'E_PINS_PENDING'
        ) {
          return session
            .readPinsSet()
            .then(pinsSet =>
              dispatch({ type: 'PIN_RESULT', id, outcome, pinsSet }),
            );
        }
        dispatch({ type: 'PIN_RESULT', id, outcome });
        return undefined;
      })
      .catch(logError);
  }, [pinCheck, session, logCode, logError]);

  // This device's count and last ticket, after each unlock (PD-019).
  const { summarySeq } = state;
  useEffect(() => {
    let live = true;
    session.summary().then(summary => {
      if (live && summary) {
        dispatch({ type: 'SUMMARY', summary });
      }
    });
    return () => {
      live = false;
    };
  }, [summarySeq, session]);

  // Scanner: one scan-source call per attempt and side.
  const { screen } = state;
  const { side, attempt, trigger } = state.scan;
  useEffect(() => {
    if (screen !== 'scan') {
      return undefined;
    }
    let live = true;
    const controller = new AbortController();
    const onPhase = (phase, guide) => {
      if (live) {
        dispatch({ type: 'SCAN_PHASE', phase, guide });
      }
    };
    Promise.resolve()
      .then(() =>
        scanSource({
          side,
          trigger,
          onPhase,
          signal: controller.signal,
          eventId: info.eventId,
        }),
      )
      .then(
        outcome => live && dispatch({ type: 'SCAN_RESULT', outcome }),
        () =>
          live && dispatch({ type: 'SCAN_RESULT', outcome: { kind: 'none' } }),
      );
    return () => {
      live = false;
      controller.abort();
    };
  }, [screen, side, attempt, trigger, scanSource, info]);

  // T-dup: the scanned ref is looked up before any form (PD-019).
  const { pendingScan } = state;
  const pendingRef = pendingScan ? pendingScan.ref : null;
  useEffect(() => {
    if (!pendingRef) {
      return undefined;
    }
    let live = true;
    session.checkRef(pendingRef).then(verdict => {
      if (verdict.kind === 'error') {
        // Fail closed (F2): never "new" on a failed lookup.
        logger.error('lookup_completed', {
          reasonCode: 'lookup_failed',
          errorCode: verdict.code,
        });
      }
      if (live) {
        dispatch({ type: 'REF_RESULT', ref: pendingRef, verdict });
      }
    });
    return () => {
      live = false;
    };
  }, [pendingRef, session, logger]);

  // Queue mode: countdown, then the scanner reopens by itself.
  useEffect(() => {
    if (screen !== 'ticket') {
      return undefined;
    }
    const tick = setTimeout(() => dispatch({ type: 'TICK' }), 1000);
    const next = setTimeout(
      () => dispatch({ type: 'NEXT' }),
      TICKET_COUNTDOWN * 1000,
    );
    return () => {
      clearTimeout(tick);
      clearTimeout(next);
    };
  }, [screen, state.ticket]);

  // Manual-lookup limit for display (persisted natively, PD-038).
  const { manStateSeq } = state;
  const onManual = screen === 'manual';
  useEffect(() => {
    if (!onManual) {
      return undefined;
    }
    let live = true;
    session.lookupState().then(lookup => {
      if (live && lookup) {
        dispatch({ type: 'MAN_STATE', lookup });
      }
    });
    return () => {
      live = false;
    };
  }, [onManual, manStateSeq, session]);

  // Manual lookup: hmacReference (counts natively), then findByRef.
  const { manLookup } = state;
  useEffect(() => {
    if (!manLookup) {
      return undefined;
    }
    let live = true;
    session.manualLookup(manLookup).then(
      outcome => {
        if (outcome.kind === 'error') {
          // F2: never treat a failed lookup as "new". Codes only.
          logger.error('lookup_completed', {
            reasonCode: 'lookup_failed',
            errorCode: outcome.code,
          });
        } else {
          logger.info('manual_entry_used');
        }
        if (live) {
          dispatch({ type: 'MAN_RESULT', outcome });
        }
      },
      () => {
        logger.error('lookup_completed', { reasonCode: 'lookup_failed' });
        if (live) {
          dispatch({ type: 'MAN_FAILED' });
        }
      },
    );
    return () => {
      live = false;
    };
  }, [manLookup, session, logger]);

  // A duplicate verdict: logged once (ticket + device code only) and
  // recorded as a refusal (reason code only).
  const { dup } = state;
  useEffect(() => {
    if (screen === 'dup' && dup) {
      logger.info('duplicate_found', {
        ticketNumber: dup.ticket,
        deviceCode: dup.device,
      });
      session.refuse('duplicate').then(r => {
        if (r.status === 'error') {
          logCode(r.code);
        }
      });
    }
  }, [screen, dup, logger, session, logCode]);

  // F10: the clock is read whenever Confirm is evaluated (every edit, and
  // again when Confirm is pressed), never cached for the whole mount.
  const participant = state.participant;
  const model = useMemo(
    () =>
      participant
        ? buildConfirmModel(
            participant.fields,
            participant.edits,
            rules,
            clock.today(),
          )
        : null,
    [participant, rules, clock],
  );

  const act = useMemo(() => {
    const d = type => () => userDispatch({ type });
    return {
      pinKey: key => userDispatch({ type: 'PIN_KEY', key }),
      pinCancel: d('PIN_CANCEL'),
      newAgentPin: d('PIN_NEW_AGENT'),
      supLookup: d('SUP_LOOKUP'),
      supRelease: d('SUP_RELEASE'),
      lock: () => {
        userDispatch({ type: 'LOCK' });
        session.lockSession();
      },
      start: d('GO_START'),
      scan: d('START_SCAN'),
      next: d('NEXT'),
      manual: d('MANUAL_OPEN'),
      torch: d('TORCH'),
      shutter: d('SHUTTER'),
      scanBack: d('SCAN_BACK'),
      skipBack: d('SKIP_BACK'),
      dismissBanner: d('DISMISS_BANNER'),
      pickRelation: value => userDispatch({ type: 'PICK_RELATION', value }),
      pickGender: value => userDispatch({ type: 'PICK_GENDER', value }),
      togglePresence: d('TOGGLE_PRESENCE'),
      dobCancel: d('DOB_CANCEL'),
      manKey: key => userDispatch({ type: 'MAN_KEY', key }),
      manCheck: d('MAN_CHECK'),
      noop: () => {},
    };
  }, [session, userDispatch]);

  const refuse = useCallback(
    reason => {
      const reasonCode = FLOW_REASON_CODES[reason];
      userDispatch({ type: 'REFUSE', reason });
      logger.warn('eligibility_refused', { reasonCode });
      session.refuse(reasonCode).then(r => {
        if (r.status === 'error') {
          logCode(r.code);
        }
      });
    },
    [logger, session, logCode, userDispatch],
  );

  const ref = state.ref;
  const onConfirm = useCallback(() => {
    if (!participant || saving.current) {
      return;
    }
    const fresh = buildConfirmModel(
      participant.fields,
      participant.edits,
      rules,
      clock.today(),
    );
    if (fresh.blocked) {
      return;
    }
    if (fresh.verdict === 'under18' || fresh.verdict === 'expired') {
      refuse(fresh.verdict);
      return;
    }
    touch();
    saving.current = true;
    saveSeq.current += 1;
    const id = saveSeq.current;
    dispatch({ type: 'SAVE_START', id });
    session.commit(ref, birthYearOf(fresh.dob.iso)).then(result => {
      saving.current = false;
      if (result.kind === 'saved') {
        // F3: the reducer opens the ticket only if this save's Confirm is
        // still on screen; otherwise the start screen shows "saved".
        dispatch({ type: 'REGISTERED', id, ticket: result.ticket });
        logger.info('registration_saved', { ticketNumber: result.ticket });
      } else if (result.kind === 'duplicate') {
        dispatch({ type: 'SAVE_DUP', id, dup: result });
      } else {
        logCode(result.code);
        dispatch({ type: 'SAVE_FAILED', id, code: result.code });
      }
    });
  }, [participant, rules, clock, refuse, session, ref, logger, logCode, touch]);

  const onPhotoMismatch = useCallback(() => refuse('photo'), [refuse]);

  const dobIso = model ? model.dob.iso : null;
  const onEditDob = useCallback(
    () => userDispatch({ type: 'DOB_OPEN', draft: dobDraftFrom(dobIso) }),
    [dobIso, userDispatch],
  );
  const dobDraft = participant ? participant.dobDraft : null;
  const onDobAdjust = useCallback(
    (part, delta) =>
      dobDraft &&
      userDispatch({
        type: 'DOB_DRAFT',
        draft: adjustDobDraft(dobDraft, part, delta, clock.today().y),
      }),
    [dobDraft, clock, userDispatch],
  );
  const onDobUse = useCallback(
    () =>
      dobDraft && userDispatch({ type: 'DOB_USE', iso: draftToIso(dobDraft) }),
    [dobDraft, userDispatch],
  );

  const { pinWait } = state;
  const wait = useMemo(
    () => (pinWait ? { sec: pinWait.sec, template: t.pinWait } : null),
    [pinWait, t],
  );

  let content = null;
  switch (screen) {
    case 'pin': {
      const purpose = state.pinPurpose;
      const firstA01 = info.mode !== 'agent' && !state.pinsSet.agent;
      const titles = {
        unlock: [null, null],
        newAgent: [
          firstA01 ? t.pinFirstAgent : t.pinNewAgent,
          t.pinNewAgentHint,
        ],
        newAgentConfirm: [t.pinAgain, null],
        approveAgent: [t.supPin, t.pinApprove],
        setupAgent: [t.pinFirstAgent, t.pinFirstAgentHint],
        setupAgentConfirm: [t.pinAgain, null],
        setupSup: [t.pinFirstSup, t.pinFirstSupHint],
        setupSupConfirm: [t.pinAgain, null],
        lookupReset: [t.supPin, t.pinResetLookup],
        release: [
          t.supPin,
          state.pinReturn === 'stopped' ? t.pinRelease : t.pinReleaseDup,
        ],
      }[purpose] || [null, null];
      const cancellable =
        purpose === 'lookupReset' ||
        purpose === 'release' ||
        (state.pinsSet.agent &&
          (purpose === 'newAgent' ||
            purpose === 'newAgentConfirm' ||
            purpose === 'approveAgent'));
      content = (
        <PinScreen
          mode={SUPERVISOR_PURPOSES.includes(purpose) ? 'supervisor' : 'agent'}
          pinLength={state.pin.length}
          event={event}
          title={titles[0]}
          hint={titles[1]}
          errorText={state.pinError ? t[ERROR_TEXT[state.pinError.kind]] : null}
          wait={wait}
          notice={state.pinNotice === 'saved' ? t.pinSaved : null}
          onKey={act.pinKey}
          onSupervisor={purpose === 'unlock' ? act.newAgentPin : null}
          onCancel={cancellable ? act.pinCancel : null}
          extraAction={
            __DEV__ && exitAction && (purpose === 'unlock' || firstA01)
              ? exitAction
              : null
          }
        />
      );
      break;
    }
    case 'start':
      content = (
        <StartScreen
          event={event}
          count={state.count}
          banner={state.banner}
          lastTicket={state.lastTicket}
          fatalNotice={fatalNotice}
          onDismissFatalNotice={onDismissFatalNotice}
          onLock={act.lock}
          onScan={act.scan}
          onManual={act.manual}
          extraAction={__DEV__ ? extraAction : null}
        />
      );
      break;
    case 'scan':
      content = (
        <ScannerScreen
          scan={state.scan}
          simulatedCard={simulatedCard}
          onClose={act.start}
          onTorch={act.torch}
          onShutter={act.shutter}
          onManual={act.manual}
        />
      );
      break;
    case 'flip':
      content = (
        <FlipScreen onScanBack={act.scanBack} onSkipBack={act.skipBack} />
      );
      break;
    case 'dup':
      content = (
        <DuplicateScreen
          dup={state.dup}
          onNext={act.next}
          onSupervisor={act.supRelease}
        />
      );
      break;
    case 'confirm':
      content = model ? (
        <ConfirmScreen
          model={model}
          presence={!!participant.edits.presence}
          dobDraft={dobDraft}
          saveError={state.saveError}
          saving={state.pendingSave !== null}
          onRescan={act.scan}
          onPickRelation={act.pickRelation}
          onPickGender={act.pickGender}
          onEditDob={onEditDob}
          onDobAdjust={onDobAdjust}
          onDobUse={onDobUse}
          onDobCancel={act.dobCancel}
          onTogglePresence={act.togglePresence}
          onConfirm={onConfirm}
          onPhotoMismatch={onPhotoMismatch}
        />
      ) : null;
      break;
    case 'refuse':
      content = (
        <RefusalScreen
          reason={state.refuse}
          majorityAge={rules.majorityAge}
          onNext={act.next}
        />
      );
      break;
    case 'ticket':
      content = (
        <TicketScreen
          ticket={state.ticket}
          countdown={state.countdown}
          total={TICKET_COUNTDOWN}
          event={event}
          onNext={act.next}
          // TODO(printing story): no printer integration yet.
          onPrint={act.noop}
        />
      );
      break;
    case 'manual':
      content = (
        <ManualEntryScreen
          digits={state.man}
          locked={state.manLocked}
          remaining={state.manLocked ? null : state.manRemaining}
          busy={!!manLookup}
          error={state.manError}
          onBack={act.start}
          onKey={act.manKey}
          onCheck={act.manCheck}
          onSupervisor={act.supLookup}
          onScan={act.scan}
        />
      );
      break;
    case 'stopped':
      content = (
        <StoppedScreen
          deviceCode={event.deviceCode}
          supervisorContact={supervisorContact}
          onSupervisorPin={act.supRelease}
        />
      );
      break;
    default:
      content = null;
  }

  return (
    <LangProvider lang={lang}>
      <View
        style={styles.fill}
        onStartShouldSetResponderCapture={onTouchCapture}
        onMoveShouldSetResponderCapture={onTouchCapture}
        testID="agent-flow"
      >
        {content}
      </View>
    </LangProvider>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
