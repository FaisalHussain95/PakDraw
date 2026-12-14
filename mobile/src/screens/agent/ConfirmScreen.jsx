import React, { memo } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { ltrRow, useLang } from '../../i18n/LangContext';
import BottomSheet from '../../ui/BottomSheet';
import Button from '../../ui/Button';
import Checkbox from '../../ui/Checkbox';
import FieldRow from '../../ui/FieldRow';
import Icon from '../../ui/Icon';
import Ltr from '../../ui/Ltr';
import ScreenFrame from '../../ui/ScreenFrame';
import Segmented from '../../ui/Segmented';
import Txt from '../../ui/Txt';
import { colors } from '../../ui/theme';

/**
 * Screen 6 — Keyboard-free confirmation (PD-037). PLAN §1 target: T-reg
 * (taps only, no keyboard; age and expiry computed, not read by the agent).
 *
 * Every row shows a confidence chip (Read / Matches / Check / Missing /
 * Corrected / Edited): OCR does not authenticate a card, so nothing here
 * says "verified". Confirm stays disabled, with the reason shown, while the
 * ID or DOB needs checking or the presence box (D-28) is not ticked.
 *
 * Identity values arrive in `model` from AgentFlow state and are never
 * logged or stored by this screen.
 *
 * `saveError` ('failed' | 'rescan' | 'notSecure'): the native commit was
 * refused (PD-019); a fixed text, never a code. `saving` disables Confirm
 * while the commit runs.
 */
const SAVE_TEXT = {
  failed: 'saveFailed',
  rescan: 'saveRescan',
  notSecure: 'errNotSecure',
};
const BLOCK_TEXT = {
  id: 'blockedId',
  dob: 'blockedDob',
  presence: 'blockedPresence',
};

const ELIG = {
  adult: { word: 'adult', tone: 'ok', icon: 'person' },
  under: { word: 'under18', tone: 'bad', icon: 'refuse' },
  expired: { word: 'expired', tone: 'bad', icon: 'refuse' },
  inDate: { word: 'inDate', tone: 'neutral', icon: 'person' },
};

const elig = (key, t, n) =>
  key
    ? {
        word: t[ELIG[key].word],
        // Age chips are `{n}` templates filled with the event's majorityAge.
        n: key === 'adult' || key === 'under' ? n : undefined,
        tone: ELIG[key].tone,
        icon: ELIG[key].icon,
      }
    : null;

const DobColumn = memo(function DobColumn({ part, label, value, onAdjust }) {
  return (
    <View style={styles.dobCol}>
      <Txt kind="small" bold color={colors.ink2} align="center">
        {label}
      </Txt>
      <Pressable
        onPress={() => onAdjust(part, 1)}
        accessibilityRole="button"
        accessibilityLabel="+"
        testID={`dob-${part}-up`}
        style={styles.stepper}
      >
        <Icon name="chevronUp" size={26} color={colors.ink} />
      </Pressable>
      <Ltr size={34} lh={1.2} align="center" testID={`dob-${part}-value`}>
        {value}
      </Ltr>
      <Pressable
        onPress={() => onAdjust(part, -1)}
        accessibilityRole="button"
        accessibilityLabel="−"
        testID={`dob-${part}-down`}
        style={styles.stepper}
      >
        <Icon name="chevronDown" size={26} color={colors.ink} />
      </Pressable>
    </View>
  );
});

function ConfirmScreen({
  model,
  presence,
  dobDraft,
  onRescan,
  onPickRelation,
  onPickGender,
  onEditDob,
  onDobAdjust,
  onDobUse,
  onDobCancel,
  onTogglePresence,
  onConfirm,
  onPhotoMismatch,
  saveError = null,
  saving = false,
}) {
  const { t, dir } = useLang();
  const { id, name, nameUrdu, relation, gender, dob, expiry } = model;
  const pad = n => String(n).padStart(2, '0');
  return (
    <ScreenFrame testID="confirm-screen">
      <View
        style={[
          styles.header,
          { flexDirection: dir.row },
          dir.rtl ? styles.headerRtl : styles.headerLtr,
        ]}
      >
        <View style={styles.flex}>
          <Txt kind="h2" bold accessibilityRole="header">
            {t.confTitle}
          </Txt>
        </View>
        <Button
          label={t.rescan}
          onPress={onRescan}
          variant="secondary"
          size="sm"
          kind="label"
          icon="camera"
          iconSize={20}
          testID="confirm-rescan"
        />
      </View>
      <ScrollView style={styles.flex} contentContainerStyle={styles.list}>
        <FieldRow
          label={t.f_id}
          status={id.status}
          value={id.value}
          mark={id.mark}
          testID="field-id"
        />
        <FieldRow
          label={t.f_name}
          status={name.status}
          value={name.value}
          optional
          testID="field-name"
        />
        <FieldRow
          label={t.f_uname}
          status={nameUrdu.status}
          value={nameUrdu.value}
          script="urdu"
          optional
          testID="field-uname"
        />
        {relation.kind === 'choice' ? (
          <Segmented
            label={
              relation.picked === 'father'
                ? t.f_father
                : relation.picked === 'husband'
                ? t.f_husband
                : t.f_relUnclear
            }
            labelColor={relation.picked ? colors.ink2 : colors.amberInk}
            status={relation.status}
            stack
            sub={relation.sub}
            value={relation.picked}
            onChange={onPickRelation}
            options={[
              { key: 'father', label: t.father },
              { key: 'husband', label: t.husband },
            ]}
            testID="field-relation"
          />
        ) : (
          <FieldRow
            label={
              relation.type === 'husband'
                ? t.f_husband
                : relation.type === 'father'
                ? t.f_father
                : t.f_rel
            }
            status={relation.status}
            value={relation.value}
            optional
            testID="field-relation"
          />
        )}
        <Segmented
          label={t.f_gender}
          status={gender.status}
          value={gender.value}
          onChange={onPickGender}
          options={[
            { key: 'M', label: t.mS },
            { key: 'F', label: t.fS },
          ]}
          testID="field-gender"
        />
        <FieldRow
          label={t.f_dob}
          status={dob.status}
          value={dob.value}
          eligibility={elig(dob.eligibility, t, model.majorityAge)}
          onEdit={onEditDob}
          testID="field-dob"
        />
        <FieldRow
          label={t.f_exp}
          status={expiry.status}
          value={expiry.value}
          optional
          eligibility={elig(expiry.eligibility, t)}
          testID="field-exp"
        />
      </ScrollView>
      <View style={styles.footer}>
        <Checkbox
          checked={presence}
          onToggle={onTogglePresence}
          label={t.presence}
          testID="confirm-presence"
        />
        {model.blocked ? (
          <View
            style={[styles.reason, { flexDirection: dir.row }]}
            accessibilityLiveRegion="polite"
            testID="confirm-block-reason"
          >
            <Icon name="warning" size={22} color={colors.amberInk} />
            <View style={styles.flex}>
              <Txt kind="body" bold color={colors.amberInk}>
                {t[BLOCK_TEXT[model.blockReason]]}
              </Txt>
            </View>
          </View>
        ) : null}
        {saveError && !model.blocked ? (
          <View
            style={[styles.reason, { flexDirection: dir.row }]}
            accessibilityRole="alert"
            testID="confirm-save-error"
          >
            <Icon name="warning" size={22} color={colors.amberInk} />
            <View style={styles.flex}>
              <Txt kind="body" bold color={colors.amberInk}>
                {t[SAVE_TEXT[saveError] || SAVE_TEXT.failed]}
              </Txt>
            </View>
          </View>
        ) : null}
        <Button
          label={t.confirm}
          onPress={onConfirm}
          disabled={model.blocked || saving}
          fontSize={26}
          testID="confirm-button"
        />
        <Button
          label={t.photoNoMatch}
          onPress={onPhotoMismatch}
          variant="link"
          size="sm"
          color={colors.amberInk}
          testID="confirm-photo-mismatch"
        />
      </View>
      {dobDraft ? (
        <BottomSheet title={t.dobSheet} icon="calendar" testID="dob-sheet">
          <Txt kind="small" color={colors.ink2}>
            {t.dobHint}
          </Txt>
          <View style={[styles.dobCols, { flexDirection: ltrRow() }]}>
            <DobColumn
              part="d"
              label={t.day}
              value={pad(dobDraft.d)}
              onAdjust={onDobAdjust}
            />
            <DobColumn
              part="m"
              label={t.month}
              value={pad(dobDraft.m)}
              onAdjust={onDobAdjust}
            />
            <DobColumn
              part="y"
              label={t.year}
              value={String(dobDraft.y)}
              onAdjust={onDobAdjust}
            />
          </View>
          <Button
            label={t.useDate}
            onPress={onDobUse}
            size="md"
            fontSize={22}
            kind="btn"
            radius={14}
            testID="dob-use"
          />
          <Button
            label={t.cancel}
            onPress={onDobCancel}
            variant="link"
            size="sm"
            testID="dob-cancel"
          />
        </BottomSheet>
      ) : null}
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    height: 68,
    alignItems: 'center',
    columnGap: 8,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  // Design: 16 dp on the title side, 8 dp on the Rescan side.
  headerLtr: { paddingLeft: 16, paddingRight: 8 },
  headerRtl: { paddingLeft: 8, paddingRight: 16 },
  list: { paddingVertical: 8, paddingHorizontal: 12, rowGap: 6 },
  footer: {
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingTop: 10,
    paddingHorizontal: 16,
    paddingBottom: 16,
    rowGap: 8,
  },
  reason: { alignItems: 'center', columnGap: 8 },
  dobCols: { columnGap: 8 },
  dobCol: {
    flex: 1,
    rowGap: 6,
    borderWidth: 1.5,
    borderColor: colors.line,
    borderRadius: 14,
    padding: 6,
  },
  stepper: {
    height: 56,
    borderRadius: 10,
    backgroundColor: colors.stepper,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default memo(ConfirmScreen);
