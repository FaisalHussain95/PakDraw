import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLang } from '../../i18n/LangContext';
import Button from '../../ui/Button';
import Icon from '../../ui/Icon';
import Ltr from '../../ui/Ltr';
import ScreenFrame from '../../ui/ScreenFrame';
import Txt from '../../ui/Txt';
import { colors } from '../../ui/theme';

/**
 * Screen 4 — Turn the card over (cards with an MRZ on the back, e.g. NICOP).
 * PLAN §1 target: T-reg (one tap to continue, back scan reuses the warm
 * camera). "Skip back" confirms with the front fields only.
 */
function FlipScreen({ onScanBack, onSkipBack }) {
  const { t, dir } = useLang();
  return (
    <ScreenFrame style={styles.body} testID="flip-screen">
      <View style={[styles.sides, { flexDirection: dir.row }]}>
        <View
          style={[styles.side, styles.sideDone, { flexDirection: dir.row }]}
        >
          <Ltr size={15} lh={1.3} color={colors.ink2}>
            1
          </Ltr>
          <Txt kind="small" bold color={colors.ink2}>
            {`${t.front} · ${t.s_done}`}
          </Txt>
        </View>
        <View style={[styles.side, styles.sideNow, { flexDirection: dir.row }]}>
          <Ltr size={15} lh={1.3} color={colors.onDark}>
            2
          </Ltr>
          <Txt kind="small" bold color={colors.onDark}>
            {t.back}
          </Txt>
        </View>
      </View>
      <View style={styles.art} importantForAccessibility="no-hide-descendants">
        <View style={styles.cardFront}>
          <View style={styles.frontStripe} />
          <View style={styles.frontRow}>
            <View style={styles.frontPhoto} />
            <View style={styles.frontLines}>
              <View style={[styles.line, styles.w80]} />
              <View style={[styles.line, styles.w60]} />
              <View style={[styles.line, styles.w70]} />
            </View>
          </View>
        </View>
        <View style={styles.cardBack}>
          {[0, 1, 2].map(i => (
            <View key={i} style={styles.mrz} />
          ))}
        </View>
        <View
          style={[styles.arrow, dir.rtl ? styles.arrowRtl : styles.arrowLtr]}
        >
          <Icon
            name="curveArrow"
            size={110}
            color={colors.primary}
            rtl={dir.rtl}
          />
        </View>
      </View>
      <View style={styles.text}>
        <Txt kind="h1" size={30} bold align="center" accessibilityRole="header">
          {t.flipTitle}
        </Txt>
        <Txt kind="body" color={colors.ink2} align="center">
          {t.flipBody}
        </Txt>
      </View>
      <View style={styles.flex} />
      <Button
        label={t.scanBack}
        onPress={onScanBack}
        icon="flip"
        testID="flip-scan-back"
      />
      <Button
        label={t.skipBack}
        onPress={onSkipBack}
        variant="secondary"
        size="sm"
        testID="flip-skip-back"
      />
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  body: {
    paddingTop: 24,
    paddingHorizontal: 20,
    paddingBottom: 20,
    rowGap: 16,
  },
  flex: { flex: 1 },
  sides: { justifyContent: 'center', columnGap: 6 },
  side: {
    alignItems: 'center',
    columnGap: 6,
    height: 40,
    paddingHorizontal: 12,
    borderRadius: 999,
  },
  sideDone: {
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.outline,
  },
  sideNow: { backgroundColor: colors.ink },
  art: { height: 280, marginTop: 8 },
  cardFront: {
    position: 'absolute',
    left: 30,
    top: 30,
    width: 170,
    height: 107,
    borderRadius: 10,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.outline,
    transform: [{ rotate: '-8deg' }],
    overflow: 'hidden',
  },
  frontStripe: { height: 14, backgroundColor: '#C9D2C3' },
  frontRow: { flexDirection: 'row', columnGap: 8, padding: 8 },
  frontPhoto: {
    width: 38,
    height: 50,
    borderRadius: 4,
    backgroundColor: colors.line,
  },
  frontLines: { flex: 1, rowGap: 6 },
  line: { height: 6, backgroundColor: colors.line },
  w80: { width: '80%' },
  w60: { width: '60%' },
  w70: { width: '70%' },
  cardBack: {
    position: 'absolute',
    right: 24,
    top: 140,
    width: 170,
    height: 107,
    borderRadius: 10,
    backgroundColor: colors.surface,
    borderWidth: 3,
    borderColor: colors.primary,
    transform: [{ rotate: '6deg' }],
    padding: 12,
    rowGap: 6,
    justifyContent: 'flex-end',
  },
  mrz: {
    height: 5,
    borderTopWidth: 5,
    borderStyle: 'dotted',
    borderColor: colors.ink2,
  },
  arrow: { position: 'absolute', top: 10 },
  arrowLtr: { left: 190 },
  arrowRtl: { right: 190 },
  text: { rowGap: 8 },
});

export default memo(FlipScreen);
