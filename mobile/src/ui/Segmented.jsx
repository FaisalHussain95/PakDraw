import React, { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useLang } from '../i18n/LangContext';
import Chip from './Chip';
import { rowFrame } from './FieldRow';
import FieldValue from './FieldValue';
import Icon from './Icon';
import Txt from './Txt';
import { colors, radii } from './theme';

/**
 * PD-037 — Keyboard-free choice row (Father/Husband, M/F). Each option is a
 * 56 dp button with a radio mark and a word. `stack` puts the options under
 * the label (relation row, with the read name as `sub`); otherwise they sit
 * next to it in a 176 dp group (gender row).
 */
function Segmented({
  label,
  labelColor = colors.ink2,
  status,
  options,
  value,
  onChange,
  stack = false,
  sub,
  testID,
}) {
  const { dir } = useLang();
  return (
    <View
      testID={testID}
      style={[
        styles.row,
        rowFrame(status),
        stack ? styles.column : { flexDirection: dir.row },
      ]}
    >
      <View
        style={[
          styles.head,
          stack
            ? [styles.headStack, { flexDirection: dir.row }]
            : [styles.headSide, { alignItems: dir.alignStart }],
        ]}
      >
        <Txt kind="label" bold color={labelColor}>
          {label}
        </Txt>
        <Chip status={status} testID={testID && `${testID}-chip-${status}`} />
      </View>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
        style={[
          styles.group,
          { flexDirection: dir.row },
          stack ? styles.groupStack : styles.groupSide,
        ]}
      >
        {options.map(o => {
          const on = o.key === value;
          return (
            <Pressable
              key={o.key}
              onPress={() => onChange(o.key)}
              accessibilityRole="radio"
              accessibilityState={{ selected: on, checked: on }}
              testID={testID && `${testID}-${o.key}`}
              style={[
                styles.opt,
                {
                  flexDirection: dir.row,
                  backgroundColor: on ? colors.primary : colors.surface,
                  borderColor: on ? colors.primary : colors.outline,
                },
              ]}
            >
              <Icon
                name={on ? 'radioOn' : 'radioOff'}
                size={18}
                color={on ? colors.onPrimary : colors.ink}
              />
              <Txt
                kind="body"
                bold
                color={on ? colors.onPrimary : colors.ink}
                numberOfLines={1}
              >
                {o.label}
              </Txt>
            </Pressable>
          );
        })}
      </View>
      {sub ? (
        <View style={{ alignItems: dir.alignStart }}>
          <FieldValue value={sub} testID={testID && `${testID}-sub`} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    borderRadius: radii.row,
    paddingVertical: 6,
    paddingHorizontal: 12,
    gap: 6,
  },
  column: { flexDirection: 'column' },
  head: { columnGap: 8, rowGap: 4, minWidth: 0 },
  headStack: { alignItems: 'center' },
  headSide: { flex: 1, flexDirection: 'column' },
  group: { columnGap: 8 },
  groupStack: { width: '100%' },
  groupSide: { width: 176 },
  opt: {
    flex: 1,
    minHeight: 56,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    columnGap: 6,
    paddingHorizontal: 6,
  },
});

export default memo(Segmented);
