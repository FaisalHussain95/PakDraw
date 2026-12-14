import React, { memo, useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ltrRow, useLang } from '../../i18n/LangContext';
import DeviceBadge from '../../ui/DeviceBadge';
import Icon from '../../ui/Icon';
import Ltr from '../../ui/Ltr';
import NumericKeypad from '../../ui/NumericKeypad';
import ScreenFrame from '../../ui/ScreenFrame';
import Tpl from '../../ui/Tpl';
import Txt from '../../ui/Txt';
import { colors } from '../../ui/theme';

/**
 * Screen 1 — PIN pad (PD-063, PD-070): agent unlock, the dark supervisor
 * variant, and the light admin variant. Also used to type a new PIN.
 * The screen receives only the number of digits typed, never the PIN.
 * In-app keypad, always LTR. 6 dots: the first 4 solid (minimum), the last
 * 2 dashed (optional).
 *
 *  - `title` / `hint`: override the default texts of the mode.
 *  - `errorText`: a refused PIN or a failed PIN change, under the hint;
 *    never the PIN itself, never a code.
 *  - `wait` ({ sec, template }): the native backoff (`retryAfterSec`),
 *    counted down here once per second; OK is ignored until it ends. A new
 *    `wait` object restarts the count.
 *  - `notice`: an info line (e.g. "PIN saved").
 *  - `onCancel` shows Cancel at the top end, else `onSupervisor` shows the
 *    Supervisor link (agent unlock only).
 *  - `extraAction` ({ label, onPress, testID }): one more link under the
 *    hint (DEV admin shell: "Admin home" from the A01 PIN screen).
 *  - `testID`: overrides `pin-screen-<mode>` (admin lock, new-PIN entry).
 */
function PinScreen({
  mode = 'agent',
  pinLength = 0,
  event,
  onKey,
  onSupervisor,
  onCancel,
  title = null,
  hint = null,
  errorText = null,
  wait = null,
  notice = null,
  extraAction = null,
  testID = null,
}) {
  const { t, dir } = useLang();
  const sup = mode === 'supervisor';
  const [left, setLeft] = useState(wait ? wait.sec : 0);
  useEffect(() => {
    setLeft(wait ? wait.sec : 0);
  }, [wait]);
  useEffect(() => {
    if (left <= 0) {
      return undefined;
    }
    const timer = setTimeout(() => setLeft(n => n - 1), 1000);
    return () => clearTimeout(timer);
  }, [left]);
  const waiting = left > 0;
  const onPadKey = useCallback(
    key => {
      if (!(waiting && key === 'ok')) {
        onKey(key);
      }
    },
    [waiting, onKey],
  );
  const defaultTitle = sup ? t.supPin : t.pinTitle;
  const defaultHint = sup ? t.pinSupHint : null;
  const hintText = hint || defaultHint;
  const bg = sup ? colors.dark : colors.ground;
  const fg = sup ? colors.onDark : colors.ink;
  const muted = sup ? colors.onDark2 : colors.ink2;
  return (
    <ScreenFrame backgroundColor={bg} testID={testID || `pin-screen-${mode}`}>
      <View style={[styles.top, { flexDirection: dir.row }]}>
        <View style={[styles.flex, { alignItems: dir.alignStart }]}>
          <Ltr size={18} color={fg}>
            PakDraw
          </Ltr>
        </View>
        {onCancel ? (
          <Pressable
            onPress={onCancel}
            accessibilityRole="button"
            testID="pin-cancel-supervisor"
            style={styles.link}
          >
            <Txt
              kind="label"
              bold
              color={sup ? colors.onDark : colors.primary}
              style={styles.underline}
            >
              {t.cancel}
            </Txt>
          </Pressable>
        ) : onSupervisor ? (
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
        ) : null}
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
          {title || defaultTitle}
        </Txt>
        {hintText ? (
          <Txt kind="body" color={muted} align="center" testID="pin-hint">
            {hintText}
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
        {notice && !errorText && !waiting ? (
          <Txt
            kind="body"
            bold
            color={sup ? colors.onDark : colors.primary}
            align="center"
            testID="pin-notice"
          >
            {notice}
          </Txt>
        ) : null}
        {waiting ? (
          <Txt
            kind="body"
            bold
            color={sup ? colors.warning : colors.error}
            align="center"
            accessibilityRole="alert"
            testID="pin-wait"
          >
            <Tpl template={wait.template} n={left} testID="pin-wait-sec" />
          </Txt>
        ) : null}
        {errorText && !waiting ? (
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
      {extraAction ? (
        <Pressable
          onPress={extraAction.onPress}
          accessibilityRole="button"
          testID={extraAction.testID}
          style={styles.extra}
        >
          <Txt
            kind="label"
            bold
            color={sup ? colors.onDark : colors.primary}
            align="center"
            style={styles.underline}
          >
            {extraAction.label}
          </Txt>
        </Pressable>
      ) : null}
      <View style={styles.flex} />
      <NumericKeypad
        onKey={onPadKey}
        action="ok"
        okReady={pinLength >= 4 && !waiting}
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
  extra: { minHeight: 56, justifyContent: 'center', alignSelf: 'center' },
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
