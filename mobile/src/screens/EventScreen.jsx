import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DOMAIN_VERSION } from '@pakdraw/domain';

/**
 * Placeholder "Event" screen (PD-001 AC2). Real event list/creation comes
 * with later stories. Models will be preloaded from here (PLAN §3).
 */
export default function EventScreen() {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.container,
        { paddingTop: insets.top, paddingBottom: insets.bottom },
      ]}
      testID="event-screen"
    >
      <Text style={styles.title} accessibilityRole="header">
        Event
      </Text>
      <Text style={styles.subtitle}>PakDraw (domain {DOMAIN_VERSION})</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 28,
    fontWeight: '600',
  },
  subtitle: {
    marginTop: 8,
    fontSize: 14,
  },
});
