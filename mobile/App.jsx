import React from 'react';
import { StatusBar, useColorScheme } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import EventScreen from './src/screens/EventScreen';
import FatalNotice from './src/app/FatalNotice';

/**
 * Registration start screen. Mounted by src/app/AppRoot, which remounts it
 * after a fatal error and sets `fatalNotice` (PD-020, owner decision (a)).
 */
export default function App({ fatalNotice = false, onDismissFatalNotice }) {
  const isDarkMode = useColorScheme() === 'dark';
  return (
    <SafeAreaProvider>
      <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />
      <EventScreen />
      {fatalNotice ? <FatalNotice onDismiss={onDismissFatalNotice} /> : null}
    </SafeAreaProvider>
  );
}
