import React, { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ltrRow, useLang } from '../../i18n/LangContext';
import DeviceBadge from '../../ui/DeviceBadge';
import Icon from '../../ui/Icon';
import Ltr from '../../ui/Ltr';
import NumericKeypad from '../../ui/NumericKeypad';
import ScreenFrame from '../../ui/ScreenFrame';
import Txt from '../../ui/Txt';
import { colors } from '../../ui/theme';

/**
 * Screen 1 — PIN lock (agent, and the dark supervisor variant). PD-063.
 * The screen receives only the number of digits typed, never the PIN.
 * In-app keypad, always LTR. 6 dots: the first 4 solid (minimum), the last
 * 2 dashed (optional).
 * `errorText` (admin shell, PD-070): a refused PIN, shown under the hint;
 * never the PIN itself.
 */
function PinScreen({
  mode = 'agent',
  pinLength = 0,
  event,
  onKey,
  onSupervisor,
  onCancelSupervisor,
  errorText = null,
}) {
  const { t, dir } = useLang();
  const sup = mode === 'supervisor';
  const bg = sup ? colors.dark : colors.ground;
  const fg = sup ? colors.onDark : colors.ink;
  const muted = sup ? colors.onDark2 : colors.ink2;
  return (
    <ScreenFrame backgroundColor={bg} testID={`pin-screen-${mode}`}>
      <View style={[styles.top, { flexDirection: dir.row }]}>
        <View style={[styles.flex, { alignItems: dir.alignStart }]}>
          <Ltr size={18} color={fg}>
            PakDraw
          </Ltr>
        </View>
        {sup ? (
          <Pressable
            onPress={onCancelSupervisor}
            accessibilityRole="button"
            testID="pin-cancel-supervisor"
            style={styles.link}
          >
            <Txt
              kind="label"
              bold
              color={colors.onDark}
              style={styles.underline}
            >
              {t.cancel}
            </Txt>
          </Pressable>
        ) : (
          <Pressable
            onPress={onSupervisor}
            accessibilityRole="button"
            testID="pin-supervisor"
            style={[styles.link, { flexDirection: dir.row }]}
          >
            <Icon name="person" size={20} color={colors.primary} />
            <Txt
              kind="label"
              bold
              color={colors.primary}
              style={styles.underline}
            >
              {t.supervisor}
            </Txt>
          </Pressable>
        )}
      </View>
      <View style={styles.head}>
        {event && event.name ? (
          <Ltr size={15} lh={1.3} bold={false} color={muted} align="center">
            {event.name}
          </Ltr>
        ) : null}
        <DeviceBadge
          code={event && event.deviceCode}
          color={fg}
          borderColor={muted}
          backgroundColor="transparent"
        />
        <Txt
          kind="h1"
          bold
          color={fg}
          align="center"
          style={styles.title}
          accessibilityRole="header"
        >
          {sup ? t.supPin : t.pinTitle}
        </Txt>
        {sup ? (
          <Txt kind="body" color={muted} align="center">
            {t.pinSupHint}
          </Txt>
        ) : null}
        <View
          style={[styles.dots, { flexDirection: ltrRow() }]}
          accessibilityLabel="PIN"
          testID="pin-dots"
        >
          {[0, 1, 2, 3, 4, 5].map(i => {
            const filled = i < pinLength;
            const solid = i < 4 || filled;
            return (
              <View
                key={i}
                testID={filled ? 'pin-dot-filled' : 'pin-dot-empty'}
                style={[
                  styles.dot,
                  solid ? null : styles.dashed,
                  {
                    backgroundColor: filled ? fg : colors.transparent,
                    borderColor: filled
                      ? fg
                      : sup
                      ? colors.onDark2
                      : i < 4
                      ? colors.ink
                      : colors.muted,
                  },
                ]}
              />
            );
          })}
        </View>
        <Txt kind="small" color={muted} align="center">
          {t.pinHint}
        </Txt>
        {errorText ? (
          <Txt
            kind="body"
            bold
            color={sup ? colors.warning : colors.error}
            align="center"
            accessibilityRole="alert"
            testID="pin-error"
          >
            {errorText}
          </Txt>
        ) : null}
      </View>
      <View style={styles.flex} />
      <NumericKeypad
        onKey={onKey}
        action="ok"
        okReady={pinLength >= 4}
        keyHeight={72}
        testIDPrefix="pin-key"
        style={styles.pad}
      />
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  top: {
    height: 64,
    alignItems: 'center',
    columnGap: 8,
    paddingLeft: 16,
    paddingRight: 8,
  },
  flex: { flex: 1 },
  link: {
    minHeight: 56,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    columnGap: 6,
  },
  underline: { textDecorationLine: 'underline' },
  head: {
    paddingTop: 4,
    paddingHorizontal: 20,
    rowGap: 10,
    alignItems: 'center',
  },
  title: { marginTop: 10 },
  dots: { columnGap: 14, marginTop: 8 },
  dot: { width: 22, height: 22, borderRadius: 11, borderWidth: 2.5 },
  dashed: { borderStyle: 'dashed' },
  pad: { paddingHorizontal: 16, paddingBottom: 20 },
});

export default memo(PinScreen);
