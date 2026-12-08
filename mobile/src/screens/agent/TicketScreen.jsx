import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLang } from '../../i18n/LangContext';
import Button from '../../ui/Button';
import Icon from '../../ui/Icon';
import Ltr from '../../ui/Ltr';
import ScreenFrame from '../../ui/ScreenFrame';
import TicketNumber from '../../ui/TicketNumber';
import Txt from '../../ui/Txt';
import { colors } from '../../ui/theme';

/**
 * Screen 8 — Ticket + queue mode. PLAN §1 target: T-reg (the scanner
 * reopens by itself after the countdown, camera kept warm). Shows the
 * ticket number only: no name, ID or date.
 */
const DASHES = Array.from({ length: 40 }, (_, i) => i);

function TicketScreen({
  ticket,
  countdown,
  total = 2,
  event,
  onNext,
  onPrint,
}) {
  const { t, dir } = useLang();
  const pct = Math.round((countdown / total) * 100);
  const footer = [event && event.name, event && event.deviceCode]
    .filter(Boolean)
    .join(' · ');
  return (
    <ScreenFrame
      backgroundColor={colors.primary}
      style={styles.body}
      testID="ticket-screen"
    >
      <View
        style={[styles.status, { flexDirection: dir.row }]}
        accessibilityLiveRegion="polite"
      >
        <Icon name="ticket" size={30} color={colors.onPrimary} />
        <Txt kind="h1" size={26} bold color={colors.onPrimary}>
          {t.regd}
        </Txt>
      </View>
      <View style={styles.ticket}>
        <View style={[styles.notch, styles.notchLeft]} />
        <View style={[styles.notch, styles.notchRight]} />
        <Txt kind="body" bold color={colors.ink2}>
          {t.ticketWord}
        </Txt>
        <TicketNumber number={ticket} testID="ticket-number" />
        <View style={styles.rule}>
          {DASHES.map(i => (
            <View key={i} style={styles.dash} />
          ))}
        </View>
        {footer ? (
          <Ltr
            size={16}
            lh={1.3}
            bold={false}
            color={colors.ink2}
            testID="ticket-footer"
          >
            {footer}
          </Ltr>
        ) : null}
      </View>
      <Txt kind="body" bold color={colors.onPrimary} align="center">
        {t.showNum}
      </Txt>
      <View style={styles.flex} />
      <View style={styles.countdown}>
        <View style={[styles.countRow, { flexDirection: dir.row }]}>
          <View style={[styles.countLabel, { flexDirection: dir.row }]}>
            <Icon name="clock" size={22} color={colors.onPrimary} />
            <Txt kind="body" bold color={colors.onPrimary}>
              {t.nextIn}
            </Txt>
          </View>
          <Ltr
            size={32}
            lh={1}
            color={colors.onPrimary}
            testID="ticket-countdown"
          >
            {String(countdown)}
          </Ltr>
        </View>
        <View style={styles.track}>
          <View
            style={[
              styles.fill,
              { width: `${pct}%`, alignSelf: dir.alignStart },
            ]}
          />
        </View>
      </View>
      <View style={[styles.buttons, { flexDirection: dir.row }]}>
        <Button
          label={t.print}
          onPress={onPrint}
          variant="onDarkOutline"
          size="md"
          kind="label"
          icon="print"
          flex={1}
          radius={14}
          testID="ticket-print"
        />
        <Button
          label={t.next}
          onPress={onNext}
          variant="onPrimary"
          size="md"
          kind="btn"
          fontSize={22}
          iconAfter="arrowNext"
          flex={1.3}
          radius={14}
          testID="ticket-next"
        />
      </View>
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  body: {
    paddingTop: 28,
    paddingHorizontal: 20,
    paddingBottom: 20,
    rowGap: 18,
  },
  flex: { flex: 1 },
  status: { alignItems: 'center', justifyContent: 'center', columnGap: 10 },
  ticket: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    paddingTop: 22,
    paddingHorizontal: 20,
    paddingBottom: 18,
    alignItems: 'center',
    rowGap: 4,
  },
  notch: {
    position: 'absolute',
    top: 157,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.primary,
  },
  notchLeft: { left: -14 },
  notchRight: { right: -14 },
  rule: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    overflow: 'hidden',
    columnGap: 4,
    height: 3,
    marginTop: 16,
    marginBottom: 10,
  },
  dash: { width: 8, height: 3, backgroundColor: colors.ticketRule },
  countdown: { rowGap: 6 },
  countRow: { alignItems: 'center', justifyContent: 'space-between' },
  countLabel: { alignItems: 'center', columnGap: 8 },
  track: {
    height: 8,
    borderRadius: 4,
    backgroundColor: 'rgba(255,255,255,0.3)',
    overflow: 'hidden',
  },
  fill: { height: '100%', borderRadius: 4, backgroundColor: colors.onPrimary },
  buttons: { columnGap: 8 },
});

export default memo(TicketScreen);
