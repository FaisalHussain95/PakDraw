import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { LangProvider } from '../i18n/LangContext';
import { toErrorCode } from '../log';
import NoEventScreen from '../screens/agent/NoEventScreen';
import { createAgentSession } from '../services/agentSession';
import ScreenFrame from '../ui/ScreenFrame';
import AgentFlow from './AgentFlow';
import { flowLog } from './flowLog';

/**
 * PD-063 / PD-019 — Field-build root: the agent flow over the native store.
 *
 * Reads PakStore.getActiveEvent() (ADR-0001 A4 §11.3):
 *  - null: "No event on this phone yet" (pairing, PakEvent, is not built;
 *    the field build never shows a fictitious event);
 *  - E_DEVICE_NOT_SECURE: "Set a screen lock";
 *  - any other failure, or no native modules: "cannot be opened";
 *  - an agent-mode event: the agent flow for it, PIN first (D-30);
 *  - an admin-mode event (or any other mode): "cannot be opened". The admin
 *    shell (and its admin PIN lock, PD-086 AC5b) is not in the field bundle
 *    yet (PD-082), so the field build fails closed (security review L5)
 *    rather than run A01 without the admin lock.
 * "Try again" re-reads. Logs carry the error code only.
 */
export default function AgentRoot({
  services,
  lang = 'en',
  logger = flowLog,
  ...flowProps
}) {
  const [st, setSt] = useState({ status: 'loading', event: null });
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );

  const load = useCallback(() => {
    if (!services || !services.pakStore || !services.pakAuth) {
      setSt({ status: 'unavailable', event: null });
      return;
    }
    Promise.resolve()
      .then(() => services.pakStore.getActiveEvent())
      .then(
        event => {
          if (live.current) {
            if (!event) {
              setSt({ status: 'none', event: null });
            } else if (event.mode !== 'agent') {
              setSt({ status: 'unavailable', event: null });
            } else {
              setSt({ status: 'ready', event });
            }
          }
        },
        e => {
          const code = toErrorCode(e);
          logger.error('app_error', { errorCode: code });
          if (live.current) {
            setSt({
              status:
                code === 'E_DEVICE_NOT_SECURE' ? 'notSecure' : 'unavailable',
              event: null,
            });
          }
        },
      );
  }, [services, logger]);

  useEffect(load, [load]);

  const session = useMemo(
    () =>
      st.event
        ? createAgentSession({
            pakStore: services.pakStore,
            pakAuth: services.pakAuth,
            scanner: services.scanner || null,
            event: st.event,
          })
        : null,
    [st.event, services],
  );

  if (st.status === 'loading') {
    return <ScreenFrame testID="agent-root-loading" />;
  }
  if (!session) {
    return (
      <LangProvider lang={lang}>
        <NoEventScreen variant={st.status} onRetry={load} />
      </LangProvider>
    );
  }
  return (
    <AgentFlow {...flowProps} session={session} lang={lang} logger={logger} />
  );
}
