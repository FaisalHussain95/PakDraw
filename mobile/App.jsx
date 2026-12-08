import React, { useState } from 'react';
import { StatusBar } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import AgentFlow from './src/flow/AgentFlow';

/**
 * PakDraw app. Mounted by src/app/AppRoot, which remounts it after a fatal
 * error and sets `fatalNotice` (PD-020, owner decision (a)).
 *
 * Field build: the agent flow (PD-037), starting on the PIN screen, as
 * before. The admin shell is not in the field bundle yet.
 *
 * Debug build: the role router (PD-082) reads the active event through the
 * ADR-0001 A4 services `pakEvent`, `pakStore`, `pakAuth` (props; when one
 * is missing, all three come from the in-memory DEV fakes, a fresh
 * install) and shows the chooser, the admin screens or the agent flow.
 * Every `__DEV__` below stays literal so Metro drops the router, the admin
 * screens, their strings and the fakes from the field bundle (checked by
 * scripts/check-field-bundle.js). Do not wrap them in a helper.
 *
 * After a fatal reset the agent flow starts on the PIN screen again (a
 * crash must not skip the lock) and the amber reset banner shows at the top
 * of the Start screen until the agent closes it.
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
  ...flowProps
}) {
  const [Router] = useState(() =>
    __DEV__ ? require('./src/flow/RoleRouter').default : null,
  );
  const [services] = useState(() => {
    if (pakEvent && pakStore && pakAuth) {
      return { pakEvent, pakStore, pakAuth };
    }
    return __DEV__
      ? require('./src/flow/devAdminDemo').devAdminServices()
      : null;
  });
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="dark-content" />
      {Router ? (
        <Router
          {...flowProps}
          {...services}
          lang={lang}
          fatalNotice={fatalNotice}
          onDismissFatalNotice={onDismissFatalNotice}
        />
      ) : (
        <AgentFlow
          {...flowProps}
          lang={lang}
          fatalNotice={fatalNotice}
          onDismissFatalNotice={onDismissFatalNotice}
        />
      )}
    </SafeAreaProvider>
  );
}
