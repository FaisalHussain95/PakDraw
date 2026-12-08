import React, { memo } from 'react';
import { StyleSheet, Text } from 'react-native';
import { useLang } from '../i18n/LangContext';
import { colors, fonts, lineHeight } from './theme';

/**
 * PD-039 — Text in the active language. Picks the font (Atkinson for EN,
 * Nastaliq for UR), the size and line height from the type scale (`kind`),
 * and the reading direction and start alignment. Never use it for numbers,
 * IDs, dates or device codes: those go in <Ltr>.
 *
 * `size` overrides the scale size but keeps the kind's line-height ratio
 * (the design does this for buttons: 26 sp with the button line height).
 */
function Txt({
  kind = 'body',
  size,
  bold = false,
  color = colors.ink,
  align,
  style,
  children,
  ...rest
}) {
  const { fz, dir } = useLang();
  const rtl = dir.rtl;
  const scale = fz[kind] || fz.body;
  const fontSize = size || scale.size;
  const fontFamily = rtl
    ? bold
      ? fonts.urduBold
      : fonts.urdu
    : bold
    ? fonts.latinBold
    : fonts.latin;
  const textAlign =
    align === 'center'
      ? styles.center
      : { textAlign: align === 'end' ? dir.textEnd : dir.textStart };
  return (
    <Text
      {...rest}
      style={[
        {
          fontFamily,
          fontSize,
          lineHeight: lineHeight(fontSize, scale.lh),
          color,
          writingDirection: dir.writingDirection,
        },
        textAlign,
        // Urdu bold: variable font, weight requested explicitly.
        rtl && bold ? styles.urduBold : null,
        style,
      ]}
    >
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: 'center' },
  urduBold: { fontWeight: '700' },
});

export default memo(Txt);
