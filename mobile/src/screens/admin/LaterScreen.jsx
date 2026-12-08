import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useAdminStrings } from '../../i18n/adminStrings';
import Button from '../../ui/Button';
import Icon from '../../ui/Icon';
import ScreenFrame from '../../ui/ScreenFrame';
import Txt from '../../ui/Txt';
import { colors } from '../../ui/theme';
import AdminHeader from './AdminHeader';

/**
 * Stub route for pairing (PD-084 admin side, PD-085 agent "Join an event").
 * Both wait for ADR-0004 rev 2: no QR is drawn and nothing is created.
 */
function LaterScreen({ title, tag, onBack, testID = 'later-screen' }) {
  const a = useAdminStrings();
  return (
    <ScreenFrame testID={testID}>
      <AdminHeader title={title} tag={tag} onBack={onBack} backLabel={a.back} />
      <View style={styles.body}>
        <Icon name="clock" size={48} color={colors.ink2} />
        <Txt kind="h2" bold align="center" testID="later-text">
          {a.x_later}
        </Txt>
      </View>
      <View style={styles.actions}>
        <Button
          label={a.back}
          onPress={onBack}
          variant="secondary"
          size="sm"
          testID="later-back"
        />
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
  actions: { paddingHorizontal: 16, paddingBottom: 20 },
});

export default memo(LaterScreen);
