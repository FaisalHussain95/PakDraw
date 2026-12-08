import React, {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';
import { LangProvider } from '../i18n/LangContext';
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
import { defaultRegistry } from './registry';
import { defaultScanSource } from './scanSources';

/**
 * PD-037 — Agent registration flow (screens 1–10 of the approved design).
 * PLAN §1 targets on this path: T-reg (taps only, queue mode), T-dup
 * (duplicate alert before the form), T-detect (scanner overlay).
 *
 * Dependencies are injected so the flow runs before the native modules
 * exist and stays testable:
 *  - scanSource({ side, trigger, onPhase, signal }) -> Promise<outcome>
 *    ({ kind: 'fields' | 'duplicate' | 'none', ... }, see demoScanSource).
 *    Default: DEV demo scenarios; field build: always 'none'.
 *  - registry: { nextTicket(), count() } (in memory until PD-019).
 *  - clock: { today() } for age and expiry.
 *  - rules: { majorityAge, referenceDateRule, leapDayRule } (expired cards
 *    are always refused, D-36);
 *    default from the domain's event-creation defaults (18, D-29).
 *  - lookupManual(typedDigits) -> Promise<{ kind: 'new' } | duplicate>
 *    TODO(PD-038/PD-019): native hmacReference + index lookup.
 *  - logger: PD-020 logger; reason codes and numbers only.
 *  - extraAction: DEV admin shell only (RoleRouter), one more link on the
 *    Start screen; ignored in the field build.
 *
 * Identity values live only in this component's reducer state for the
 * current participant (ADR-0001 §4.5) and are reset on next, rescan,
 * refusal, ticket, lock and when the app goes to the background.
 */
// TODO(PD-078): the active event and the paired device code. The field
// build shows no fictitious event name or device code.
const FIELD_EVENT = Object.freeze({ name: 'PakDraw', deviceCode: null });

const newLookup = () => Promise.resolve({ kind: 'new' });

export default function AgentFlow({
  lang = 'en',
  scanSource: scanSourceProp,
  registry: registryProp,
  clock = systemClock,
  rules = DEFAULT_RULES,
  event: eventProp,
  logger = flowLog,
  lookupManual = newLookup,
  simulatedCard: simulatedCardProp,
  initialScreen = 'pin',
  initialBanner = null,
  lastTicket = null,
  supervisorContact = null,
  fatalNotice = false,
  onDismissFatalNotice,
  extraAction = null,
}) {
  // Defaults are created once per mount (a fatal reset remounts the tree).
  // F9: the test/demo props (scanSource, event, simulatedCard,
  // initialScreen) are ignored in the field build. `__DEV__` stays literal
  // so Metro drops the DEV-only modules from the field bundle (F6).
  const [scanSource] = useState(() =>
    __DEV__ && scanSourceProp ? scanSourceProp : defaultScanSource(),
  );
  const [registry] = useState(() => registryProp || defaultRegistry());
  const [event] = useState(() =>
    __DEV__ ? eventProp || require('./devDemo').DEMO_EVENT : FIELD_EVENT,
  );
  const [simulatedCard] = useState(() =>
    __DEV__ ? simulatedCardProp !== false : false,
  );
  const [state, dispatch] = useReducer(agentFlowReducer, undefined, () =>
    createInitialState({
      screen: __DEV__ ? initialScreen : 'pin',
      banner: initialBanner,
      lastTicket,
      count: registry.count(),
    }),
  );
  const saving = useRef(false);
  const saveSeq = useRef(0);

  // Auto-lock and blank on background (ADR-0001 §4.5).
  useEffect(() => {
    const sub = AppState.addEventListener('change', next => {
      if (next === 'background') {
        dispatch({ type: 'BACKGROUND' });
      }
    });
    return () => sub && sub.remove && sub.remove();
  }, []);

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
        scanSource({ side, trigger, onPhase, signal: controller.signal }),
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
  }, [screen, side, attempt, trigger, scanSource]);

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

  // Manual lookup (rate-limited in the reducer).
  const { manLookup } = state;
  useEffect(() => {
    if (!manLookup) {
      return undefined;
    }
    let live = true;
    Promise.resolve()
      .then(() => lookupManual(manLookup))
      .then(
        outcome => live && dispatch({ type: 'MAN_RESULT', outcome }),
        () => {
          // F2: never treat a failed lookup as "new". Reason code only.
          logger.error('lookup_completed', { reasonCode: 'lookup_failed' });
          if (live) {
            dispatch({ type: 'MAN_FAILED' });
          }
        },
      );
    return () => {
      live = false;
    };
  }, [manLookup, lookupManual, logger]);

  // Log a duplicate verdict once (ticket + device code only).
  const { dup } = state;
  useEffect(() => {
    if (screen === 'dup' && dup) {
      logger.info('duplicate_found', {
        ticketNumber: dup.ticket,
        deviceCode: dup.device,
      });
    }
  }, [screen, dup, logger]);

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
    const d = type => () => dispatch({ type });
    return {
      pinKey: key => dispatch({ type: 'PIN_KEY', key }),
      supervisor: d('PIN_SUPERVISOR'),
      agentPin: d('PIN_AGENT'),
      lock: d('LOCK'),
      start: d('GO_START'),
      scan: d('START_SCAN'),
      next: d('NEXT'),
      manual: d('MANUAL_OPEN'),
      torch: d('TORCH'),
      shutter: d('SHUTTER'),
      scanBack: d('SCAN_BACK'),
      skipBack: d('SKIP_BACK'),
      dismissBanner: d('DISMISS_BANNER'),
      pickRelation: value => dispatch({ type: 'PICK_RELATION', value }),
      pickGender: value => dispatch({ type: 'PICK_GENDER', value }),
      togglePresence: d('TOGGLE_PRESENCE'),
      dobCancel: d('DOB_CANCEL'),
      manKey: key => dispatch({ type: 'MAN_KEY', key }),
      manCheck: d('MAN_CHECK'),
      noop: () => {},
    };
  }, []);

  const refuse = useCallback(
    reason => {
      dispatch({ type: 'REFUSE', reason });
      logger.warn('eligibility_refused', {
        reasonCode: FLOW_REASON_CODES[reason],
      });
    },
    [logger],
  );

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
    saving.current = true;
    saveSeq.current += 1;
    const id = saveSeq.current;
    dispatch({ type: 'SAVE_START', id });
    Promise.resolve()
      .then(() => registry.nextTicket())
      .then(
        ticket => {
          saving.current = false;
          // F3: the reducer opens the ticket only if this save's Confirm is
          // still on screen; otherwise the start screen shows "saved".
          dispatch({ type: 'REGISTERED', id, ticket, count: registry.count() });
          logger.info('registration_saved', { ticketNumber: ticket });
        },
        () => {
          saving.current = false;
        },
      );
  }, [participant, rules, clock, refuse, registry, logger]);

  const onPhotoMismatch = useCallback(() => refuse('photo'), [refuse]);

  const dobIso = model ? model.dob.iso : null;
  const onEditDob = useCallback(
    () => dispatch({ type: 'DOB_OPEN', draft: dobDraftFrom(dobIso) }),
    [dobIso],
  );
  const dobDraft = participant ? participant.dobDraft : null;
  const onDobAdjust = useCallback(
    (part, delta) =>
      dobDraft &&
      dispatch({
        type: 'DOB_DRAFT',
        draft: adjustDobDraft(dobDraft, part, delta, clock.today().y),
      }),
    [dobDraft, clock],
  );
  const onDobUse = useCallback(
    () => dobDraft && dispatch({ type: 'DOB_USE', iso: draftToIso(dobDraft) }),
    [dobDraft],
  );

  let content = null;
  switch (screen) {
    case 'pin':
      content = (
        <PinScreen
          mode={state.pinMode}
          pinLength={state.pin.length}
          event={event}
          onKey={act.pinKey}
          onSupervisor={act.supervisor}
          onCancelSupervisor={act.agentPin}
        />
      );
      break;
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
          onSupervisor={act.supervisor}
        />
      );
      break;
    case 'confirm':
      content = model ? (
        <ConfirmScreen
          model={model}
          presence={!!participant.edits.presence}
          dobDraft={dobDraft}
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
          busy={!!manLookup}
          notChecked={state.manError}
          onBack={act.start}
          onKey={act.manKey}
          onCheck={act.manCheck}
          onSupervisor={act.supervisor}
          onScan={act.scan}
        />
      );
      break;
    case 'stopped':
      content = (
        <StoppedScreen
          deviceCode={event && event.deviceCode}
          supervisorContact={supervisorContact}
          onSupervisorPin={act.supervisor}
        />
      );
      break;
    default:
      content = null;
  }

  return <LangProvider lang={lang}>{content}</LangProvider>;
}
