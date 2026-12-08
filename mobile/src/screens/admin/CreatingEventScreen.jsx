import React, { memo } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useAdminStrings } from '../../i18n/adminStrings';
import ScreenFrame from '../../ui/ScreenFrame';
import Txt from '../../ui/Txt';
import { colors } from '../../ui/theme';
import AdminHeader from './AdminHeader';

/**
 * PD-083 AC4 — Event creation in progress: the keys are created natively
 * (PD-078 AC2), which can take several seconds on a low-end phone. No back
 * or cancel: creation is all or nothing, and the result screen follows.
 */
function CreatingEventScreen() {
  const a = useAdminStrings();
  return (
    <ScreenFrame testID="creating-event-screen">
      <AdminHeader title={a.a_new} />
      <View style={styles.body} accessibilityLiveRegion="polite">
        <ActivityIndicator size="large" color={colors.primary} />
        <Txt kind="h2" bold align="center" accessibilityRole="header">
          {a.a_creating}
        </Txt>
        <Txt kind="body" color={colors.ink2} align="center">
          {a.a_creatingSub}
        </Txt>
      </View>
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  body: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    rowGap: 16,
  },
});

export default memo(CreatingEventScreen);
