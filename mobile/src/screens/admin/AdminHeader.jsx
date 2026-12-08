import React, { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useLang } from '../../i18n/LangContext';
import Icon from '../../ui/Icon';
import Ltr from '../../ui/Ltr';
import Txt from '../../ui/Txt';
import { colors } from '../../ui/theme';

/**
 * Design screens 11/12 — dark 64 dp admin bar: an outlined tag (Latin,
 * "ADMIN" in both languages, as in the design) and the screen title. An
 * optional back button sits at the reading start (56 dp target).
 */
function AdminHeader({ title, tag = 'ADMIN', onBack, backLabel, testID }) {
  const { dir } = useLang();
  return (
    <View
      style={[
        styles.bar,
        { flexDirection: dir.row },
        onBack ? styles.withBack : styles.plain,
      ]}
      testID={testID}
    >
      {onBack ? (
        <Pressable
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel={backLabel}
          testID="admin-back"
          style={styles.back}
        >
          <Icon
            name="chevronBack"
            size={28}
            color={colors.onDark}
            rtl={dir.rtl}
          />
        </Pressable>
      ) : null}
      {tag ? (
        <View style={styles.tag}>
          <Ltr size={13} lh={1.2} color={colors.onDark}>
            {tag}
          </Ltr>
        </View>
      ) : null}
      <View style={styles.flex}>
        <Txt
          kind="h2"
          bold
          color={colors.onDark}
          numberOfLines={1}
          accessibilityRole="header"
        >
          {title}
        </Txt>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    height: 64,
    alignItems: 'center',
    columnGap: 10,
    backgroundColor: colors.dark,
  },
  plain: { paddingHorizontal: 16 },
  withBack: { paddingHorizontal: 4 },
  back: {
    width: 56,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tag: {
    borderWidth: 1.5,
    borderColor: colors.onDark,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  flex: { flex: 1 },
});

export default memo(AdminHeader);
