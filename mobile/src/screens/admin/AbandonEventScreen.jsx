import React, { memo } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { abandonConfirmed } from '../../flow/adminFlowReducer';
import { useAdminStrings } from '../../i18n/adminStrings';
import { useLang } from '../../i18n/LangContext';
import Banner from '../../ui/Banner';
import Button from '../../ui/Button';
import Icon from '../../ui/Icon';
import Ltr from '../../ui/Ltr';
import ScreenFrame from '../../ui/ScreenFrame';
import Txt from '../../ui/Txt';
import { colors, fonts, radii } from '../../ui/theme';
import AdminHeader from './AdminHeader';

/**
 * PD-092 AC1 / D-25 — Abandon event on an agent device, from the
 * supervisor tools: a warning that unsent registrations will be lost, a
 * typed confirmation (the device code, shown LTR, case-insensitive), then
 * the supervisor PIN (one-call window, A4 §11.1), then
 * PakEvent.abandonEvent. `error` is the A4 code of a failed attempt.
 * The typed text is compared in memory and never logged.
 */
function AbandonEventScreen({
  deviceCode,
  typed,
  busy,
  error,
  onType,
  onConfirm,
  onBack,
}) {
  const { dir } = useLang();
  const a = useAdminStrings();
  const ok = abandonConfirmed(typed, deviceCode);
  return (
    <ScreenFrame testID="abandon-event-screen">
      <AdminHeader
        title={a.sv_abTitle}
        tag={null}
        onBack={busy ? undefined : onBack}
        backLabel={a.back}
      />
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {error ? (
          <Banner
            variant="warning"
            text={error === 'E_AUTH_REQUIRED' ? a.sv_authExpired : a.ab_fail}
            testID="abandon-error"
          />
        ) : null}
        <View
          style={[styles.warn, { flexDirection: dir.row }]}
          accessibilityRole="alert"
          testID="abandon-warning"
        >
          <Icon name="warning" size={26} color={colors.amberDeep} />
          <View style={styles.flex}>
            <Txt kind="body" bold color={colors.amberDeep}>
              {a.ab_warn}
            </Txt>
          </View>
        </View>
        <View style={[styles.prompt, { flexDirection: dir.row }]}>
          <Txt kind="label" bold color={colors.ink2}>
            {a.ab_type}
          </Txt>
          <Ltr size={22} testID="abandon-code">
            {deviceCode}
          </Ltr>
        </View>
        <TextInput
          value={typed}
          onChangeText={onType}
          editable={!busy}
          autoCapitalize="characters"
          autoCorrect={false}
          autoComplete="off"
          importantForAutofill="no"
          maxLength={8}
          accessibilityLabel={a.ab_type}
          testID="abandon-input"
          style={styles.input}
        />
        {!ok ? (
          <View
            style={[styles.reason, { flexDirection: dir.row }]}
            testID="abandon-block-reason"
          >
            <Icon name="lock" size={18} color={colors.amberInk} />
            <Txt kind="small" bold color={colors.amberInk}>
              {a.ab_needType}
            </Txt>
          </View>
        ) : null}
      </ScrollView>
      <View style={styles.actions}>
        {busy ? (
          <View
            style={[styles.reason, { flexDirection: dir.row }]}
            testID="abandon-busy"
          >
            <ActivityIndicator color={colors.primary} />
            <Txt kind="body" bold>
              {a.ab_working}
            </Txt>
          </View>
        ) : null}
        <Button
          label={a.ab_confirm}
          onPress={onConfirm}
          disabled={!ok || busy}
          size="md"
          fontSize={22}
          kind="btn"
          radius={14}
          testID="abandon-confirm"
          style={ok && !busy ? styles.danger : null}
        />
      </View>
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingVertical: 12, paddingHorizontal: 16, rowGap: 12 },
  warn: {
    backgroundColor: colors.amberRow,
    borderWidth: 2,
    borderColor: colors.amberBorder,
    borderRadius: radii.row,
    padding: 12,
    columnGap: 10,
    alignItems: 'flex-start',
  },
  prompt: { alignItems: 'center', columnGap: 8, flexWrap: 'wrap' },
  input: {
    minHeight: 56,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.outline,
    borderRadius: radii.row,
    paddingHorizontal: 12,
    fontFamily: fonts.latinBold,
    fontSize: 22,
    color: colors.ink,
    textAlign: 'left',
    writingDirection: 'ltr',
  },
  reason: { alignItems: 'center', columnGap: 8 },
  actions: { paddingHorizontal: 16, paddingBottom: 20, rowGap: 8 },
  danger: { backgroundColor: colors.error },
});

export default memo(AbandonEventScreen);
