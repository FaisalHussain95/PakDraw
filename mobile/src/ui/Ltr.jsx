import React, { memo } from 'react';
import { StyleSheet, Text } from 'react-native';
import { colors, fonts, lineHeight } from './theme';

/**
 * PD-039 — Numbers, IDs, ticket numbers, device codes and dates. Always LTR
 * and in the Latin font, also inside Urdu UI (CLAUDE.md invariant "numbers
 * are rendered LTR"). Bold and tabular by default.
 */
function Ltr({
  size = 18,
  lh = 1.25,
  bold = true,
  color = colors.ink,
  align,
  style,
  children,
  ...rest
}) {
  return (
    <Text
      {...rest}
      style={[
        {
          fontFamily: bold ? fonts.latinBold : fonts.latin,
          fontSize: size,
          lineHeight: lineHeight(size, lh),
          color,
        },
        styles.ltr,
        align ? { textAlign: align } : null,
        style,
      ]}
    >
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  ltr: { writingDirection: 'ltr', fontVariant: ['tabular-nums'] },
});

export default memo(Ltr);
