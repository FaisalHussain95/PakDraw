import React, { useEffect, useMemo, useReducer, useRef } from 'react';
import { AppState } from 'react-native';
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
import PinScreen from '../screens/agent/PinScreen';
import ScreenFrame from '../ui/ScreenFrame';
import Tpl from '../ui/Tpl';
import {
  adminFlowReducer,
  buildDashboard,
  canRegisterA01,
  createAdminState,
  createBlockReason,
  SUPERVISOR_SCREENS,
} from './adminFlowReducer';
import AgentFlow from './AgentFlow';
import { systemClock } from './clock';
import { DEFAULT_RULES } from './confirmModel';
import { flowLog } from './flowLog';
import { routeFor, ROUTES } from './roleRoute';

/**
 * PD-082 — Role router (DEBUG BUILD ONLY for now). App.jsx loads this
 * module behind a literal `__DEV__ ? require(…) : null`, so the chooser and
 * the admin screens are not in the field bundle; the field build mounts
 * AgentFlow directly (today's behaviour) until the native modules and the
 * admin UI ship.
 *
 * Required services, with the ADR-0001 A4 contract (§11.2–§11.4); this
 * module has no default and imports no fake:
 *  - pakEvent: createEvent, getPairedDevices, abandonEvent
 *  - pakStore: getActiveEvent, getCounts, resetManualLookup
 *  - pakAuth:  verifyPin, lockSession
 *
 * Route from PakStore.getActiveEvent(), read at mount and again after
 * create and abandon (native persists, all or nothing; JS persists
 * nothing): none -> chooser, admin -> admin home ("Register as A01" opens
 * the agent flow, PIN first, D-33), agent -> the agent flow, PIN first.
 *
 * Supervisor actions (A4 §11.1 one-call window): the supervisor PIN is
 * verified right before each privileged call; lockSession runs when the app
 * goes to the background and when the supervisor screens are left.
 *
 * Logs carry error codes only, never the event name, a PIN or typed text.
 * PLAN §1: no target moves; the agent registration path is unchanged
 * (the A01 flow is the same AgentFlow).
 */
export default function RoleRouter({
  pakEvent,
  pakStore,
  pakAuth,
  clock = systemClock,
  logger = flowLog,
  lang = 'en',
  fatalNotice = false,
  onDismissFatalNotice,
  ...flowProps
}) {
  const [state, dispatch] = useReducer(adminFlowReducer, undefined, () =>
    createAdminState({ today: clock.today() }),
  );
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
  const reroute = () =>
    Promise.resolve()
      .then(() => pakStore.getActiveEvent())
      .then(
        active => {
          const next = routeFor(active);
          if (live.current) {
            dispatch({ type: 'ROUTE', route: next.route, event: next.event });
          }
          return next.route;
        },
        e => {
          logError(e);
          // Least privilege when the device state cannot be read.
          if (live.current) {
            dispatch({ type: 'ROUTE', route: ROUTES.AGENT, event: null });
          }
          return ROUTES.AGENT;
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

  // Background: close native windows and leave the supervisor screens.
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
  const { pendingConfig } = state;
  useEffect(() => {
    if (screen !== 'creating' || !pendingConfig) {
      return undefined;
    }
    Promise.resolve()
      // TODO(H1, M3): the form does not collect the admin and supervisor
      // PINs yet (PD-083 AC1, PD-070 AC2); A4 takes them here.
      .then(() => pakEvent.createEvent(pendingConfig, null, null))
      .then(
        () =>
          reroute().then(route => {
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
  }, [screen, pendingConfig, pakEvent]);

  // Supervisor PIN check (PD-070 AC4). The PIN goes to native only and is
  // dropped from state with the result; it is never logged.
  const { pinCheck } = state;
  useEffect(() => {
    if (!pinCheck || !eventId) {
      return undefined;
    }
    let on = true;
    Promise.resolve()
      .then(() => pakAuth.verifyPin(eventId, 'supervisor', pinCheck))
      .then(
        result => on && dispatch({ type: 'PIN_RESULT', result }),
        e => {
          logError(e);
          if (on) {
            dispatch({ type: 'PIN_RESULT', result: { ok: false } });
          }
        },
      );
    return () => {
      on = false;
    };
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
          if (live.current) {
            dispatch({ type: 'ABANDON_FAILED', code: e && e.code });
          }
        },
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abandonBusy, eventId, pakEvent]);

  const act = useMemo(() => {
    const d = type => () => dispatch({ type });
    return {
      back: () => {
        // Leaving a supervisor screen closes any native window.
        if (SUPERVISOR_SCREENS.includes(now.current.screen)) {
          lockSession();
        }
        dispatch({ type: 'BACK' });
      },
      chooseCreate: d('CHOOSE_CREATE'),
      chooseJoin: d('CHOOSE_JOIN'),
      name: value => dispatch({ type: 'FORM_NAME', value }),
      age: delta => dispatch({ type: 'FORM_AGE', delta }),
      display: value => dispatch({ type: 'FORM_DISPLAY', value }),
      namesConfirm: d('NAMES_CONFIRM'),
      namesCancel: d('NAMES_CANCEL'),
      ack: d('FORM_ACK'),
      dateOpen: d('DATE_OPEN'),
      dateStep: (part, delta) => dispatch({ type: 'DATE_STEP', part, delta }),
      dateUse: d('DATE_USE'),
      dateCancel: d('DATE_CANCEL'),
      create: d('CREATE_START'),
      register: d('REGISTER_A01'),
      exitA01: d('EXIT_A01'),
      pair: d('PAIR'),
      tools: d('TOOLS'),
      pinKey: key => dispatch({ type: 'PIN_KEY', key }),
      resetLookup: d('LOOKUP_REQUEST'),
      abandon: d('ABANDON_OPEN'),
      abandonType: value => dispatch({ type: 'ABANDON_TYPE', value }),
      abandonConfirm: d('ABANDON_REQUEST'),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  if (screen === 'loading') {
    return <ScreenFrame testID="router-loading" />;
  }

  if (screen === 'agent') {
    const minAge = event ? event.minAge : null;
    return (
      <AgentFlow
        {...flowProps}
        rules={
          Number.isInteger(minAge)
            ? { ...DEFAULT_RULES, majorityAge: minAge }
            : DEFAULT_RULES
        }
        event={{
          name: (event && event.name) || null,
          deviceCode: event ? event.deviceCode : null,
        }}
        clock={clock}
        logger={logger}
        lang={lang}
        fatalNotice={fatalNotice}
        onDismissFatalNotice={onDismissFatalNotice}
        extraAction={event ? extraAction : null}
      />
    );
  }

  const pinError = state.pinError;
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
        />
      );
      break;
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
          event={{
            name: (event && event.name) || null,
            deviceCode: event ? event.deviceCode : null,
          }}
          onKey={act.pinKey}
          onCancelSupervisor={act.back}
          errorText={
            !pinError ? null : pinError.kind === 'locked' ? (
              <Tpl template={a.sv_locked} n={pinError.retryAfterSec} />
            ) : (
              a.sv_wrongPin
            )
          }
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
  return <LangProvider lang={lang}>{content}</LangProvider>;
}
