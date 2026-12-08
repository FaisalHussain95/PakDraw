import React, { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useLang } from '../i18n/LangContext';
import Chip, { EligibilityChip } from './Chip';
import FieldValue from './FieldValue';
import Icon from './Icon';
import Txt from './Txt';
import { colors, radii } from './theme';

/** Row frame by confidence state (design `rowSt`). */
export function rowFrame(status) {
  if (status === 'check') {
    return {
      backgroundColor: colors.amberRow,
      borderColor: colors.amberBorder,
      borderWidth: 2,
      borderStyle: 'solid',
    };
  }
  if (status === 'missing') {
    return {
      backgroundColor: colors.surface,
      borderColor: colors.amberInk,
      borderWidth: 2,
      borderStyle: 'dashed',
    };
  }
  return {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderWidth: 1,
    borderStyle: 'solid',
  };
}

/**
 * PD-037 — One confirmation row: label + confidence chip, then the value
 * (or "Tap to enter" / "Not read · optional"), an optional eligibility chip
 * and a pencil when the row is editable ("Check" or "Missing"). The whole
 * row is the tap target; read-only rows do nothing on tap.
 */
function FieldRow({
  label,
  status,
  value,
  mark,
  script = 'latin',
  optional = false,
  eligibility,
  onEdit,
  testID,
}) {
  const { t, dir } = useLang();
  const editable = status === 'check' || status === 'missing';
  const empty = value === null || value === undefined || value === '';
  return (
    <Pressable
      testID={testID}
      onPress={editable && onEdit ? onEdit : undefined}
      disabled={!(editable && onEdit)}
      accessibilityRole={editable && onEdit ? 'button' : undefined}
      accessibilityState={{ disabled: !(editable && onEdit) }}
      style={[styles.row, rowFrame(status)]}
    >
      <View style={[styles.line, { flexDirection: dir.row }]}>
        <View style={styles.flex}>
          <Txt kind="label" bold color={colors.ink2}>
            {label}
          </Txt>
        </View>
        <Chip status={status} testID={testID && `${testID}-chip-${status}`} />
      </View>
      <View style={[styles.line, styles.valueLine, { flexDirection: dir.row }]}>
        {empty ? (
          <Txt kind="body" bold color={colors.amberInk}>
            {optional ? t.optional : t.tapToEnter}
          </Txt>
        ) : (
          <FieldValue
            value={value}
            mark={mark}
            script={script}
            testID={testID && `${testID}-value`}
          />
        )}
        <View style={styles.flex} />
        {eligibility ? (
          <EligibilityChip
            word={eligibility.word}
            n={eligibility.n}
            tone={eligibility.tone}
            icon={eligibility.icon}
            testID={testID && `${testID}-elig`}
          />
        ) : null}
        {editable ? (
          <Icon name="edit" size={22} color={colors.amberInk} />
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    borderRadius: radii.row,
    paddingVertical: 6,
    paddingHorizontal: 12,
    minHeight: 60,
    rowGap: 2,
  },
  line: { alignItems: 'center', columnGap: 8 },
  valueLine: { minHeight: 28 },
  flex: { flex: 1 },
});

export default memo(FieldRow);
