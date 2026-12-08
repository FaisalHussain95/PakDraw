import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from './theme';

/**
 * Full-screen container: background colour edge to edge, content inside
 * the safe area. Absolute children of `children` are positioned against the
 * inner (safe) box.
 */
export default function ScreenFrame({
  backgroundColor = colors.ground,
  testID,
  accessibilityRole,
  style,
  children,
}) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.outer,
        {
          backgroundColor,
          paddingTop: insets.top,
          paddingBottom: insets.bottom,
        },
      ]}
      testID={testID}
      accessibilityRole={accessibilityRole}
    >
      <View style={[styles.inner, style]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: { flex: 1 },
  inner: { flex: 1 },
});
