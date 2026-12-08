import React from 'react';
import { StatusBar } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import AgentFlow from './src/flow/AgentFlow';

/**
 * Agent app (PD-037 design): the registration flow, starting on the PIN
 * screen. Mounted by src/app/AppRoot, which remounts it after a fatal error
 * and sets `fatalNotice` (PD-020, owner decision (a)).
 *
 * After a fatal reset the flow starts on the PIN screen again (a crash must
 * not skip the lock) and the amber reset banner shows at the top of the
 * Start screen until the agent closes it.
 *
 * `lang`: one language at a time, EN by default. TODO(PD-039): language
 * setting from the event / device.
 */
export default function App({
  fatalNotice = false,
  onDismissFatalNotice,
  lang = 'en',
  ...flowProps
}) {
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="dark-content" />
      <AgentFlow
        {...flowProps}
        lang={lang}
        fatalNotice={fatalNotice}
        onDismissFatalNotice={onDismissFatalNotice}
      />
    </SafeAreaProvider>
  );
}
