import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import BilingualText from './BilingualText';
import { FATAL_STRINGS } from './strings';

/**
 * Neutral banner at the TOP of the start screen after a fatal-error reset.
 * Fixed text only: never an error message, code or stack. Only the explicit
 * close button dismisses it (48dp target); tapping the text does nothing,
 * so a stray tap cannot hide it before it is read.
 *
 * Contrast: #1A1A1A on #FFE08A is about 13.5:1 (WCAG AA needs 4.5:1).
 */
export default function FatalNotice({ onDismiss }) {
  const insets = useSafeAreaInsets();
  return (
    <View
      accessibilityRole="alert"
      style={[styles.banner, { paddingTop: 12 + insets.top }]}
      testID="fatal-reset-notice"
    >
      <View style={styles.body}>
        <BilingualText
          en={FATAL_STRINGS.en.resetNotice}
          ur={FATAL_STRINGS.ur.resetNotice}
          style={styles.text}
          testID="fatal-reset-notice-text"
        />
      </View>
      <Pressable
        onPress={onDismiss}
        accessibilityRole="button"
        accessibilityLabel={`${FATAL_STRINGS.en.dismiss} / ${FATAL_STRINGS.ur.dismiss}`}
        style={styles.close}
        testID="fatal-reset-notice-close"
      >
        <Text style={styles.closeGlyph}>✕</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingBottom: 12,
    paddingLeft: 16,
    paddingRight: 4,
    backgroundColor: '#FFE08A',
    borderBottomWidth: 2,
    borderBottomColor: '#1A1A1A',
  },
  body: { flex: 1 },
  text: { fontSize: 20, lineHeight: 28, color: '#1A1A1A' },
  close: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeGlyph: { fontSize: 24, color: '#1A1A1A' },
});
