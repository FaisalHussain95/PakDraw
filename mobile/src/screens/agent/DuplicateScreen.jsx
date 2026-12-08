import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLang } from '../../i18n/LangContext';
import Button from '../../ui/Button';
import Icon from '../../ui/Icon';
import Ltr from '../../ui/Ltr';
import ScreenFrame from '../../ui/ScreenFrame';
import TicketNumber from '../../ui/TicketNumber';
import Txt from '../../ui/Txt';
import { colors } from '../../ui/theme';

/**
 * Screen 5 — Duplicate alert, shown BEFORE the form (PD-036). PLAN §1
 * target: T-dup (< 200 ms from stable ID to verdict). Shows the existing
 * ticket number and the device that registered it, nothing else: no name,
 * ID or date of birth.
 */
function DuplicateScreen({ dup, onNext, onSupervisor }) {
  const { t, dir } = useLang();
  return (
    <ScreenFrame
      backgroundColor={colors.dark}
      style={styles.body}
      testID="duplicate-screen"
      accessibilityRole="alert"
    >
      <View style={styles.center}>
        <View style={styles.badge}>
          <Icon name="duplicate" size={52} color={colors.onDark} />
        </View>
      </View>
      <Txt
        kind="h1"
        size={34}
        bold
        color={colors.onDark}
        align="center"
        accessibilityRole="header"
      >
        {dup.justNow ? t.dupJust : t.dupTitle}
      </Txt>
      <View style={styles.card}>
        <Txt kind="body" bold color={colors.ink2}>
          {t.ticketWord}
        </Txt>
        <TicketNumber
          number={dup.ticket}
          variant="dup"
          color={colors.ink}
          testID="dup-ticket"
        />
        <View style={[styles.device, { flexDirection: dir.row }]}>
          <Icon name="device" size={20} color={colors.ink2} />
          <Txt kind="body" color={colors.ink2}>
            {t.regPre}
          </Txt>
          <Ltr size={dir.rtl ? 19 : 18} testID="dup-device">
            {dup.device}
          </Ltr>
          {t.regPost ? (
            <Txt kind="body" color={colors.ink2}>
              {t.regPost}
            </Txt>
          ) : null}
        </View>
      </View>
      <View style={styles.flex} />
      <Button
        label={t.nextP}
        onPress={onNext}
        variant="onDark"
        iconAfter="arrowNext"
        testID="dup-next"
      />
      <Button
        label={t.supervisor}
        onPress={onSupervisor}
        variant="onDarkOutline"
        size="sm"
        icon="person"
        testID="dup-supervisor"
      />
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  body: {
    paddingTop: 32,
    paddingHorizontal: 20,
    paddingBottom: 20,
    rowGap: 20,
  },
  center: { alignItems: 'center' },
  badge: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: colors.darkRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    padding: 20,
    alignItems: 'center',
    rowGap: 6,
  },
  device: { alignItems: 'center', columnGap: 8, marginTop: 6 },
  flex: { flex: 1 },
});

export default memo(DuplicateScreen);
