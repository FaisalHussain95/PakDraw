import React, { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useLang } from '../i18n/LangContext';
import Icon from './Icon';
import Ltr from './Ltr';
import Txt from './Txt';
import { colors } from './theme';

/**
 * PD-037 / PD-020 — Full-width banner at the top of the start screen.
 *  - info: "Last registration saved — ticket #0427" (`ticket` LTR suffix)
 *  - warning: "Last registration NOT saved", or the reset notice with a
 *    title and a 56 dp close button (only the button dismisses it, so a
 *    stray tap cannot hide it unread).
 *  - error: locked states.
 */
const LOOK = {
  info: {
    bg: colors.info,
    fg: colors.onInfo,
    border: { borderBottomWidth: 1, borderBottomColor: colors.infoBorder },
    icon: 'info',
    role: undefined,
  },
  warning: {
    bg: colors.warning,
    fg: colors.onWarning,
    border: { borderBottomWidth: 2, borderBottomColor: colors.warningBorder },
    icon: 'warning',
    role: 'alert',
  },
  error: {
    bg: colors.error,
    fg: colors.onError,
    border: null,
    icon: 'warning',
    role: 'alert',
  },
};

function Banner({
  variant = 'info',
  title,
  text,
  ticket,
  onDismiss,
  dismissLabel,
  testID,
}) {
  const { dir } = useLang();
  const look = LOOK[variant] || LOOK.info;
  const dismissable = typeof onDismiss === 'function';
  return (
    <View
      testID={testID}
      accessibilityRole={look.role}
      accessibilityLiveRegion="polite"
      style={[
        styles.banner,
        { backgroundColor: look.bg, flexDirection: dir.row },
        look.border,
        dismissable
          ? [styles.withClose, dir.rtl ? styles.closeLeft : styles.closeRight]
          : styles.plain,
        title ? styles.top : styles.center,
      ]}
    >
      <Icon
        name={look.icon}
        size={title ? 28 : 24}
        color={look.fg}
        style={title ? styles.iconTop : null}
      />
      <View style={styles.body}>
        {title ? (
          <Txt kind="body" bold color={look.fg}>
            {title}
          </Txt>
        ) : null}
        <View style={[styles.textLine, { flexDirection: dir.row }]}>
          <View style={styles.shrink}>
            <Txt
              kind="body"
              bold
              color={look.fg}
              testID={testID && `${testID}-text`}
            >
              {text}
            </Txt>
          </View>
          {ticket ? (
            <Ltr
              size={18}
              color={look.fg}
              testID={testID && `${testID}-ticket`}
            >
              {ticket}
            </Ltr>
          ) : null}
        </View>
      </View>
      {dismissable ? (
        <Pressable
          onPress={onDismiss}
          accessibilityRole="button"
          accessibilityLabel={dismissLabel}
          testID={testID && `${testID}-close`}
          style={styles.close}
        >
          <Icon name="close" size={28} color={look.fg} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { columnGap: 10, minHeight: 56 },
  plain: { paddingVertical: 12, paddingHorizontal: 16 },
  withClose: { paddingVertical: 12 },
  // Physical sides: the close button sits at the reading end.
  closeRight: { paddingLeft: 16, paddingRight: 4 },
  closeLeft: { paddingLeft: 4, paddingRight: 16 },
  top: { alignItems: 'flex-start' },
  center: { alignItems: 'center' },
  iconTop: { marginTop: 2 },
  body: { flex: 1, rowGap: 2 },
  textLine: { flexWrap: 'wrap', alignItems: 'baseline', columnGap: 6 },
  shrink: { flexShrink: 1 },
  close: {
    width: 56,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default memo(Banner);
