import React, { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useLang } from '../../i18n/LangContext';
import Banner from '../../ui/Banner';
import Button from '../../ui/Button';
import DeviceBadge from '../../ui/DeviceBadge';
import Icon from '../../ui/Icon';
import Ltr from '../../ui/Ltr';
import ScreenFrame from '../../ui/ScreenFrame';
import { formatTicket } from '../../ui/TicketNumber';
import Txt from '../../ui/Txt';
import { colors, numberScale } from '../../ui/theme';

/**
 * Screen 2 — Start / ready. Event, device, today's count, "Scan card" (80 dp)
 * and the manual-entry link. Banners at the top:
 *  - `fatalNotice` (PD-020): the app was reset after an error; amber, with
 *    a close button only (testIDs kept from PD-020: fatal-reset-notice*).
 *  - `banner` 'saved' (with `lastTicket`) / 'notsaved': after a restart.
 * `extraAction` ({ label, onPress, testID }), DEV admin shell only: one
 * more link under "Enter number manually" ("Admin home" on the admin phone
 * as A01, "Supervisor tools" on an agent device). Absent in the field build.
 */
function StartScreen({
  event,
  count,
  banner,
  lastTicket,
  fatalNotice,
  onDismissFatalNotice,
  onLock,
  onScan,
  onManual,
  extraAction = null,
}) {
  const { t, dir } = useLang();
  return (
    <ScreenFrame testID="start-screen">
      {fatalNotice ? (
        <Banner
          variant="warning"
          title={t.errTitle}
          text={t.errBody}
          onDismiss={onDismissFatalNotice}
          dismissLabel={t.dismiss}
          testID="fatal-reset-notice"
        />
      ) : null}
      {banner === 'saved' ? (
        <Banner
          variant="info"
          text={t.savedBanner}
          ticket={lastTicket ? formatTicket(lastTicket) : null}
          testID="banner-saved"
        />
      ) : null}
      {banner === 'notsaved' ? (
        <Banner
          variant="warning"
          text={t.notSavedBanner}
          testID="banner-notsaved"
        />
      ) : null}
      <View
        style={[
          styles.header,
          { flexDirection: dir.row },
          dir.rtl ? styles.headerRtl : styles.headerLtr,
        ]}
      >
        <View
          style={[styles.flex, styles.headCol, { alignItems: dir.alignStart }]}
        >
          {event && event.name ? (
            <Ltr size={22} lh={1.25} testID="event-name">
              {event.name}
            </Ltr>
          ) : null}
          <DeviceBadge code={event && event.deviceCode} />
        </View>
        <Pressable
          onPress={onLock}
          accessibilityRole="button"
          accessibilityLabel={t.lockApp}
          testID="lock-button"
          style={styles.lock}
        >
          <Icon name="lock" size={24} color={colors.ink} />
        </Pressable>
      </View>
      <View style={[styles.countCard, { alignItems: dir.alignStart }]}>
        <Ltr
          size={numberScale.count.size}
          lh={numberScale.count.lh}
          testID="today-count"
        >
          {String(count)}
        </Ltr>
        <Txt kind="body" color={colors.ink2}>
          {t.todayLabel}
        </Txt>
      </View>
      <View style={styles.flex} />
      <View style={styles.actions}>
        <Button
          label={t.scanCard}
          onPress={onScan}
          size="start"
          icon="camera"
          iconSize={32}
          testID="start-scan"
        />
        <Button
          label={t.manualLink}
          onPress={onManual}
          variant="link"
          size="sm"
          icon="hash"
          iconSize={22}
          testID="start-manual"
        />
        {extraAction ? (
          <Button
            label={extraAction.label}
            onPress={extraAction.onPress}
            variant="link"
            size="sm"
            icon={extraAction.icon}
            iconSize={22}
            testID={extraAction.testID}
          />
        ) : null}
      </View>
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  header: { paddingTop: 16, alignItems: 'flex-start', columnGap: 8 },
  headerLtr: { paddingLeft: 20, paddingRight: 12 },
  headerRtl: { paddingLeft: 12, paddingRight: 20 },
  headCol: { rowGap: 8 },
  flex: { flex: 1 },
  lock: {
    width: 56,
    height: 56,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.outline,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countCard: {
    marginTop: 20,
    marginHorizontal: 20,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 18,
    padding: 20,
    rowGap: 4,
  },
  actions: { paddingHorizontal: 16, paddingBottom: 20, rowGap: 8 },
});

export default memo(StartScreen);
