import React, { memo } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import {
  EVENT_CAP,
  EVENT_CONFIG_ERRORS,
  EVENT_DISPLAY,
  EVENT_NAME_MAX_LENGTH,
  MAX_MAJORITY_AGE,
  MIN_MAJORITY_AGE,
  parseIsoDate,
} from '@pakdraw/domain';
import { useAdminStrings } from '../../i18n/adminStrings';
import { ltrRow, useLang } from '../../i18n/LangContext';
import Banner from '../../ui/Banner';
import BottomSheet from '../../ui/BottomSheet';
import Button from '../../ui/Button';
import Checkbox from '../../ui/Checkbox';
import Icon from '../../ui/Icon';
import Ltr from '../../ui/Ltr';
import ScreenFrame from '../../ui/ScreenFrame';
import Tpl from '../../ui/Tpl';
import Txt from '../../ui/Txt';
import { colors, fonts, radii } from '../../ui/theme';
import AdminHeader from './AdminHeader';

/**
 * Design screen 11 — Admin: create event (PD-083), with the owner's
 * changes: no "Accept expired cards" row (D-36: always refused), "Tickets
 * per person" is a fixed, read-only 1 (D-28).
 *
 * Fields: name, date (DD/MM/YYYY, LTR digits, keyboard-free picker),
 * minimum age (stepper, default 18, D-29), public display (ticket only by
 * default; ticket + name needs a second confirmation, AC2). "Create event"
 * stays disabled until "I understand" is ticked under the D-18 warning
 * (AC3), and the reason is shown next to it.
 *
 * Not built yet (TODO(PD-083 AC1, PD-070 AC2)): supervisor contact and
 * supervisor PIN fields.
 */
const pad2 = n => String(n).padStart(2, '0');
/** 'YYYY-MM-DD' (A4 eventDate) or {y,m,d} -> 'DD/MM/YYYY'. */
export const formatDate = value => {
  const d = typeof value === 'string' ? parseIsoDate(value) : value;
  return d ? `${pad2(d.d)}/${pad2(d.m)}/${String(d.y).padStart(4, '0')}` : '';
};

/** A4 createEvent codes (§11.2) -> the fix shown to the admin. */
const CREATE_ERRORS = Object.freeze({
  E_DEVICE_NOT_SECURE: 'a_errNotSecure',
  E_KEYSTORE_NOT_HARDWARE: 'a_errNoHw',
  E_DEVICE_UNSUPPORTED: 'a_errOldAndroid',
  E_AUTH_REQUIRED: 'a_errAuth',
  E_EVENT_EXISTS: 'a_errExists',
});

const Stepper = memo(function Stepper({ value, onStep, min, max, testID }) {
  return (
    <View style={[styles.stepper, { flexDirection: ltrRow() }]}>
      <Pressable
        onPress={() => onStep(-1)}
        disabled={value <= min}
        accessibilityRole="button"
        accessibilityLabel="−"
        testID={`${testID}-dec`}
        style={styles.stepBtn}
      >
        <Ltr size={26} color={value <= min ? colors.muted : colors.ink}>
          −
        </Ltr>
      </Pressable>
      <Ltr size={24} align="center" style={styles.flex} testID={testID}>
        {String(value)}
      </Ltr>
      <Pressable
        onPress={() => onStep(1)}
        disabled={value >= max}
        accessibilityRole="button"
        accessibilityLabel="+"
        testID={`${testID}-inc`}
        style={styles.stepBtn}
      >
        <Ltr size={26} color={value >= max ? colors.muted : colors.ink}>
          +
        </Ltr>
      </Pressable>
    </View>
  );
});

const Option = memo(function Option({ label, tag, on, onPress, testID }) {
  const { dir } = useLang();
  const fg = on ? colors.onPrimary : colors.ink;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected: on, checked: on }}
      testID={testID}
      style={[
        styles.option,
        {
          flexDirection: dir.row,
          backgroundColor: on ? colors.primary : colors.surface,
          borderColor: on ? colors.primary : colors.outline,
        },
      ]}
    >
      <Icon name={on ? 'radioOn' : 'radioOff'} size={20} color={fg} />
      <View style={styles.flex}>
        <Txt kind="body" bold color={fg}>
          {label}
        </Txt>
      </View>
      <Txt kind="chip" bold color={fg}>
        {tag}
      </Txt>
    </Pressable>
  );
});

const DateColumn = memo(function DateColumn({ part, label, value, onStep }) {
  return (
    <View style={styles.dateCol}>
      <Txt kind="small" bold color={colors.ink2} align="center">
        {label}
      </Txt>
      <Pressable
        onPress={() => onStep(part, 1)}
        accessibilityRole="button"
        accessibilityLabel="+"
        testID={`event-date-${part}-up`}
        style={styles.dateStep}
      >
        <Icon name="chevronUp" size={26} color={colors.ink} />
      </Pressable>
      <Ltr size={34} lh={1.2} align="center" testID={`event-date-${part}`}>
        {value}
      </Ltr>
      <Pressable
        onPress={() => onStep(part, -1)}
        accessibilityRole="button"
        accessibilityLabel="−"
        testID={`event-date-${part}-down`}
        style={styles.dateStep}
      >
        <Icon name="chevronDown" size={26} color={colors.ink} />
      </Pressable>
    </View>
  );
});

function BlockReason({ reason }) {
  const a = useAdminStrings();
  const { dir } = useLang();
  if (!reason) {
    return null;
  }
  let text;
  if (reason === 'ack') {
    text = a.a_needAck;
  } else if (reason === EVENT_CONFIG_ERRORS.NAME_TOO_LONG) {
    text = <Tpl template={a.a_nameLong} n={EVENT_NAME_MAX_LENGTH} />;
  } else if (reason === EVENT_CONFIG_ERRORS.NAME_INVALID) {
    text = a.a_nameBad;
  } else {
    text = a.a_needName;
  }
  return (
    <View
      style={[styles.reason, { flexDirection: dir.row }]}
      testID="create-block-reason"
    >
      <Icon name="lock" size={18} color={colors.amberInk} />
      <View style={styles.flex}>
        <Txt kind="small" bold color={colors.amberInk}>
          {text}
        </Txt>
      </View>
    </View>
  );
}

function CreateEventScreen({
  form,
  ack,
  dateDraft,
  askNames,
  blockReason,
  createError,
  onBack,
  onName,
  onAgeStep,
  onDisplay,
  onNamesConfirm,
  onNamesCancel,
  onToggleAck,
  onDateOpen,
  onDateStep,
  onDateUse,
  onDateCancel,
  onCreate,
}) {
  const { t, dir, lang } = useLang();
  const a = useAdminStrings();
  const names = form.display === EVENT_DISPLAY.TICKET_NAME;
  return (
    <ScreenFrame testID="create-event-screen">
      <AdminHeader title={a.a_new} onBack={onBack} backLabel={a.back} />
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {createError ? (
          <Banner
            variant="warning"
            text={a[CREATE_ERRORS[createError] || 'a_errCreate']}
            testID="create-error"
          />
        ) : null}
        <View style={styles.field}>
          <Txt kind="label" bold color={colors.ink2}>
            {a.a_name}
          </Txt>
          <TextInput
            value={form.name}
            onChangeText={onName}
            maxLength={EVENT_NAME_MAX_LENGTH}
            autoCorrect={false}
            autoComplete="off"
            importantForAutofill="no"
            accessibilityLabel={a.a_name}
            testID="create-name"
            style={[
              styles.input,
              {
                fontFamily: lang === 'ur' ? fonts.urdu : fonts.latin,
                textAlign: dir.textStart,
              },
            ]}
          />
        </View>
        <View style={[styles.grid, { flexDirection: dir.row }]}>
          <View style={[styles.cell, styles.field]}>
            <Txt kind="small" bold color={colors.ink2}>
              {a.a_date}
            </Txt>
            <Pressable
              onPress={onDateOpen}
              accessibilityRole="button"
              accessibilityLabel={a.a_date}
              testID="create-date"
              style={[styles.box, { flexDirection: dir.row }]}
            >
              <Icon name="calendar" size={20} color={colors.ink} />
              <Ltr size={16} bold={false} testID="create-date-value">
                {formatDate(form.eventDate)}
              </Ltr>
            </Pressable>
          </View>
          <View style={[styles.cell, styles.field]}>
            <Txt kind="small" bold color={colors.ink2}>
              {a.a_minAge}
            </Txt>
            <Stepper
              value={form.minAge}
              onStep={onAgeStep}
              min={MIN_MAJORITY_AGE}
              max={MAX_MAJORITY_AGE}
              testID="create-minage"
            />
          </View>
        </View>
        <View style={[styles.grid, { flexDirection: dir.row }]}>
          <View style={[styles.cell, styles.field]}>
            <Txt kind="small" bold color={colors.ink2}>
              {a.a_max}
            </Txt>
            <View
              style={[styles.box, styles.readOnly, { flexDirection: dir.row }]}
              accessibilityLabel={`${a.a_max}: ${EVENT_CAP}`}
              testID="create-max"
            >
              <Icon name="lock" size={18} color={colors.ink2} />
              <Ltr size={24} testID="create-max-value">
                {String(EVENT_CAP)}
              </Ltr>
            </View>
          </View>
          <View style={[styles.cell, styles.fixedNote]}>
            <Txt kind="small" color={colors.ink2}>
              {a.a_maxFixed}
            </Txt>
          </View>
        </View>
        <View style={styles.field} accessibilityRole="radiogroup">
          <Txt kind="label" bold color={colors.ink2}>
            {a.a_public}
          </Txt>
          <Option
            label={a.a_ticketOnly}
            tag={a.a_default}
            on={!names}
            onPress={() => onDisplay(EVENT_DISPLAY.TICKET)}
            testID="create-display-ticket"
          />
          <Option
            label={a.a_showNames}
            tag={a.a_optin}
            on={names}
            onPress={() => onDisplay(EVENT_DISPLAY.TICKET_NAME)}
            testID="create-display-names"
          />
        </View>
      </ScrollView>
      <View style={styles.footer}>
        <View
          style={styles.warn}
          accessibilityRole="alert"
          testID="create-warning"
        >
          <View style={[styles.warnLine, { flexDirection: dir.row }]}>
            <Icon name="warning" size={22} color={colors.amberDeep} />
            <View style={styles.flex}>
              <Txt kind="label" bold color={colors.amberDeep}>
                {a.a_warn}
              </Txt>
            </View>
          </View>
          <Checkbox
            checked={ack}
            onToggle={onToggleAck}
            label={a.a_ack}
            color={colors.amberDeep}
            testID="create-ack"
          />
        </View>
        <BlockReason reason={blockReason} />
        <Button
          label={a.a_create}
          onPress={onCreate}
          disabled={!!blockReason}
          size="md"
          fontSize={22}
          kind="btn"
          radius={14}
          testID="create-submit"
        />
      </View>
      {dateDraft ? (
        <BottomSheet title={a.a_dateSheet} icon="calendar" testID="date-sheet">
          <View style={[styles.dateCols, { flexDirection: ltrRow() }]}>
            <DateColumn
              part="d"
              label={t.day}
              value={pad2(dateDraft.d)}
              onStep={onDateStep}
            />
            <DateColumn
              part="m"
              label={t.month}
              value={pad2(dateDraft.m)}
              onStep={onDateStep}
            />
            <DateColumn
              part="y"
              label={t.year}
              value={String(dateDraft.y)}
              onStep={onDateStep}
            />
          </View>
          <Button
            label={t.useDate}
            onPress={onDateUse}
            size="md"
            fontSize={22}
            kind="btn"
            radius={14}
            testID="date-use"
          />
          <Button
            label={t.cancel}
            onPress={onDateCancel}
            variant="link"
            size="sm"
            testID="date-cancel"
          />
        </BottomSheet>
      ) : null}
      {askNames ? (
        <BottomSheet title={a.a_namesTitle} icon="warning" testID="names-sheet">
          <Txt kind="body" color={colors.ink}>
            {a.a_namesBody}
          </Txt>
          <Button
            label={a.a_namesNo}
            onPress={onNamesCancel}
            size="md"
            fontSize={22}
            kind="btn"
            radius={14}
            testID="names-cancel"
          />
          <Button
            label={a.a_namesYes}
            onPress={onNamesConfirm}
            variant="secondary"
            size="sm"
            testID="names-confirm"
          />
        </BottomSheet>
      ) : null}
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingVertical: 12, paddingHorizontal: 16, rowGap: 12 },
  field: { rowGap: 4 },
  input: {
    minHeight: 56,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.outline,
    borderRadius: radii.row,
    paddingHorizontal: 12,
    fontSize: 18,
    color: colors.ink,
  },
  grid: { columnGap: 10, alignItems: 'flex-end' },
  cell: { flex: 1 },
  box: {
    minHeight: 59,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.outline,
    borderRadius: radii.row,
    alignItems: 'center',
    columnGap: 8,
    paddingHorizontal: 10,
  },
  readOnly: { backgroundColor: colors.stepper, borderStyle: 'dashed' },
  fixedNote: { minHeight: 59, justifyContent: 'center' },
  stepper: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.outline,
    borderRadius: radii.row,
    overflow: 'hidden',
  },
  stepBtn: {
    width: 48,
    height: 56,
    backgroundColor: colors.stepper,
    alignItems: 'center',
    justifyContent: 'center',
  },
  option: {
    minHeight: 56,
    borderRadius: radii.row,
    borderWidth: 2,
    alignItems: 'center',
    columnGap: 10,
    paddingHorizontal: 12,
  },
  footer: {
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingTop: 10,
    paddingHorizontal: 16,
    paddingBottom: 16,
    rowGap: 8,
  },
  warn: {
    backgroundColor: colors.amberRow,
    borderWidth: 2,
    borderColor: colors.amberBorder,
    borderRadius: radii.row,
    paddingVertical: 8,
    paddingHorizontal: 10,
    rowGap: 4,
  },
  warnLine: { alignItems: 'flex-start', columnGap: 8 },
  reason: { alignItems: 'center', columnGap: 8 },
  dateCols: { columnGap: 8 },
  dateCol: {
    flex: 1,
    rowGap: 6,
    borderWidth: 1.5,
    borderColor: colors.line,
    borderRadius: 14,
    padding: 6,
  },
  dateStep: {
    height: 56,
    borderRadius: 10,
    backgroundColor: colors.stepper,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default memo(CreateEventScreen);
