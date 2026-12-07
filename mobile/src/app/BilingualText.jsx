import React from 'react';
import { StyleSheet, Text } from 'react-native';

/**
 * Interim bilingual text until PD-039: English, then Urdu under it,
 * right-aligned and RTL. Digits inside the Urdu text stay LTR (Unicode
 * bidi keeps European digits LTR in an RTL run).
 */
export default function BilingualText({ en, ur, style, testID }) {
  return (
    <>
      <Text style={[styles.en, style]} testID={testID && `${testID}-en`}>
        {en}
      </Text>
      <Text style={[styles.ur, style]} testID={testID && `${testID}-ur`}>
        {ur}
      </Text>
    </>
  );
}

const styles = StyleSheet.create({
  en: { writingDirection: 'ltr', textAlign: 'left' },
  ur: { writingDirection: 'rtl', textAlign: 'right', marginTop: 6 },
});
