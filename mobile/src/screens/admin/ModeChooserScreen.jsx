import React, { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useAdminStrings } from '../../i18n/adminStrings';
import { useLang } from '../../i18n/LangContext';
import Icon from '../../ui/Icon';
import Ltr from '../../ui/Ltr';
import ScreenFrame from '../../ui/ScreenFrame';
import Tpl from '../../ui/Tpl';
import Txt from '../../ui/Txt';
import { colors, radii, touch } from '../../ui/theme';

/**
 * PD-082 — First launch: exactly two actions, "Create an event" and "Join an
 * event" (AC1), and no path to the registration screens. Large cards in the
 * design's button style (primary filled / secondary outlined).
 */
const Choice = memo(function Choice({
  title,
  sub,
  icon,
  primary,
  onPress,
  testID,
}) {
  const { dir } = useLang();
  const fg = primary ? colors.onPrimary : colors.primary;
  const subColor = primary ? colors.onPrimary : colors.ink2;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      testID={testID}
      style={({ pressed }) => [
        styles.choice,
        { flexDirection: dir.row },
        primary ? styles.primary : styles.secondary,
        pressed ? styles.pressed : null,
      ]}
    >
      <Icon name={icon} size={32} color={fg} />
      <View style={styles.flex}>
        <Txt kind="btn" bold color={fg}>
          {title}
        </Txt>
        <Txt kind="small" color={subColor}>
          {sub}
        </Txt>
      </View>
      <Icon name="arrowNext" size={26} color={fg} rtl={dir.rtl} />
    </Pressable>
  );
});

function ModeChooserScreen({ onCreate, onJoin }) {
  const a = useAdminStrings();
  return (
    <ScreenFrame testID="mode-chooser-screen">
      <View style={styles.head}>
        <Ltr size={22} lh={1.25} align="center">
          PakDraw
        </Ltr>
        <Txt
          kind="h1"
          bold
          align="center"
          accessibilityRole="header"
          testID="chooser-title"
        >
          {a.c_title}
        </Txt>
      </View>
      <View style={styles.flex} />
      <View style={styles.actions}>
        <Choice
          primary
          icon="device"
          title={a.c_create}
          sub={
            <Tpl
              template={a.c_createSub}
              n="A01"
              size={15}
              lh={1.3}
              color={colors.onPrimary}
              testID="chooser-admin-code"
            />
          }
          onPress={onCreate}
          testID="chooser-create"
        />
        <Choice
          icon="camera"
          title={a.c_join}
          sub={a.c_joinSub}
          onPress={onJoin}
          testID="chooser-join"
        />
      </View>
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  head: { paddingTop: 32, paddingHorizontal: 20, rowGap: 16 },
  actions: { paddingHorizontal: 16, paddingBottom: 20, rowGap: 12 },
  choice: {
    minHeight: touch.start + 16,
    borderRadius: radii.button,
    alignItems: 'center',
    columnGap: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  primary: { backgroundColor: colors.primary },
  secondary: {
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.primary,
  },
  pressed: { opacity: 0.85 },
});

export default memo(ModeChooserScreen);
