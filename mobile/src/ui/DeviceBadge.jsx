import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLang } from '../i18n/LangContext';
import Icon from './Icon';
import Ltr from './Ltr';
import Txt from './Txt';
import { colors } from './theme';

/**
 * PD-037 — "Device A03" pill. The code is LTR, Latin. Renders nothing when
 * the device has no code yet (pairing, PD-078).
 */
function DeviceBadge({
  code,
  color = colors.ink,
  borderColor = colors.outline,
  backgroundColor = colors.surface,
  testID = 'device-badge',
}) {
  const { t, dir } = useLang();
  if (!code) {
    return null;
  }
  return (
    <View
      testID={testID}
      style={[
        styles.badge,
        { flexDirection: dir.row, borderColor, backgroundColor },
      ]}
    >
      <Icon name="device" size={18} color={color} />
      <Txt kind="small" color={color}>
        {t.device}
      </Txt>
      <Ltr size={18} color={color} testID={`${testID}-code`}>
        {code}
      </Ltr>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignItems: 'center',
    columnGap: 8,
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1.5,
  },
});

export default memo(DeviceBadge);
