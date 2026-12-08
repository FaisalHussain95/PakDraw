import React, { memo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useAdminStrings } from '../../i18n/adminStrings';
import { useLang } from '../../i18n/LangContext';
import Banner from '../../ui/Banner';
import Button from '../../ui/Button';
import DeviceBadge from '../../ui/DeviceBadge';
import ScreenFrame from '../../ui/ScreenFrame';
import Txt from '../../ui/Txt';
import { colors, radii } from '../../ui/theme';
import AdminHeader from './AdminHeader';

/**
 * PD-091 / PD-070 AC4 — Supervisor tools menu. Opening it needs no PIN:
 * each action asks the supervisor PIN right before its one privileged call
 * (ADR-0001 A4 §11.1 one-call window). Actions:
 *  - reset the manual-lookup lock on this device (PD-038 lock);
 *  - abandon event: on an agent device, opens the D-25 confirmation
 *    (PD-092 AC1); on the admin phone, "not available in V1" (PD-092 AC2,
 *    D-37 / OQ-34).
 * TODO(PD-091 AC2, AC3): unlock a locked agent PIN; supervisor contact.
 */
const Card = memo(function Card({ title, body, children, testID }) {
  const { dir } = useLang();
  return (
    <View style={[styles.card, { alignItems: dir.alignStart }]} testID={testID}>
      <Txt kind="h2" bold>
        {title}
      </Txt>
      <Txt kind="body" color={colors.ink2}>
        {body}
      </Txt>
      <View style={styles.full}>{children}</View>
    </View>
  );
});

function SupervisorToolsScreen({
  role,
  deviceCode,
  notice,
  lookupBusy,
  onResetLookup,
  onAbandon,
  onDone,
}) {
  const { t } = useLang();
  const a = useAdminStrings();
  const admin = role === 'admin';
  return (
    <ScreenFrame testID="supervisor-tools-screen">
      <AdminHeader
        title={a.h_tools}
        tag={admin ? 'ADMIN' : null}
        onBack={onDone}
        backLabel={a.back}
      />
      <ScrollView style={styles.flex} contentContainerStyle={styles.content}>
        <View style={styles.badge}>
          <DeviceBadge code={deviceCode} />
        </View>
        {notice === 'lookupDone' ? (
          <Banner variant="info" text={a.sv_lookDone} testID="tools-done" />
        ) : null}
        {notice === 'lookupFail' ? (
          <Banner variant="warning" text={a.sv_lookFail} testID="tools-fail" />
        ) : null}
        {notice === 'authRequired' ? (
          <Banner
            variant="warning"
            text={a.sv_authExpired}
            testID="tools-auth-required"
          />
        ) : null}
        <Card title={a.sv_lookTitle} body={a.sv_lookBody} testID="tools-lookup">
          <Button
            label={a.sv_lookReset}
            onPress={onResetLookup}
            disabled={lookupBusy}
            variant="secondary"
            size="sm"
            testID="tools-reset-lookup"
          />
        </Card>
        <Card
          title={a.sv_abTitle}
          body={admin ? a.sv_abAdminLater : a.sv_abBody}
          testID="tools-abandon"
        >
          <Button
            label={a.sv_abTitle}
            onPress={onAbandon}
            disabled={admin}
            variant="secondary"
            size="sm"
            color={admin ? undefined : colors.error}
            testID="tools-abandon-open"
          />
        </Card>
      </ScrollView>
      <View style={styles.actions}>
        <Button
          label={a.sv_done}
          onPress={onDone}
          size="md"
          fontSize={22}
          kind="btn"
          radius={14}
          testID="tools-done-button"
          accessibilityLabel={`${a.sv_done} (${t.supervisor})`}
        />
      </View>
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  full: { alignSelf: 'stretch', marginTop: 6 },
  content: { paddingVertical: 12, paddingHorizontal: 16, rowGap: 12 },
  badge: { alignItems: 'center' },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.card,
    padding: 16,
    rowGap: 4,
  },
  actions: { paddingHorizontal: 16, paddingBottom: 20 },
});

export default memo(SupervisorToolsScreen);
