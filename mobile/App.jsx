import React, { useState } from 'react';
import { StatusBar } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import AgentRoot from './src/flow/AgentRoot';
import { defaultServices } from './src/services/pakServices';

/**
 * PakDraw app. Mounted by src/app/AppRoot, which remounts it after a fatal
 * error and sets `fatalNotice` (PD-020, owner decision (a)).
 *
 * Services (ADR-0001 A4): `pakStore`, `pakAuth`, `pakEvent`, `scanner`.
 * Injected as props (tests), else services/pakServices.defaultServices():
 * the native modules in the field build, the DEV fakes in a debug build
 * until the native set is complete (PakEvent).
 *
 * Field build: AgentRoot — the agent flow for the active event, PIN first,
 * or "No event on this phone yet". The admin shell is not in the field
 * bundle yet.
 *
 * Debug build: the role router (PD-082): chooser, admin screens (admin PIN
 * lock, PD-086 AC5b) or the agent flow. Every `__DEV__` below stays literal
 * so Metro drops the router, the admin screens, their strings and the fakes
 * from the field bundle (checked by scripts/check-field-bundle.js). Do not
 * wrap them in a helper.
 *
 * After a fatal reset the app starts on the PIN lock again (a crash must
 * not skip the lock, D-30) and the amber reset banner shows at the top of
 * the Start screen until the agent closes it.
 *
 * `lang`: one language at a time, EN by default. TODO(PD-039): language
 * setting from the event / device.
 */
export default function App({
  fatalNotice = false,
  onDismissFatalNotice,
  lang = 'en',
  pakEvent,
  pakStore,
  pakAuth,
  scanner,
  background, // DEV fakes' host-pause hook: not a flow prop
  ...flowProps
}) {
  const [Router] = useState(() =>
    __DEV__ ? require('./src/flow/RoleRouter').default : null,
  );
  const [services] = useState(() =>
    pakStore && pakAuth
      ? {
          pakEvent: pakEvent || null,
          pakStore,
          pakAuth,
          scanner: scanner || null,
        }
      : defaultServices(),
  );
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="dark-content" />
      {Router ? (
        <Router
          {...flowProps}
          services={services}
          lang={lang}
          fatalNotice={fatalNotice}
          onDismissFatalNotice={onDismissFatalNotice}
        />
      ) : (
        <AgentRoot
          {...flowProps}
          services={services}
          lang={lang}
          fatalNotice={fatalNotice}
          onDismissFatalNotice={onDismissFatalNotice}
        />
      )}
    </SafeAreaProvider>
  );
}
