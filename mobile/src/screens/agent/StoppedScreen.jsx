import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLang } from '../../i18n/LangContext';
import Button from '../../ui/Button';
import Icon from '../../ui/Icon';
import Ltr from '../../ui/Ltr';
import ScreenFrame from '../../ui/ScreenFrame';
import Txt from '../../ui/Txt';
import { colors } from '../../ui/theme';

/**
 * Screen 10 — PakDraw stopped (supervisor needed). Fixed texts only, never
 * an error message or code.
 *
 * `supervisorContact` ({ name, phone }) will come from event setup. Until
 * then the contact box is not shown: no placeholder name or number (same
 * decision as FatalLockedScreen, PD-020). The phone number is LTR.
 * Without `onSupervisorPin` (fatal loop lock, FatalLockedScreen) there is
 * no button: the agent closes and reopens the app.
 */
function StoppedScreen({
  deviceCode,
  supervisorContact = null,
  onSupervisorPin,
  testID = 'stopped-screen',
  contactTestID = 'stopped-contact',
}) {
  const { t, dir } = useLang();
  return (
    <ScreenFrame
      backgroundColor={colors.dark}
      style={styles.body}
      testID={testID}
      accessibilityRole="alert"
    >
      <View style={styles.badge}>
        <Icon name="warning" size={54} color={colors.onWarning} />
      </View>
      <Txt
        kind="h1"
        size={32}
        bold
        color={colors.onDark}
        align="center"
        accessibilityRole="header"
      >
        {t.stopTitle}
      </Txt>
      <Txt kind="body" size={24} bold color={colors.warning} align="center">
        {t.stopBody}
      </Txt>
      {supervisorContact ? (
        <View style={styles.contact} testID={contactTestID}>
          {supervisorContact.name ? (
            <View style={[styles.contactRow, { flexDirection: dir.row }]}>
              <Icon name="person" size={24} color={colors.onDark} />
              <Txt kind="body" size={20} bold color={colors.onDark}>
                {supervisorContact.name}
              </Txt>
            </View>
          ) : null}
          {supervisorContact.phone ? (
            <View style={[styles.contactRow, { flexDirection: dir.row }]}>
              <Icon name="phone" size={24} color={colors.onDark} />
              <Ltr size={20} color={colors.onDark}>
                {supervisorContact.phone}
              </Ltr>
            </View>
          ) : null}
        </View>
      ) : null}
      {deviceCode ? (
        <View style={[styles.device, { flexDirection: dir.row }]}>
          <Txt kind="small" color={colors.onDark2}>
            {t.device}
          </Txt>
          <Ltr size={18} color={colors.onDark} testID="stopped-device">
            {deviceCode}
          </Ltr>
        </View>
      ) : null}
      <View style={styles.flex} />
      {onSupervisorPin ? (
        <Button
          label={t.supPin}
          onPress={onSupervisorPin}
          variant="onDarkOutline"
          size="md"
          fontSize={20}
          kind="btn"
          icon="lock"
          iconSize={24}
          radius={14}
          style={styles.stretch}
          testID="stopped-supervisor"
        />
      ) : null}
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  body: {
    paddingTop: 64,
    paddingHorizontal: 20,
    paddingBottom: 20,
    rowGap: 16,
    alignItems: 'center',
  },
  flex: { flex: 1 },
  stretch: { alignSelf: 'stretch' },
  badge: {
    width: 104,
    height: 104,
    borderRadius: 52,
    backgroundColor: colors.warning,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contact: {
    alignSelf: 'stretch',
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: colors.onDark2,
    borderRadius: 16,
    padding: 16,
    rowGap: 10,
    marginTop: 8,
  },
  contactRow: { alignItems: 'center', columnGap: 10 },
  device: { alignItems: 'center', columnGap: 8 },
});

export default memo(StoppedScreen);
