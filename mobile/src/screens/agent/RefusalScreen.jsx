import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLang } from '../../i18n/LangContext';
import Button from '../../ui/Button';
import Icon from '../../ui/Icon';
import ScreenFrame from '../../ui/ScreenFrame';
import Tpl from '../../ui/Tpl';
import Txt from '../../ui/Txt';
import { colors } from '../../ui/theme';

/**
 * Screen 7 — Not eligible. Reasons: under18, expired, limit (per-person
 * cap) and photo (D-28: the person does not match the card photo). Nothing
 * is saved; AgentFlow logs the reason code only. The under-age text is a
 * template filled with the event's `majorityAge` (D-29), number LTR.
 */
export const REFUSAL_REASONS = Object.freeze([
  'under18',
  'expired',
  'limit',
  'photo',
]);

const REASON = {
  under18: { icon: 'person', text: 'r_under18' },
  expired: { icon: 'calendarX', text: 'r_expired' },
  limit: { icon: 'ticket', text: 'r_limit' },
  photo: { icon: 'person', text: 'r_photo' },
};

function RefusalScreen({ reason, majorityAge, onNext }) {
  const { t, dir, fz } = useLang();
  const r = REASON[reason] || REASON.under18;
  return (
    <ScreenFrame
      style={styles.body}
      testID={`refusal-screen-${reason}`}
      accessibilityRole="alert"
    >
      <View style={styles.center}>
        <View style={styles.badge}>
          <Icon name="refuse" size={56} color={colors.amberInk} />
        </View>
      </View>
      <Txt kind="h1" size={34} bold align="center" accessibilityRole="header">
        {t.notEligible}
      </Txt>
      <View style={[styles.card, { flexDirection: dir.row }]}>
        <Icon name={r.icon} size={28} color={colors.amberDeep} />
        <View style={styles.flex}>
          <Txt
            kind="body"
            size={20}
            bold
            color={colors.amberDeep}
            testID="refusal-text"
          >
            {reason === 'under18' ? (
              <Tpl
                template={t.r_under18}
                n={majorityAge}
                size={20}
                lh={fz.body.lh}
                color={colors.amberDeep}
                testID="refusal-age"
              />
            ) : (
              t[r.text]
            )}
          </Txt>
        </View>
      </View>
      <Txt kind="small" color={colors.ink2} align="center">
        {t.notSavedNote}
      </Txt>
      <View style={styles.flex} />
      <Button
        label={t.nextP}
        onPress={onNext}
        iconAfter="arrowNext"
        testID="refusal-next"
      />
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  body: {
    paddingTop: 48,
    paddingHorizontal: 20,
    paddingBottom: 20,
    rowGap: 20,
  },
  center: { alignItems: 'center' },
  flex: { flex: 1 },
  badge: {
    width: 104,
    height: 104,
    borderRadius: 52,
    backgroundColor: colors.amberSoft,
    borderWidth: 3,
    borderColor: colors.amberBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    backgroundColor: colors.amberRow,
    borderWidth: 2,
    borderColor: colors.amberBorder,
    borderRadius: 16,
    padding: 16,
    alignItems: 'flex-start',
    columnGap: 12,
  },
});

export default memo(RefusalScreen);
