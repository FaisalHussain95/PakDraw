import React, { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useLang } from '../i18n/LangContext';
import Icon from './Icon';
import Txt from './Txt';
import { colors, radii, touch } from './theme';

/**
 * PD-037 — Buttons of the component sheet.
 *
 * Variants: primary (filled blue), secondary (white, blue outline), link
 * (underlined text, 56 dp target), onDark (white fill on dark screens),
 * onDarkOutline / onPrimaryOutline (white outline). A disabled button is
 * grey with a dashed outline and a lock icon: never colour alone, and the
 * screen shows the reason next to it.
 *
 * Sizes (min height): 'start' 80, 'lg' 72, 'md' 64, 'sm' 56.
 */
const VARIANTS = {
  primary: { bg: colors.primary, fg: colors.onPrimary, bd: null },
  secondary: { bg: colors.surface, fg: colors.primary, bd: colors.primary },
  link: { bg: 'transparent', fg: colors.primary, bd: null },
  onDark: { bg: colors.onDark, fg: colors.dark, bd: null },
  onDarkOutline: { bg: 'transparent', fg: colors.onDark, bd: colors.onDark },
  onPrimary: { bg: colors.onPrimary, fg: colors.primary, bd: null },
  disabled: { bg: colors.disabled, fg: colors.onDisabled, bd: colors.outline },
};

const HEIGHTS = {
  start: touch.start,
  lg: touch.primary,
  md: touch.key,
  sm: touch.secondary,
};

function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'lg',
  fontSize,
  kind,
  icon,
  iconAfter,
  iconSize,
  disabled = false,
  color,
  radius,
  flex,
  testID,
  accessibilityLabel,
  style,
}) {
  const { dir } = useLang();
  const v = VARIANTS[disabled ? 'disabled' : variant] || VARIANTS.primary;
  const fg = color || v.fg;
  const height = HEIGHTS[size] || touch.primary;
  const big = size === 'lg' || size === 'start';
  const textKind = kind || (big ? 'btn' : 'body');
  const textSize =
    fontSize || (size === 'start' ? 26 : size === 'lg' ? 24 : undefined);
  const iSize = iconSize || (big ? 28 : 22);
  const isLink = variant === 'link' && !disabled;
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      style={({ pressed }) => [
        styles.base,
        {
          minHeight: height,
          flexDirection: dir.row,
          backgroundColor: v.bg,
          borderRadius:
            radius !== undefined
              ? radius
              : big
              ? radii.button
              : isLink
              ? 0
              : radii.key,
        },
        v.bd
          ? {
              borderWidth: 2,
              borderColor: v.bd,
              borderStyle: disabled ? 'dashed' : 'solid',
            }
          : null,
        flex ? { flex } : null,
        pressed && !disabled ? styles.pressed : null,
        style,
      ]}
    >
      {disabled ? <Icon name="lock" size={iSize - 2} color={fg} /> : null}
      {!disabled && icon ? (
        <Icon name={icon} size={iSize} color={fg} rtl={dir.rtl} />
      ) : null}
      <View style={styles.labelBox}>
        <Txt
          kind={textKind}
          size={textSize}
          bold
          color={fg}
          align="center"
          style={isLink ? styles.underline : null}
        >
          {label}
        </Txt>
      </View>
      {iconAfter ? (
        <Icon name={iconAfter} size={iSize - 2} color={fg} rtl={dir.rtl} />
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    columnGap: 12,
  },
  labelBox: { flexShrink: 1 },
  underline: { textDecorationLine: 'underline' },
  pressed: { opacity: 0.85 },
});

export default memo(Button);
