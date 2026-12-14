import React, { memo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useAdminStrings } from '../../i18n/adminStrings';
import { useLang } from '../../i18n/LangContext';
import Banner from '../../ui/Banner';
import Button from '../../ui/Button';
import DeviceBadge from '../../ui/DeviceBadge';
import Icon from '../../ui/Icon';
import Ltr from '../../ui/Ltr';
import ScreenFrame from '../../ui/ScreenFrame';
import Tpl from '../../ui/Tpl';
import Txt from '../../ui/Txt';
import { colors, numberScale, radii } from '../../ui/theme';
import AdminHeader from './AdminHeader';
import { formatDate } from './CreateEventScreen';

/**
 * PD-086 (Admin V1 scope) — Admin home: event name and date, total
 * registrations, and one row per device (A01 = this phone, then the paired
 * agents A02–A11, D-37) with its count and last batch time. Counts, device
 * codes and times only: no identity data.
 *
 * Actions: "Register as A01" (agent flow under the agent PIN, D-33;
 * disabled during the draw and the hand-over, AC6, with the reason shown),
 * "Pair a device" and "Supervisor tools". No Live action (D-34). Import,
 * send index, close, draw and hand-over come with their stories.
 */
export const PAIRED_RANGE = 'A02–A11';

const pad2 = n => String(n).padStart(2, '0');
/** A4 lastImportAt (epoch ms) -> local 'HH:MM', or null. */
export const formatTime = ms => {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) {
    return null;
  }
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

const DeviceRow = memo(function DeviceRow({ device }) {
  const a = useAdminStrings();
  const { dir } = useLang();
  const time = formatTime(device.lastImportAt);
  return (
    <View
      style={[styles.row, { flexDirection: dir.row }]}
      testID={`home-device-${device.code}`}
    >
      <Icon name="device" size={20} color={colors.ink} />
      <View style={[styles.flex, { alignItems: dir.alignStart }]}>
        <Ltr size={20}>{device.code}</Ltr>
        {device.self ? (
          <Txt kind="small" color={colors.ink2}>
            {a.h_thisPhone}
          </Txt>
        ) : (
          <View style={[styles.inline, { flexDirection: dir.row }]}>
            <Txt kind="small" color={colors.ink2}>
              {time ? a.h_lastBatch : a.h_noBatch}
            </Txt>
            {time ? (
              <Ltr
                size={15}
                color={colors.ink2}
                testID={`home-device-${device.code}-time`}
              >
                {time}
              </Ltr>
            ) : null}
          </View>
        )}
      </View>
      <View style={{ alignItems: dir.alignEnd }}>
        <Ltr size={22} testID={`home-device-${device.code}-count`}>
          {String(device.count)}
        </Ltr>
        <Txt kind="small" color={colors.ink2}>
          {a.h_registered}
        </Txt>
      </View>
    </View>
  );
});

function AdminHomeScreen({
  dashboard,
  deviceCode = 'A01',
  canRegister,
  fatalNotice,
  onDismissFatalNotice,
  onRegister,
  onPair,
  onTools,
  onChangePin,
  notice = null,
}) {
  const { t, dir } = useLang();
  const a = useAdminStrings();
  const devices = dashboard ? dashboard.devices : [];
  const self = devices.filter(d => d.self);
  const paired = devices.filter(d => !d.self);
  const total = dashboard
    ? dashboard.total !== undefined
      ? dashboard.total
      : devices.reduce((n, d) => n + d.count, 0)
    : 0;
  return (
    <ScreenFrame testID="admin-home-screen">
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
      <AdminHeader title={dashboard ? dashboard.name : ''} />
      <ScrollView style={styles.flex} contentContainerStyle={styles.content}>
        <View style={[styles.card, { alignItems: dir.alignStart }]}>
          <View style={[styles.inline, { flexDirection: dir.row }]}>
            <Icon name="calendar" size={20} color={colors.ink2} />
            <Ltr size={18} testID="home-date">
              {dashboard ? formatDate(dashboard.eventDate) : ''}
            </Ltr>
            <DeviceBadge code={deviceCode} />
          </View>
          <Ltr
            size={numberScale.count.size}
            lh={numberScale.count.lh}
            testID="home-total"
          >
            {String(total)}
          </Ltr>
          <Txt kind="body" color={colors.ink2}>
            {a.h_total}
          </Txt>
        </View>
        {notice === 'pinChanged' ? (
          <Banner
            variant="info"
            text={a.ap_changed}
            testID="home-pin-changed"
          />
        ) : null}
        {dashboard && !canRegister ? (
          <Banner
            variant="warning"
            text={a.h_regPaused}
            testID="home-reg-paused"
          />
        ) : null}
        <View style={[styles.listHead, { flexDirection: dir.row }]}>
          <View style={styles.flex}>
            <Txt kind="label" bold>
              {a.h_devices}
            </Txt>
          </View>
          <Ltr size={15} bold={false} color={colors.ink2} testID="home-range">
            {PAIRED_RANGE}
          </Ltr>
        </View>
        <View style={styles.list} testID="home-devices">
          {self.map(d => (
            <DeviceRow key={d.code} device={d} />
          ))}
          {paired.map(d => (
            <DeviceRow key={d.code} device={d} />
          ))}
          {dashboard && paired.length === 0 ? (
            <View style={styles.row}>
              <Txt kind="small" color={colors.ink2} testID="home-no-paired">
                {a.h_noPaired}
              </Txt>
            </View>
          ) : null}
        </View>
      </ScrollView>
      <View style={styles.actions}>
        <Button
          label={
            <Tpl template={a.h_registerAs} n={deviceCode} size={24} lh={1.2} />
          }
          accessibilityLabel={a.h_registerAs.split('{n}').join(deviceCode)}
          onPress={onRegister}
          disabled={!canRegister}
          size="lg"
          icon="camera"
          testID="home-register"
        />
        <Button
          label={a.h_pair}
          onPress={onPair}
          variant="secondary"
          size="sm"
          icon="device"
          testID="home-pair"
        />
        <Button
          label={a.h_tools}
          onPress={onTools}
          variant="link"
          size="sm"
          icon="person"
          testID="home-tools"
        />
        {onChangePin ? (
          <Button
            label={a.ap_change}
            onPress={onChangePin}
            variant="link"
            size="sm"
            icon="lock"
            testID="home-change-pin"
          />
        ) : null}
      </View>
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingVertical: 12, paddingHorizontal: 16, rowGap: 12 },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.card,
    padding: 16,
    rowGap: 4,
  },
  inline: { alignItems: 'center', columnGap: 8, flexWrap: 'wrap' },
  listHead: { alignItems: 'baseline', columnGap: 8 },
  list: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.row,
    overflow: 'hidden',
  },
  row: {
    minHeight: 64,
    alignItems: 'center',
    columnGap: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.lineSoft,
  },
  actions: { paddingHorizontal: 16, paddingBottom: 20, rowGap: 8 },
});

export default memo(AdminHomeScreen);
