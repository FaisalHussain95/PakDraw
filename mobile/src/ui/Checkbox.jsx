import React, { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useLang } from '../i18n/LangContext';
import Icon from './Icon';
import Txt from './Txt';
import { colors } from './theme';

/**
 * PD-037 item 6 (D-28) — Required tick box, styled like the design's admin
 * "I understand": 28 dp box, dark fill and white tick when ticked, the whole
 * row (>= 48 dp) is the target.
 */
function Checkbox({ checked, onToggle, label, color = colors.ink, testID }) {
  const { dir } = useLang();
  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={label}
      testID={testID}
      style={[styles.row, { flexDirection: dir.row }]}
    >
      <View
        style={[
          styles.box,
          {
            borderColor: color,
            backgroundColor: checked ? color : colors.surface,
          },
        ]}
        testID={testID && `${testID}-box`}
      >
        {checked ? <Icon name="tick" size={20} color={colors.surface} /> : null}
      </View>
      <View style={styles.label}>
        <Txt kind="body" bold color={color}>
          {label}
        </Txt>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 48, alignItems: 'center', columnGap: 10 },
  box: {
    width: 28,
    height: 28,
    borderRadius: 6,
    borderWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { flex: 1 },
});

export default memo(Checkbox);
