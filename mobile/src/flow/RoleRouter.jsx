import React, {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
} from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { toErrorCode } from '../log';
import { ADMIN_STRINGS } from '../i18n/adminStrings';
import { LangProvider } from '../i18n/LangContext';
import AbandonEventScreen from '../screens/admin/AbandonEventScreen';
import AdminHomeScreen from '../screens/admin/AdminHomeScreen';
import CreateEventScreen from '../screens/admin/CreateEventScreen';
import CreatingEventScreen from '../screens/admin/CreatingEventScreen';
import LaterScreen from '../screens/admin/LaterScreen';
import ModeChooserScreen from '../screens/admin/ModeChooserScreen';
import SupervisorToolsScreen from '../screens/admin/SupervisorToolsScreen';
import NoEventScreen from '../screens/agent/NoEventScreen';
import PinScreen from '../screens/agent/PinScreen';
import { createAgentSession } from '../services/agentSession';
import {
  approvedSetPin,
  errorOutcome,
  verifyOutcome,
  verifyThen,
} from '../services/pinActions';
import ScreenFrame from '../ui/ScreenFrame';
import {
  ADMIN_LOCKED_SCREENS,
  adminFlowReducer,
  buildDashboard,
  canRegisterA01,
  createAdminState,
  createBlockReason,
  SUPERVISOR_SCREENS,
} from './adminFlowReducer';
import AgentFlow from './AgentFlow';
import { systemClock } from './clock';
import { flowLog } from './flowLog';
import { IDLE_LOCK_MS, useIdleLock } from './idleLock';
import { routeFor, ROUTES } from './roleRoute';

/**
 * PD-082 / PD-086 / PD-070 / PD-091 — Role router (DEBUG BUILD ONLY for
 * now). App.jsx loads this module behind a literal
 * `__DEV__ ? require(…) : null`, so the chooser and the admin screens are
 * not in the field bundle; the field build mounts AgentRoot.
 *
 * `services` (ADR-0001 A4 §11.2–§11.4; this module has no default and
 * imports no fake): { pakEvent, pakStore, pakAuth, scanner }.
 *
 * Route from PakStore.getActiveEvent(), read at mount and again after
 * create and abandon (native persists, all or nothing; JS persists
 * nothing): none -> chooser; admin -> the admin PIN lock, then admin home
 * ("Register as A01" opens the agent flow, PIN first, D-33); agent -> the
 * agent flow, PIN first. A read failure shows "cannot be opened" (or "set
 * a screen lock"), never a route.
 *
 * Admin lock (PD-086 AC5b, PD-070 AC7): the admin PIN is asked on cold
 * start and after a fatal reset (both remount this router), when the app
 * returns from the background, and when A01 goes back to "Admin home".
 * A successful unlock closes its native window at once (lockSession).
 *
 * Supervisor actions (A4 §11.1 one-call window, PD-070 AC8): the supervisor
 * PIN is verified right before each privileged call; lockSession runs when
 * the app goes to the background and when the supervisor screens are left.
 *
 * PINs leave state right after their native call (PIN_SENT, CREATE_SENT).
 * Logs carry error codes only, never the event name, a PIN or typed text.
 * PLAN §1: no target moves; the agent registration path is the same
 * AgentFlow (A01 included).
 */
const ERROR_TEXT = Object.freeze({
  wrong: 'sv_wrongPin',
  mismatch: 'ap_mismatch',
  reused: 'ap_reused',
  paused: 'ap_paused',
  expired: 'ap_expired',
  notSecure: 'ap_notSecure',
  pending: 'ap_pending',
  failed: 'ap_failed',
});

export default function RoleRouter({
  services,
  clock = systemClock,
  logger = flowLog,
  lang = 'en',
  fatalNotice = false,
  onDismissFatalNotice,
  idleLockMs = IDLE_LOCK_MS,
  ...flowProps
}) {
  const [state, dispatchAction] = useReducer(adminFlowReducer, undefined, () =>
    createAdminState({ today: clock.today() }),
  );
  const dispatch = dispatchAction;
  const { pakEvent, pakStore, pakAuth } = services;
  const { screen, role, event } = state;
  const eventId = event ? event.eventId : null;
  const a = ADMIN_STRINGS[lang] || ADMIN_STRINGS.en;
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );
  // Current screen and event for callbacks created once.
  const now = useRef({ screen, eventId });
  now.current = { screen, eventId };

  const logError = e =>
    logger.error('app_error', { errorCode: toErrorCode(e) });

  /** Re-reads the active event and routes. Resolves to the route. */
  const reroute = (unlocked = false) =>
    Promise.resolve()
      .then(() => pakStore.getActiveEvent())
      .then(
        active => {
          const next = routeFor(active);
          if (live.current) {
            dispatch({
              type: 'ROUTE',
              route: next.route,
              event: next.event,
              unlocked,
            });
          }
          return next.route;
        },
        e => {
          logError(e);
          // No route at all when the device state cannot be read.
          if (live.current) {
            dispatch({
              type: 'UNAVAILABLE',
              variant:
                toErrorCode(e) === 'E_DEVICE_NOT_SECURE'
                  ? 'notSecure'
                  : 'unavailable',
            });
          }
          return null;
        },
      );

  const lockSession = () => {
    const id = now.current.eventId;
    if (id) {
      Promise.resolve()
        .then(() => pakAuth.lockSession(id))
        .catch(logError);
    }
  };

  // Initial route.
  useEffect(() => {
    reroute();
    // Mount only; the services are fixed for the app's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Background: close native windows, lock admin home, leave the
  // supervisor screens.
  useEffect(() => {
    const sub = AppState.addEventListener('change', next => {
      if (next === 'background') {
        lockSession();
        dispatch({ type: 'BACKGROUND' });
      }
    });
    return () => sub && sub.remove && sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Admin home data: getActiveEvent + getCounts + getPairedDevices.
  useEffect(() => {
    if (screen !== 'home' || !eventId) {
      return undefined;
    }
    let on = true;
    Promise.all([
      pakStore.getActiveEvent(),
      pakStore.getCounts(eventId),
      pakEvent.getPairedDevices(eventId),
    ]).then(
      ([active, counts, paired]) =>
        on &&
        active &&
        dispatch({
          type: 'DASHBOARD',
          dashboard: buildDashboard(active, counts, paired),
        }),
      logError,
    );
    return () => {
      on = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, eventId, pakStore, pakEvent]);

  // Event creation (keys created natively, PD-078 AC2).
  // The admin and supervisor PINs go to native here and leave state at once.
  const { pendingConfig, pendingPins } = state;
  useEffect(() => {
    if (screen !== 'creating' || !pendingConfig || !pendingPins) {
      return undefined;
    }
    let started;
    try {
      started = Promise.resolve(
        pakEvent.createEvent(
          pendingConfig,
          pendingPins.admin,
          pendingPins.supervisor,
        ),
      );
    } catch (e) {
      started = Promise.reject(e);
    }
    dispatch({ type: 'CREATE_SENT' });
    started.then(
      () =>
        reroute(true).then(route => {
          if (route !== ROUTES.ADMIN && live.current) {
            dispatch({ type: 'CREATE_FAILED', code: 'E_INTERNAL' });
          }
        }),
      e => {
        logError(e);
        if (live.current) {
          dispatch({
            type: 'CREATE_FAILED',
            code: (e && typeof e.code === 'string' && e.code) || null,
          });
        }
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, pendingConfig, pendingPins, pakEvent]);

  // PIN checks: admin unlock, admin PIN change, supervisor gate (PD-070
  // AC4/AC7/AC8). The PIN goes to native only, is dropped from state right
  // after the call (PIN_SENT) and is never logged.
  const { pinCheck } = state;
  useEffect(() => {
    if (!pinCheck || typeof pinCheck.pin !== 'string' || !eventId) {
      return;
    }
    const { id, purpose, pin, newPin } = pinCheck;
    let pending;
    if (purpose === 'unlock') {
      pending = verifyThen(pakAuth, eventId, 'admin', pin);
    } else if (purpose === 'change') {
      pending = approvedSetPin(pakAuth, eventId, 'admin', pin, 'admin', newPin);
    } else {
      // The window stays open for the one action that follows.
      let r;
      try {
        r = Promise.resolve(pakAuth.verifyPin(eventId, 'supervisor', pin));
      } catch (e) {
        r = Promise.reject(e);
      }
      pending = r.then(verifyOutcome, errorOutcome);
    }
    dispatch({ type: 'PIN_SENT', id });
    pending.then(outcome => {
      if (outcome.status === 'error') {
        logger.error('app_error', { errorCode: outcome.code });
      }
      if (live.current) {
        dispatch({ type: 'PIN_RESULT', id, outcome });
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinCheck, eventId, pakAuth]);

  // Reset the manual-lookup lock (PD-091 AC1), in the window just opened.
  const { lookupBusy } = state;
  useEffect(() => {
    if (!lookupBusy) {
      return undefined;
    }
    Promise.resolve()
      .then(() => pakStore.resetManualLookup(eventId))
      .then(
        () => live.current && dispatch({ type: 'LOOKUP_RESET_DONE', ok: true }),
        e => {
          logError(e);
          // No window may outlive a failed privileged call (L1).
          lockSession();
          if (live.current) {
            dispatch({
              type: 'LOOKUP_RESET_DONE',
              ok: false,
              code: e && e.code,
            });
          }
        },
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookupBusy, eventId, pakStore]);

  // Abandon event, agent device (PD-092 AC1), in the window just opened.
  const { abandonBusy } = state;
  useEffect(() => {
    if (!abandonBusy) {
      return undefined;
    }
    Promise.resolve()
      .then(() => pakEvent.abandonEvent(eventId))
      .then(
        () => reroute(),
        e => {
          logError(e);
          lockSession();
          if (live.current) {
            dispatch({ type: 'ABANDON_FAILED', code: e && e.code });
          }
        },
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abandonBusy, eventId, pakEvent]);

  // Inactivity auto-lock in the foreground (PD-063, review M2): admin
  // screens on the admin phone (to the admin PIN), the new-PIN pads, and
  // the supervisor screens on an agent device. Not while a privileged call
  // runs; the A01 agent flow has its own.
  const idleActive =
    !state.lookupBusy &&
    !state.abandonBusy &&
    !state.pinCheck &&
    (screen === 'newPin' ||
      (role === 'admin' &&
        ADMIN_LOCKED_SCREENS.includes(screen) &&
        !(
          screen === 'adminPin' &&
          state.adminPurpose === 'unlock' &&
          state.pin === ''
        )) ||
      (role === 'agent' && SUPERVISOR_SCREENS.includes(screen)));
  const touch = useIdleLock(
    idleActive,
    () => {
      lockSession();
      dispatch({ type: 'IDLE' });
    },
    idleLockMs,
  );
  useEffect(() => {
    touch();
  }, [screen, touch]);
  const onTouchCapture = useCallback(() => {
    touch();
    return false;
  }, [touch]);

  const act = useMemo(() => {
    /** A user action: restarts the inactivity count, then dispatches. */
    const user = action => {
      touch();
      dispatchAction(action);
    };
    const d = type => () => user({ type });
    return {
      back: () => {
        // Leaving a supervisor screen closes any native window.
        if (SUPERVISOR_SCREENS.includes(now.current.screen)) {
          lockSession();
        }
        user({ type: 'BACK' });
      },
      chooseCreate: d('CHOOSE_CREATE'),
      chooseJoin: d('CHOOSE_JOIN'),
      name: value => user({ type: 'FORM_NAME', value }),
      age: delta => user({ type: 'FORM_AGE', delta }),
      display: value => user({ type: 'FORM_DISPLAY', value }),
      namesConfirm: d('NAMES_CONFIRM'),
      namesCancel: d('NAMES_CANCEL'),
      ack: d('FORM_ACK'),
      dateOpen: d('DATE_OPEN'),
      dateStep: (part, delta) => user({ type: 'DATE_STEP', part, delta }),
      dateUse: d('DATE_USE'),
      dateCancel: d('DATE_CANCEL'),
      create: d('CREATE_START'),
      register: d('REGISTER_A01'),
      exitA01: () => {
        lockSession();
        user({ type: 'EXIT_A01' });
      },
      changePin: d('CHANGE_ADMIN_PIN'),
      retry: () => reroute(),
      pair: d('PAIR'),
      tools: d('TOOLS'),
      pinKey: key => user({ type: 'PIN_KEY', key }),
      resetLookup: d('LOOKUP_REQUEST'),
      abandon: d('ABANDON_OPEN'),
      abandonType: value => user({ type: 'ABANDON_TYPE', value }),
      abandonConfirm: d('ABANDON_REQUEST'),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [touch]);

  // Stable so the memoized Start screen does not re-render.
  const extraAction = useMemo(
    () =>
      role === 'admin'
        ? {
            label: a.h_adminHome,
            onPress: act.exitA01,
            icon: 'chevronBack',
            testID: 'start-admin-home',
          }
        : {
            label: a.h_tools,
            onPress: act.tools,
            icon: 'person',
            testID: 'start-supervisor-tools',
          },
    [role, a, act],
  );

  const exitAction = useMemo(
    () =>
      role === 'admin'
        ? {
            label: a.h_adminHome,
            onPress: act.exitA01,
            testID: 'pin-admin-home',
          }
        : null,
    [role, a, act],
  );

  const session = useMemo(
    () =>
      event
        ? createAgentSession({
            pakStore,
            pakAuth,
            scanner: services.scanner || null,
            event,
          })
        : null,
    [event, pakStore, pakAuth, services],
  );

  const { pinWait } = state;
  const wait = useMemo(
    () => (pinWait ? { sec: pinWait.sec, template: a.sv_locked } : null),
    [pinWait, a],
  );

  if (screen === 'loading') {
    return <ScreenFrame testID="router-loading" />;
  }

  if (screen === 'agent' && session) {
    return (
      <AgentFlow
        {...flowProps}
        key={event.eventId}
        session={session}
        clock={clock}
        logger={logger}
        lang={lang}
        fatalNotice={fatalNotice}
        onDismissFatalNotice={onDismissFatalNotice}
        extraAction={extraAction}
        exitAction={exitAction}
        idleLockMs={idleLockMs}
      />
    );
  }

  const pinError = state.pinError;
  const errorText = pinError ? a[ERROR_TEXT[pinError.kind]] || null : null;
  const pinEvent = {
    name: (event && event.name) || null,
    deviceCode: event ? event.deviceCode : null,
  };
  let content = null;
  switch (screen) {
    case 'chooser':
      content = (
        <ModeChooserScreen
          onCreate={act.chooseCreate}
          onJoin={act.chooseJoin}
        />
      );
      break;
    case 'join':
      content = (
        <LaterScreen
          title={a.c_join}
          tag={null}
          onBack={act.back}
          testID="join-later-screen"
        />
      );
      break;
    case 'create':
      content = (
        <CreateEventScreen
          form={state.form}
          ack={state.formAck}
          dateDraft={state.dateDraft}
          askNames={state.askNames}
          blockReason={createBlockReason(state)}
          createError={state.createError}
          onBack={act.back}
          onName={act.name}
          onAgeStep={act.age}
          onDisplay={act.display}
          onNamesConfirm={act.namesConfirm}
          onNamesCancel={act.namesCancel}
          onToggleAck={act.ack}
          onDateOpen={act.dateOpen}
          onDateStep={act.dateStep}
          onDateUse={act.dateUse}
          onDateCancel={act.dateCancel}
          onCreate={act.create}
        />
      );
      break;
    case 'creating':
      content = <CreatingEventScreen />;
      break;
    case 'home':
      content = (
        <AdminHomeScreen
          dashboard={state.dashboard}
          deviceCode={event ? event.deviceCode : null}
          canRegister={canRegisterA01(state.dashboard)}
          fatalNotice={fatalNotice}
          onDismissFatalNotice={onDismissFatalNotice}
          onRegister={act.register}
          onPair={act.pair}
          onTools={act.tools}
          onChangePin={act.changePin}
          notice={state.homeNotice}
        />
      );
      break;
    case 'adminPin':
      content = (
        <PinScreen
          mode="agent"
          pinLength={state.pin.length}
          event={pinEvent}
          title={a.ap_title}
          hint={state.adminPurpose === 'change' ? a.ap_current : a.ap_hint}
          errorText={errorText}
          wait={wait}
          onKey={act.pinKey}
          onCancel={state.adminPurpose === 'change' ? act.back : null}
          testID="pin-screen-admin"
        />
      );
      break;
    case 'newPin': {
      const sup = state.newPinFor === 'createSup';
      const confirm = state.newPinStep === 'confirm';
      content = (
        <PinScreen
          mode={sup ? 'supervisor' : 'agent'}
          pinLength={state.pin.length}
          event={pinEvent}
          title={confirm ? a.ap_again : sup ? a.ap_supNew : a.ap_new}
          hint={confirm ? null : sup ? a.ap_supNewHint : a.ap_newHint}
          errorText={errorText}
          wait={wait}
          onKey={act.pinKey}
          onCancel={act.back}
          testID={sup ? 'pin-screen-newsup' : 'pin-screen-newadmin'}
        />
      );
      break;
    }
    case 'unavailable':
      return (
        <LangProvider lang={lang}>
          <NoEventScreen
            variant={state.unavailable || 'unavailable'}
            onRetry={act.retry}
          />
        </LangProvider>
      );
    case 'pair':
      content = (
        <LaterScreen
          title={a.h_pair}
          onBack={act.back}
          testID="pair-later-screen"
        />
      );
      break;
    case 'supPin':
      content = (
        <PinScreen
          mode="supervisor"
          pinLength={state.pin.length}
          event={pinEvent}
          onKey={act.pinKey}
          onCancel={act.back}
          errorText={errorText}
          wait={wait}
        />
      );
      break;
    case 'tools':
      content = (
        <SupervisorToolsScreen
          role={role}
          deviceCode={event ? event.deviceCode : null}
          notice={state.toolsNotice}
          lookupBusy={lookupBusy}
          onResetLookup={act.resetLookup}
          onAbandon={act.abandon}
          onDone={act.back}
        />
      );
      break;
    case 'abandon':
      content = (
        <AbandonEventScreen
          deviceCode={event ? event.deviceCode : null}
          typed={state.abandonTyped}
          busy={abandonBusy}
          error={state.abandonError}
          onType={act.abandonType}
          onConfirm={act.abandonConfirm}
          onBack={act.back}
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
      >
        {content}
      </View>
    </LangProvider>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
