import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLang } from '../i18n/LangContext';
import Icon from './Icon';
import Tpl from './Tpl';
import Txt from './Txt';
import { chipColors, eligibilityColors, radii } from './theme';

/**
 * PD-037 — Confidence chip (colour + icon + word). The words are Read /
 * Matches / Check / Missing / Corrected / Edited: OCR never authenticates a
 * card, so there is no "verified" state.
 */
export const CHIP_STATES = Object.freeze([
  'read',
  'match',
  'check',
  'missing',
  'fixed',
  'edited',
]);

const CHIP_ICON = {
  read: 'chipRead',
  match: 'chipMatch',
  check: 'chipCheck',
  missing: 'chipMissing',
  fixed: 'chipFixed',
  edited: 'chipEdited',
};

function Chip({ status, testID }) {
  const { t, dir } = useLang();
  const c = chipColors[status] || chipColors.read;
  return (
    <View
      testID={testID}
      style={[
        styles.chip,
        {
          flexDirection: dir.row,
          backgroundColor: c.bg,
          borderColor: c.bd,
          borderRadius: radii.chip,
        },
      ]}
    >
      <Icon name={CHIP_ICON[status]} size={16} color={c.fg} />
      <Txt kind="chip" bold color={c.fg} numberOfLines={1}>
        {t[`s_${status}`]}
      </Txt>
    </View>
  );
}

/**
 * Eligibility chip ("Adult {n}+", "Under {n}", "Expired", "In date"). With
 * `n`, `word` is a template and the number renders LTR (D-29).
 */
export const EligibilityChip = memo(function EligibilityChip({
  word,
  n,
  tone,
  icon,
  testID,
}) {
  const { dir, fz } = useLang();
  const c = eligibilityColors[tone] || eligibilityColors.neutral;
  return (
    <View
      testID={testID}
      style={[
        styles.chip,
        styles.eligibility,
        { flexDirection: dir.row, backgroundColor: c.bg, borderColor: c.bd },
      ]}
    >
      {icon ? <Icon name={icon} size={16} color={c.fg} /> : null}
      <Txt kind="chip" bold color={c.fg} numberOfLines={1}>
        {n === undefined || n === null ? (
          word
        ) : (
          <Tpl
            template={word}
            n={n}
            size={fz.chip.size}
            lh={fz.chip.lh}
            color={c.fg}
            testID={testID && `${testID}-n`}
          />
        )}
      </Txt>
    </View>
  );
});

const styles = StyleSheet.create({
  chip: {
    alignItems: 'center',
    columnGap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderWidth: 1.5,
  },
  eligibility: { borderRadius: 8 },
});

export default memo(Chip);
