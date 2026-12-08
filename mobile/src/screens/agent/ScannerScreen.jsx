import React, { memo } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useLang } from '../../i18n/LangContext';
import Icon from '../../ui/Icon';
import Ltr from '../../ui/Ltr';
import ScreenFrame from '../../ui/ScreenFrame';
import Txt from '../../ui/Txt';
import { colors } from '../../ui/theme';

/**
 * Screen 3 — Scanner. PLAN §1 targets: T-detect (overlay from native
 * events, <= 10/s) and T-capture (auto-capture, shutter as fallback).
 *
 * The camera area is a dark placeholder until the native preview view
 * exists (PD-033). No image ever reaches JS: the overlay is drawn from
 * phase/guide state only. `simulatedCard` (DEV only) draws the design's
 * fake card; the field build never shows a simulated card.
 */
const ID1_RATIO = 1.586;
const FRAME_TOP = 199;

const GUIDE = {
  whole: { icon: 'frame', key: 'g_whole' },
  closer: { icon: 'frame', key: 'g_closer' },
  still: { icon: 'still', key: 'g_still' },
  glare: { icon: 'glare', key: 'g_glare' },
  got: { icon: 'camera', key: 'g_got' },
};

const SideChip = memo(function SideChip({ n, label, active, testID }) {
  const { dir } = useLang();
  const fg = active ? colors.ink : colors.onDark;
  return (
    <View
      testID={testID}
      style={[
        styles.side,
        {
          flexDirection: dir.row,
          backgroundColor: active ? colors.surface : colors.transparent,
        },
      ]}
    >
      <Ltr size={15} lh={1.3} color={fg}>
        {n}
      </Ltr>
      <Txt kind="small" bold color={fg}>
        {label}
      </Txt>
    </View>
  );
});

const BRACKET = {
  tl: 'bracketTL',
  tr: 'bracketTR',
  bl: 'bracketBL',
  br: 'bracketBR',
};

function Bracket({ corner, color }) {
  return (
    <View
      style={[styles.bracket, styles[BRACKET[corner]], { borderColor: color }]}
    />
  );
}

function SimulatedCard({ side, phase, guide, frameW, frameH, frameLeft }) {
  // Design "cardTf": smaller and tilted while searching, square once found.
  const tf =
    phase === 'search'
      ? guide === 'whole'
        ? [
            { translateX: -10 },
            { translateY: 26 },
            { rotate: '-7deg' },
            { scale: 0.66 },
          ]
        : [
            { translateX: -6 },
            { translateY: 12 },
            { rotate: '-5deg' },
            { scale: 0.82 },
          ]
      : [];
  const cardW = frameW - 16;
  const cardH = cardW / ID1_RATIO;
  const outline =
    phase === 'search'
      ? {
          borderWidth: 3,
          borderStyle: 'dashed',
          borderColor: 'rgba(255,255,255,0.75)',
        }
      : {
          borderWidth: 5,
          borderStyle: 'solid',
          borderColor: phase === 'found' ? colors.found : colors.onDark,
        };
  return (
    <>
      <View style={styles.band} />
      <View
        testID="simulated-card"
        style={[
          styles.card,
          {
            width: cardW,
            height: cardH,
            left: frameLeft + 8,
            top: FRAME_TOP + (frameH - cardH) / 2,
            transform: tf,
          },
        ]}
      >
        {side === 'front' ? (
          <>
            <View style={styles.cardStripe} />
            <View style={styles.cardFrontBody}>
              <View style={styles.cardPhoto} />
              <View style={styles.cardLines}>
                {[0.8, 0.6, 0.72, 0.45].map(w => (
                  <View
                    key={w}
                    style={[styles.cardLine, { width: `${w * 100}%` }]}
                  />
                ))}
                <View style={[styles.cardLine, styles.cardLineDark]} />
              </View>
            </View>
          </>
        ) : (
          <View style={styles.cardBack}>
            <View style={[styles.cardLine, styles.w70]} />
            <View style={[styles.cardLine, styles.w50]} />
            {[0, 1, 2].map(i => (
              <View key={i} style={styles.mrzLine} />
            ))}
          </View>
        )}
      </View>
      <View
        style={[
          styles.detected,
          outline,
          {
            width: frameW - 8,
            height: (frameW - 8) / ID1_RATIO,
            left: frameLeft + 4,
            top: FRAME_TOP + (frameH - (frameW - 8) / ID1_RATIO) / 2,
            transform: tf,
          },
        ]}
      />
    </>
  );
}

function ScannerScreen({
  scan,
  simulatedCard = false,
  onClose,
  onTorch,
  onShutter,
  onManual,
}) {
  const { t, dir } = useLang();
  const { width } = useWindowDimensions();
  const { side, phase, guide, torch } = scan;
  const frameW = Math.max(200, width - 48);
  const frameH = frameW / ID1_RATIO;
  const frameLeft = (width - frameW) / 2;
  const bracket =
    phase === 'search'
      ? 'rgba(255,255,255,0.9)'
      : phase === 'found'
      ? colors.found
      : colors.onDark;
  const capturing = phase === 'capture';
  const g = GUIDE[guide] || GUIDE.whole;
  const onFront = side === 'front';
  return (
    <ScreenFrame backgroundColor={colors.scanner} testID="scanner-screen">
      {/* Camera area placeholder (native preview later, PD-033). */}
      <View style={styles.camera} testID="camera-area">
        {simulatedCard ? (
          <SimulatedCard
            side={side}
            phase={phase}
            guide={guide}
            frameW={frameW}
            frameH={frameH}
            frameLeft={frameLeft}
          />
        ) : null}
        {capturing ? <View style={styles.flash} /> : null}
      </View>
      <View style={[styles.top, { flexDirection: dir.row }]}>
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t.close}
          testID="scanner-close"
          style={[styles.squareBtn, { backgroundColor: colors.scannerButton }]}
        >
          <Icon name="close" size={26} color={colors.onDark} />
        </Pressable>
        <View style={[styles.sides, { flexDirection: dir.row }]}>
          <SideChip
            n="1"
            label={t.front}
            active={onFront}
            testID="side-front"
          />
          <SideChip n="2" label={t.back} active={!onFront} testID="side-back" />
        </View>
        <Pressable
          onPress={onTorch}
          accessibilityRole="button"
          accessibilityLabel={t.torch}
          accessibilityState={{ selected: torch }}
          testID="scanner-torch"
          style={[
            styles.squareBtn,
            { backgroundColor: torch ? colors.found : colors.scannerButton },
          ]}
        >
          <Icon
            name="torch"
            size={24}
            color={torch ? colors.onWarning : colors.onDark}
          />
          <Ltr
            size={11}
            lh={1.1}
            color={torch ? colors.onWarning : colors.onDark}
          >
            {torch ? t.on : t.off}
          </Ltr>
        </Pressable>
      </View>
      {/* ID-1 frame (1.586:1) with corner brackets. */}
      <View
        pointerEvents="none"
        testID="id1-frame"
        style={[
          styles.frame,
          { left: frameLeft, width: frameW, height: frameH },
        ]}
      >
        <Bracket corner="tl" color={bracket} />
        <Bracket corner="tr" color={bracket} />
        <Bracket corner="bl" color={bracket} />
        <Bracket corner="br" color={bracket} />
        {capturing ? <View style={styles.captureRing} /> : null}
      </View>
      {phase === 'found' ? (
        <View
          style={[styles.foundWrap, { top: FRAME_TOP - 49 }]}
          testID="card-found"
        >
          <View style={[styles.found, { flexDirection: dir.row }]}>
            <Icon name="frame" size={18} color={colors.onWarning} />
            <Txt kind="small" bold color={colors.onWarning}>
              {t.cardFound}
            </Txt>
          </View>
        </View>
      ) : null}
      <View style={[styles.guideWrap, { top: FRAME_TOP + frameH + 34 }]}>
        <View
          accessibilityLiveRegion="polite"
          testID={`guide-${guide}`}
          style={[
            styles.guide,
            {
              flexDirection: dir.row,
              backgroundColor: capturing ? colors.surface : colors.scanner,
            },
          ]}
        >
          <Icon
            name={g.icon}
            size={26}
            color={capturing ? colors.ink : colors.onDark}
          />
          <Txt
            kind="btn"
            size={22}
            bold
            color={capturing ? colors.ink : colors.onDark}
          >
            {t[g.key]}
          </Txt>
        </View>
      </View>
      <View style={styles.flex} />
      <View style={styles.bottom}>
        <View style={[styles.controls, { flexDirection: dir.row }]}>
          <Pressable
            onPress={onManual}
            accessibilityRole="button"
            testID="scanner-manual"
            style={styles.third}
          >
            <Icon name="hash" size={24} color={colors.onDark} />
            <Txt
              kind="small"
              bold
              color={colors.onDark}
              align="center"
              style={styles.underline}
            >
              {t.enterManually}
            </Txt>
          </Pressable>
          <View style={styles.third}>
            <Pressable
              onPress={onShutter}
              accessibilityRole="button"
              accessibilityLabel={t.capture}
              testID="scanner-shutter"
              style={styles.shutter}
            >
              <View style={styles.shutterInner} />
            </Pressable>
          </View>
          <View style={styles.third} />
        </View>
        <Txt kind="small" color={colors.onDark2} align="center">
          {t.autoCap}
        </Txt>
      </View>
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  camera: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: 600,
    backgroundColor: colors.cameraArea,
    overflow: 'hidden',
  },
  band: {
    position: 'absolute',
    left: -40,
    right: -40,
    top: 140,
    height: 360,
    backgroundColor: colors.cameraBand,
    transform: [{ rotate: '-3deg' }],
  },
  card: {
    position: 'absolute',
    borderRadius: 12,
    backgroundColor: '#D8DCD4',
    overflow: 'hidden',
  },
  cardStripe: { height: 22, backgroundColor: '#A8B6A0' },
  cardFrontBody: { flexDirection: 'row', columnGap: 14, padding: 14 },
  cardPhoto: {
    width: 70,
    height: 88,
    borderRadius: 6,
    backgroundColor: '#B4BAB1',
  },
  cardLines: { flex: 1, rowGap: 9, paddingTop: 4 },
  cardLine: { height: 9, borderRadius: 3, backgroundColor: '#9AA197' },
  cardLineDark: { height: 12, width: '90%', backgroundColor: '#7E867C' },
  cardBack: { padding: 16, rowGap: 9 },
  mrzLine: {
    height: 7,
    borderTopWidth: 7,
    borderStyle: 'dotted',
    borderColor: '#6F776D',
  },
  detected: { position: 'absolute', borderRadius: 14 },
  flash: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(255,255,255,0.28)',
  },
  top: {
    height: 72,
    alignItems: 'center',
    columnGap: 8,
    paddingHorizontal: 8,
    zIndex: 3,
  },
  squareBtn: {
    width: 56,
    height: 56,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sides: { flex: 1, justifyContent: 'center', columnGap: 6 },
  side: {
    alignItems: 'center',
    columnGap: 6,
    height: 40,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: colors.onDark,
  },
  frame: { position: 'absolute', top: FRAME_TOP, zIndex: 2 },
  bracket: { position: 'absolute', width: 34, height: 34 },
  bracketTL: {
    top: 0,
    left: 0,
    borderTopWidth: 5,
    borderLeftWidth: 5,
    borderTopLeftRadius: 14,
  },
  bracketTR: {
    top: 0,
    right: 0,
    borderTopWidth: 5,
    borderRightWidth: 5,
    borderTopRightRadius: 14,
  },
  bracketBL: {
    bottom: 0,
    left: 0,
    borderBottomWidth: 5,
    borderLeftWidth: 5,
    borderBottomLeftRadius: 14,
  },
  bracketBR: {
    bottom: 0,
    right: 0,
    borderBottomWidth: 5,
    borderRightWidth: 5,
    borderBottomRightRadius: 14,
  },
  w70: { width: '70%' },
  w50: { width: '50%' },
  captureRing: {
    position: 'absolute',
    top: -14,
    left: -14,
    right: -14,
    bottom: -14,
    borderRadius: 22,
    borderWidth: 4,
    borderColor: 'rgba(255,255,255,0.7)',
  },
  foundWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 3,
  },
  found: {
    alignItems: 'center',
    columnGap: 6,
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: colors.found,
  },
  guideWrap: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
    zIndex: 3,
  },
  guide: {
    alignItems: 'center',
    columnGap: 10,
    minHeight: 60,
    paddingVertical: 8,
    paddingHorizontal: 20,
    borderRadius: 16,
  },
  bottom: {
    height: 200,
    backgroundColor: colors.scanner,
    justifyContent: 'center',
    rowGap: 10,
    paddingHorizontal: 16,
    zIndex: 3,
  },
  controls: { alignItems: 'center' },
  third: {
    flex: 1,
    minHeight: 56,
    alignItems: 'center',
    justifyContent: 'center',
    rowGap: 2,
  },
  underline: { textDecorationLine: 'underline' },
  shutter: {
    width: 88,
    height: 88,
    borderRadius: 44,
    borderWidth: 5,
    borderColor: colors.onDark,
    padding: 5,
  },
  shutterInner: { flex: 1, borderRadius: 40, backgroundColor: colors.onDark },
});

export default memo(ScannerScreen);
