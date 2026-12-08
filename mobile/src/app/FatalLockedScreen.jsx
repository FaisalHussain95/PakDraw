import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { LangProvider } from '../i18n/LangContext';
import StoppedScreen from '../screens/agent/StoppedScreen';

/**
 * Static screen shown by the loop guard (more than 3 fatal errors in 60 s,
 * PD-020). Since PD-037 it is the design's "PakDraw stopped" screen, in one
 * language (`lang`, EN by default; TODO(PD-039): the device language). Fixed
 * text only and no action: the agent closes and reopens the app. AppRoot
 * renders it outside App, so it brings its own safe-area provider.
 *
 * `supervisorContact` slot (a phone number, shown LTR) will come from event
 * setup, which does not exist yet. TODO(event setup): pass it from the
 * active event. Until then nothing is shown; no placeholder number.
 */
export default function FatalLockedScreen({
  supervisorContact = null,
  lang = 'en',
}) {
  return (
    <SafeAreaProvider>
      <LangProvider lang={lang}>
        <StoppedScreen
          testID="fatal-locked-screen"
          contactTestID="supervisor-contact-slot"
          supervisorContact={
            supervisorContact ? { phone: supervisorContact } : null
          }
        />
      </LangProvider>
    </SafeAreaProvider>
  );
}
