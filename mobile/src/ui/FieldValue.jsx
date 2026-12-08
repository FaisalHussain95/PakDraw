import React, { memo } from 'react';
import { StyleSheet, Text } from 'react-native';
import Ltr from './Ltr';
import { colors, fonts, lineHeight } from './theme';

/**
 * PD-037 — An extracted field value. Digits, IDs, dates and Latin names are
 * LTR in the Latin font; an Urdu name is RTL in Nastaliq, whatever the UI
 * language. `mark` is the tail of the value that native corrected (shown
 * underlined in the "Corrected" colours).
 */
function FieldValue({ value, mark, script = 'latin', size = 22, testID }) {
  if (script === 'urdu') {
    return (
      <Text
        testID={testID}
        style={[
          styles.urdu,
          { fontSize: size, lineHeight: lineHeight(size, 1.9) },
        ]}
      >
        {value}
      </Text>
    );
  }
  return (
    <Ltr size={size} lh={1.3} testID={testID}>
      {value}
      {mark ? <Text style={styles.mark}>{mark}</Text> : null}
    </Ltr>
  );
}

const styles = StyleSheet.create({
  urdu: {
    fontFamily: fonts.urduBold,
    fontWeight: '700',
    color: colors.ink,
    writingDirection: 'rtl',
  },
  mark: {
    color: colors.fixedInk,
    backgroundColor: colors.fixedSoft,
    textDecorationLine: 'underline',
  },
});

export default memo(FieldValue);
