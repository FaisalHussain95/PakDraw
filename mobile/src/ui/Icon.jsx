import React, { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors } from './theme';

/**
 * PD-037 — Icons without a new dependency (no react-native-svg yet).
 *
 * ICONS is the single name -> rendering table. Swap an entry for an SVG
 * later without touching any screen. Two kinds:
 *  - `glyph`: a monochrome text symbol (system font). U+FE0E asks for the
 *    text presentation so Android does not draw a colour emoji.
 *  - `draw`: a small shape built from Views, for symbols with no safe glyph.
 * `flip: true` mirrors the icon in RTL (arrows, chevrons).
 */
const TEXT = '\uFE0E';

export const ICONS = Object.freeze({
  close: { glyph: '\u2715' }, // ✕
  arrowNext: { glyph: '\u2192', flip: true }, // →
  chevronBack: { glyph: '\u2039', flip: true, scale: 1.4 }, // ‹
  chevronUp: { glyph: '\u25B2', scale: 0.75 }, // ▲
  chevronDown: { glyph: '\u25BC', scale: 0.75 }, // ▼
  backspace: { glyph: '\u232B' }, // ⌫
  warning: { glyph: '\u26A0' + TEXT }, // ⚠
  info: { glyph: '\u24D8' }, // ⓘ
  hash: { glyph: '#', bold: true },
  frame: { glyph: '\u26F6' + TEXT }, // ⛶ move / whole card / card found
  still: { glyph: '\u25CE' }, // ◎
  glare: { glyph: '\u263C' + TEXT }, // ☼
  torch: { glyph: '\u03DF' }, // ϟ
  flip: { glyph: '\u21BB' }, // ↻
  curveArrow: { glyph: '\u21B7', flip: true }, // turn the card over
  duplicate: { glyph: '\u29C9' }, // ⧉
  refuse: { glyph: '\u2298' }, // ⊘
  calendar: { glyph: '\u25A6' }, // ▦
  calendarX: { glyph: '\u22A0' }, // ⊠
  ticket: { glyph: '\u25AD' }, // ▭
  clock: { glyph: '\u25F7' }, // ◷
  print: { glyph: '\u2399' }, // ⎙
  edit: { glyph: '\u270E' + TEXT }, // ✎
  phone: { glyph: '\u2706' + TEXT }, // ✆
  tick: { glyph: '\u2713', bold: true }, // ✓
  // Confidence chips
  chipRead: { glyph: '\u229F' }, // ⊟
  chipMatch: { glyph: '\u29C9' }, // ⧉
  chipCheck: { glyph: '\u26A0' + TEXT }, // ⚠
  chipMissing: { glyph: '\u2295' }, // ⊕
  chipFixed: { glyph: '\u21C4' }, // ⇄
  chipEdited: { glyph: '\u270E' + TEXT }, // ✎
  // Drawn
  lock: { draw: 'lock' },
  device: { draw: 'device' },
  person: { draw: 'person' },
  camera: { draw: 'camera' },
  radioOn: { draw: 'radioOn' },
  radioOff: { draw: 'radioOff' },
});

/** Shapes on the design's 24-unit grid, scaled to `size`. */
function drawnStyles(kind, size, color) {
  const u = size / 24;
  const stroke = Math.max(1.5, 2.2 * u);
  const line = { borderWidth: stroke, borderColor: color };
  switch (kind) {
    case 'lock':
      return [
        {
          ...line,
          marginTop: 3 * u,
          width: 8 * u + stroke,
          height: 9 * u,
          borderBottomWidth: 0,
          borderTopLeftRadius: 4 * u + stroke,
          borderTopRightRadius: 4 * u + stroke,
        },
        {
          width: 14 * u,
          height: 10 * u,
          borderRadius: 2 * u,
          backgroundColor: color,
        },
      ];
    case 'device':
      return [
        {
          ...line,
          marginTop: 3 * u,
          width: 10 * u + stroke,
          height: 18 * u,
          borderRadius: 2 * u,
          paddingBottom: 1.5 * u,
        },
        { width: 2 * u, height: stroke, backgroundColor: color },
      ];
    case 'person':
      return [
        {
          ...line,
          marginTop: 4 * u - stroke / 2,
          width: 8 * u,
          height: 8 * u,
          borderRadius: 4 * u,
        },
        {
          ...line,
          marginTop: 2 * u,
          width: 16 * u,
          height: 7 * u,
          borderBottomWidth: 0,
          borderTopLeftRadius: 8 * u,
          borderTopRightRadius: 8 * u,
        },
      ];
    case 'camera':
      return [
        {
          marginTop: 4 * u,
          width: 6 * u,
          height: 2.5 * u,
          backgroundColor: color,
          borderTopLeftRadius: u,
          borderTopRightRadius: u,
        },
        { ...line, width: 18 * u, height: 13 * u, borderRadius: 2 * u },
        { ...line, width: 7 * u, height: 7 * u, borderRadius: 3.5 * u },
      ];
    default: {
      // radioOn / radioOff
      const ring = {
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: Math.max(2, 2.4 * u),
        borderColor: color,
      };
      const dot = {
        width: size * 0.4,
        height: size * 0.4,
        borderRadius: size * 0.2,
        backgroundColor: color,
      };
      return [ring, dot];
    }
  }
}

function Drawn({ kind, size, color }) {
  const [a, b, c] = drawnStyles(kind, size, color);
  const box = { width: size, height: size };
  if (kind === 'radioOn' || kind === 'radioOff') {
    return (
      <View style={[styles.centered, a]}>
        {kind === 'radioOn' ? <View style={b} /> : null}
      </View>
    );
  }
  if (kind === 'device') {
    return (
      <View style={[styles.column, box]}>
        <View style={[styles.deviceBody, a]}>
          <View style={b} />
        </View>
      </View>
    );
  }
  if (kind === 'camera') {
    return (
      <View style={[styles.column, box]}>
        <View style={a} />
        <View style={[styles.centered, b]}>
          <View style={c} />
        </View>
      </View>
    );
  }
  return (
    <View style={[styles.column, box]}>
      <View style={a} />
      <View style={b} />
    </View>
  );
}

/**
 * @param {{ name: keyof ICONS, size?: number, color?: string,
 *           rtl?: boolean, style?: object }} props
 */
function Icon({ name, size = 24, color = colors.ink, rtl = false, style }) {
  const def = ICONS[name];
  if (!def) {
    return null;
  }
  const flip = def.flip && rtl ? styles.flip : null;
  if (def.draw) {
    return (
      <View
        style={[styles.box, { width: size, height: size }, flip, style]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        testID={`icon-${name}`}
      >
        <Drawn kind={def.draw} size={size} color={color} />
      </View>
    );
  }
  const glyphSize = Math.round(size * (def.scale || 1) * 0.92);
  return (
    <View
      style={[styles.box, { width: size, height: size }, flip, style]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID={`icon-${name}`}
    >
      <Text
        allowFontScaling={false}
        style={[
          styles.glyph,
          def.bold ? styles.bold : null,
          {
            fontSize: glyphSize,
            lineHeight: Math.round(glyphSize * 1.15),
            color,
          },
        ]}
      >
        {def.glyph}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center' },
  flip: { transform: [{ scaleX: -1 }] },
  centered: { alignItems: 'center', justifyContent: 'center' },
  column: { alignItems: 'center' },
  deviceBody: { alignItems: 'center', justifyContent: 'flex-end' },
  glyph: { textAlign: 'center', includeFontPadding: false, fontWeight: '400' },
  bold: { fontWeight: '700' },
});

export default memo(Icon);
