import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLang } from '../i18n/LangContext';
import Icon from './Icon';
import Txt from './Txt';
import { colors, radii } from './theme';

/**
 * PD-037 — Bottom sheet drawn over its parent screen (no Modal, so it stays
 * inside the FLAG_SECURE window and the test renderer). The backdrop is not
 * a dismiss target: the sheet has its own Cancel, so a stray tap does not
 * throw away an edit.
 */
function BottomSheet({ title, icon, children, testID }) {
  const { dir } = useLang();
  return (
    <View style={styles.backdrop} testID={testID && `${testID}-backdrop`}>
      <View
        style={styles.sheet}
        accessibilityViewIsModal
        accessibilityLabel={title}
        testID={testID}
      >
        <View style={[styles.head, { flexDirection: dir.row }]}>
          {icon ? <Icon name={icon} size={26} color={colors.ink} /> : null}
          <Txt kind="h2" bold accessibilityRole="header">
            {title}
          </Txt>
        </View>
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15,20,25,0.6)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.sheet,
    borderTopRightRadius: radii.sheet,
    paddingTop: 20,
    paddingHorizontal: 16,
    paddingBottom: 16,
    rowGap: 14,
  },
  head: { alignItems: 'center', columnGap: 10 },
});

export default memo(BottomSheet);
