import React, { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { isIdInputComplete } from '@pakdraw/domain';
import { ltrRow, useLang } from '../../i18n/LangContext';
import Button from '../../ui/Button';
import Icon from '../../ui/Icon';
import Ltr from '../../ui/Ltr';
import Tpl from '../../ui/Tpl';
import NumericKeypad from '../../ui/NumericKeypad';
import ScreenFrame from '../../ui/ScreenFrame';
import Txt from '../../ui/Txt';
import { colors } from '../../ui/theme';

/**
 * Screen 9 — Manual entry (PD-038). In-app keypad, `#####-#######-#` mask,
 * "Check number" enabled at 13 digits. The lookup limit is persisted and
 * enforced natively (ADR-0001 A4 §11.3, L12; 3 per 60 min, OQ-39):
 * `locked` and `remaining` come from PakStore.getManualLookupState. Locked
 * until the supervisor resets it (`hmacReference` is a membership oracle).
 * A failed lookup never opens Confirm: the screen stays, with "Not checked,
 * try again or scan the card" (security review F2), or "Not a valid
 * identity number" (`error` 'invalid', native E_INVALID_ID).
 *
 * Display only: the mask is not normalization (Kotlin-only, ADR-0001 A1).
 */
export const ID_MASK = '#####-#######-#';

/** Design mask rendering: typed part, then the rest with • placeholders. */
export function splitManualMask(digits) {
  let di = 0;
  let typed = '';
  let rest = '';
  for (const ch of ID_MASK) {
    if (ch === '#') {
      if (di < digits.length) {
        typed += digits[di];
      } else {
        rest += '•';
      }
      di += 1;
    } else if (di < digits.length) {
      typed += '-';
    } else {
      rest += '-';
    }
  }
  return { typed, rest };
}

function ManualEntryScreen({
  digits,
  locked,
  busy = false,
  error = null,
  remaining = null,
  onBack,
  onKey,
  onCheck,
  onSupervisor,
  onScan,
}) {
  const { t, dir } = useLang();
  const { typed, rest } = splitManualMask(digits);
  const ready = isIdInputComplete(digits) && !busy;
  return (
    <ScreenFrame testID={locked ? 'manual-locked' : 'manual-screen'}>
      <View style={[styles.header, { flexDirection: dir.row }]}>
        <Pressable
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel={t.back}
          testID="manual-back"
          style={styles.back}
        >
          <Icon name="chevronBack" size={28} color={colors.ink} rtl={dir.rtl} />
        </Pressable>
        <View style={styles.flex}>
          <Txt kind="h2" bold accessibilityRole="header">
            {t.manTitle}
          </Txt>
        </View>
      </View>
      {locked ? (
        <View style={styles.lockBody} accessibilityRole="alert">
          <View style={styles.lockBadge}>
            <Icon name="lock" size={52} color={colors.onDark} />
          </View>
          <Txt kind="h1" bold align="center">
            {t.manLockTitle}
          </Txt>
          <Txt kind="body" size={20} color={colors.ink2} align="center">
            {t.manLockBody}
          </Txt>
          <View style={styles.flex} />
          <Button
            label={t.supPin}
            onPress={onSupervisor}
            icon="person"
            style={styles.stretch}
            testID="manual-supervisor"
          />
          <Button
            label={t.scanCard}
            onPress={onScan}
            variant="secondary"
            size="sm"
            style={styles.stretch}
            testID="manual-scan"
          />
        </View>
      ) : (
        <>
          <View style={styles.entry}>
            <View
              style={[styles.display, { flexDirection: ltrRow() }]}
              testID="manual-display"
            >
              <Ltr
                size={30}
                lh={1.2}
                style={styles.spaced}
                testID="manual-typed"
              >
                {typed}
              </Ltr>
              <View style={styles.caret} />
              <Ltr
                size={30}
                lh={1.2}
                color={colors.placeholder}
                style={styles.spaced}
              >
                {rest}
              </Ltr>
            </View>
            <View style={[styles.under, { flexDirection: dir.row }]}>
              <Ltr size={15} lh={1.3} color={colors.ink2}>
                {ID_MASK}
              </Ltr>
              <View style={[styles.left, { flexDirection: dir.row }]}>
                <Ltr
                  size={15}
                  lh={1.3}
                  color={colors.ink2}
                  testID="manual-left"
                >
                  {String(13 - digits.length)}
                </Ltr>
                <Txt kind="small" bold color={colors.ink2}>
                  {t.left}
                </Txt>
              </View>
            </View>
            {Number.isInteger(remaining) ? (
              <Txt
                kind="small"
                bold
                color={colors.ink2}
                testID="manual-remaining"
              >
                <Tpl template={t.manChecksLeft} n={remaining} />
              </Txt>
            ) : null}
            {error ? (
              <View
                style={[styles.notChecked, { flexDirection: dir.row }]}
                accessibilityRole="alert"
                testID="manual-not-checked"
              >
                <Icon name="warning" size={22} color={colors.amberInk} />
                <View style={styles.flex}>
                  <Txt kind="body" bold color={colors.amberInk}>
                    {error === 'invalid' ? t.manInvalid : t.manNotChecked}
                  </Txt>
                </View>
              </View>
            ) : null}
          </View>
          <View style={styles.flex} />
          <NumericKeypad
            onKey={onKey}
            action="clear"
            keyHeight={64}
            testIDPrefix="man-key"
            style={styles.pad}
          />
          <View style={styles.checkWrap}>
            <Button
              label={t.checkNum}
              onPress={onCheck}
              disabled={!ready}
              testID="manual-check"
            />
          </View>
        </>
      )}
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  stretch: { alignSelf: 'stretch' },
  header: {
    height: 68,
    alignItems: 'center',
    columnGap: 4,
    paddingHorizontal: 8,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  back: {
    width: 56,
    height: 56,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  entry: { paddingTop: 20, paddingHorizontal: 16, rowGap: 8 },
  display: {
    backgroundColor: colors.surface,
    borderWidth: 3,
    borderColor: colors.primary,
    borderRadius: 14,
    minHeight: 84,
    alignItems: 'center',
    justifyContent: 'center',
  },
  spaced: { letterSpacing: 0.6 },
  caret: {
    width: 3,
    height: 36,
    marginHorizontal: 1,
    backgroundColor: colors.primary,
  },
  under: {
    justifyContent: 'space-between',
    alignItems: 'center',
    columnGap: 8,
  },
  left: { alignItems: 'center', columnGap: 4 },
  notChecked: {
    alignItems: 'center',
    columnGap: 8,
    backgroundColor: colors.amberRow,
    borderWidth: 2,
    borderColor: colors.amberBorder,
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  pad: { paddingHorizontal: 16, paddingBottom: 12 },
  checkWrap: { paddingHorizontal: 16, paddingBottom: 16 },
  lockBody: {
    flex: 1,
    alignItems: 'center',
    rowGap: 16,
    paddingTop: 56,
    paddingHorizontal: 20,
    paddingBottom: 20,
  },
  lockBadge: {
    width: 104,
    height: 104,
    borderRadius: 52,
    backgroundColor: colors.dark,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default memo(ManualEntryScreen);
