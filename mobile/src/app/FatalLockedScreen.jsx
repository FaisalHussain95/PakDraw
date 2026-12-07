import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import BilingualText from './BilingualText';
import { FATAL_STRINGS } from './strings';

/**
 * Static screen shown by the loop guard (more than 3 fatal errors in 60 s).
 * Fixed text only, no action: the agent closes and reopens the app.
 *
 * `supervisorContact` slot: the supervisor's name/phone will come from event
 * setup, which does not exist yet. TODO(event setup): pass it from the
 * active event. Until then nothing is shown; no placeholder number.
 */
export default function FatalLockedScreen({ supervisorContact = null }) {
  return (
    <View style={styles.container} testID="fatal-locked-screen">
      <Text style={styles.title} accessibilityRole="header">
        {FATAL_STRINGS.en.lockedTitle}
      </Text>
      <Text style={[styles.title, styles.rtl]}>
        {FATAL_STRINGS.ur.lockedTitle}
      </Text>
      <View style={styles.body}>
        <BilingualText
          en={FATAL_STRINGS.en.lockedBody}
          ur={FATAL_STRINGS.ur.lockedBody}
          style={styles.bodyText}
          testID="fatal-locked-body"
        />
      </View>
      {supervisorContact ? (
        <View style={styles.contact} testID="supervisor-contact-slot">
          <Text style={styles.bodyText}>
            {FATAL_STRINGS.en.supervisorContact} /{' '}
            {FATAL_STRINGS.ur.supervisorContact}
          </Text>
          {/* Phone numbers are always LTR, also in Urdu UI. */}
          <Text style={[styles.contactValue, styles.ltr]}>
            {supervisorContact}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    padding: 24,
    backgroundColor: '#FFFFFF',
  },
  title: { fontSize: 24, fontWeight: '600', color: '#1A1A1A' },
  rtl: { writingDirection: 'rtl', textAlign: 'right', marginTop: 4 },
  ltr: { writingDirection: 'ltr' },
  body: { marginTop: 16 },
  bodyText: { fontSize: 20, lineHeight: 28, color: '#1A1A1A' },
  contact: { marginTop: 24 },
  contactValue: { fontSize: 22, fontWeight: '600', color: '#1A1A1A' },
});
