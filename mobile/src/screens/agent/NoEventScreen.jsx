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
 * PD-082 / PD-019 — The phone cannot register yet. Fixed texts only, never
 * an error message or code; no fictitious event or device code.
 *  - 'none': PakStore.getActiveEvent() is null (no event joined; pairing,
 *    PakEvent, is not built yet).
 *  - 'notSecure': E_DEVICE_NOT_SECURE (no screen lock, ADR-0004 §4.1, H1).
 *  - 'unavailable': the native store could not be read (any other code, or
 *    the module is missing).
 * "Try again" re-reads the active event.
 */
const TEXT = {
  none: ['noEventTitle', 'noEventBody'],
  notSecure: ['notSecureTitle', 'errNotSecure'],
  unavailable: ['unavailableTitle', 'unavailableBody'],
};

function NoEventScreen({ variant = 'none', onRetry }) {
  const { t } = useLang();
  const [title, body] = TEXT[variant] || TEXT.unavailable;
  return (
    <ScreenFrame style={styles.body} testID={`no-event-${variant}`}>
      <Ltr size={18}>PakDraw</Ltr>
      <View style={styles.badge}>
        <Icon
          name={variant === 'none' ? 'info' : 'warning'}
          size={48}
          color={colors.onDark}
        />
      </View>
      <Txt kind="h1" bold align="center" accessibilityRole="header">
        {t[title]}
      </Txt>
      <Txt kind="body" size={20} color={colors.ink2} align="center">
        {t[body]}
      </Txt>
      <View style={styles.flex} />
      {onRetry ? (
        <Button
          label={t.retry}
          onPress={onRetry}
          variant="secondary"
          style={styles.stretch}
          testID="no-event-retry"
        />
      ) : null}
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  body: {
    paddingTop: 40,
    paddingHorizontal: 20,
    paddingBottom: 20,
    rowGap: 16,
    alignItems: 'center',
  },
  flex: { flex: 1 },
  stretch: { alignSelf: 'stretch' },
  badge: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: colors.dark,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default memo(NoEventScreen);
