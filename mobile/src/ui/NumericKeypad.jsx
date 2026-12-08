import React, { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ltrRow, useLang } from '../i18n/LangContext';
import Icon from './Icon';
import Ltr from './Ltr';
import Txt from './Txt';
import { colors, radii } from './theme';

/**
 * PD-038 / PD-063 — In-app numeric keypad (no system keyboard). Always LTR,
 * 1-2-3 on top, also in Urdu UI. Bottom row: backspace, 0, then `action`
 * ('ok' for the PIN, 'clear' for manual entry).
 *
 * Emits key names only: '0'..'9', 'back', 'ok', 'clear'. The keypad keeps no
 * value itself.
 */
const DIGIT_ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
];

function keyLook(key, okReady) {
  if (key === 'ok') {
    return okReady
      ? { bg: colors.primary, fg: colors.onPrimary, bd: colors.primary }
      : { bg: colors.disabled, fg: colors.onDisabled, bd: colors.keyBorder };
  }
  if (key === 'back' || key === 'clear') {
    return { bg: colors.keyMuted, fg: colors.ink, bd: colors.keyBorder };
  }
  return { bg: colors.surface, fg: colors.ink, bd: colors.keyBorder };
}

const Key = memo(function Key({ k, height, okReady, onKey, t, testIDPrefix }) {
  const look = keyLook(k, okReady);
  const isWord = k === 'ok' || k === 'clear';
  const aria =
    k === 'back' ? t.del : k === 'ok' ? t.ok : k === 'clear' ? t.clear : k;
  return (
    <Pressable
      onPress={() => onKey(k)}
      accessibilityRole="button"
      accessibilityLabel={aria}
      accessibilityState={k === 'ok' ? { disabled: !okReady } : undefined}
      testID={`${testIDPrefix}-${k}`}
      style={({ pressed }) => [
        styles.key,
        {
          height,
          backgroundColor: look.bg,
          borderColor: look.bd,
        },
        pressed ? styles.pressed : null,
      ]}
    >
      {k === 'back' ? (
        <Icon name="backspace" size={30} color={look.fg} />
      ) : isWord ? (
        <Txt kind="btn" size={20} bold color={look.fg} align="center">
          {k === 'ok' ? t.ok : t.clear}
        </Txt>
      ) : (
        <Ltr size={30} lh={1.2} color={look.fg}>
          {k}
        </Ltr>
      )}
    </Pressable>
  );
});

function NumericKeypad({
  onKey,
  action = 'ok',
  okReady = false,
  keyHeight = 64,
  testIDPrefix = 'key',
  style,
}) {
  const { t } = useLang();
  const rows = [...DIGIT_ROWS, ['back', '0', action]];
  return (
    <View style={[styles.pad, style]} testID={`${testIDPrefix}pad`}>
      {rows.map(row => (
        <View
          key={row.join('')}
          style={[styles.row, { flexDirection: ltrRow() }]}
        >
          {row.map(k => (
            <Key
              key={k}
              k={k}
              height={keyHeight}
              okReady={okReady}
              onKey={onKey}
              t={t}
              testIDPrefix={testIDPrefix}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  pad: { rowGap: 8 },
  row: { columnGap: 8 },
  key: {
    flex: 1,
    borderRadius: radii.key,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.8 },
});

export default memo(NumericKeypad);
