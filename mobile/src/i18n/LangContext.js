import { createContext, createElement, useContext, useMemo } from 'react';
import { I18nManager } from 'react-native';
import { STRINGS } from './strings';
import { typeScale } from '../ui/theme';

/**
 * PD-039 — Active language of the agent UI (one language at a time).
 *
 * Direction is handled per component, independent of I18nManager: we never
 * call I18nManager.forceRTL. Android may still run the app in RTL layout
 * when the device locale is RTL (`supportsRtl`), so every "start" below is
 * computed against I18nManager.isRTL: the physical side is always right for
 * Urdu and left for English, whatever the device locale.
 */

/** True when the layout engine must mirror what we ask for. */
const mirrored = rtl => rtl !== I18nManager.isRTL;

/** Direction helpers for a language. */
export function directionFor(lang) {
  const rtl = lang === 'ur';
  const m = mirrored(rtl);
  return Object.freeze({
    rtl,
    /** flexDirection of a row whose first child sits on the reading start. */
    row: m ? 'row-reverse' : 'row',
    /** textAlign for the reading start (RN swaps left/right in RTL layout). */
    textStart: m ? 'right' : 'left',
    textEnd: m ? 'left' : 'right',
    /** alignItems / alignSelf for the reading start in a column. */
    alignStart: m ? 'flex-end' : 'flex-start',
    alignEnd: m ? 'flex-start' : 'flex-end',
    writingDirection: rtl ? 'rtl' : 'ltr',
  });
}

/** Physical-left-to-right row, whatever the device locale (keypads, digits). */
export const ltrRow = () => (I18nManager.isRTL ? 'row-reverse' : 'row');

export function buildLang(lang) {
  const code = lang === 'ur' ? 'ur' : 'en';
  return Object.freeze({
    lang: code,
    t: STRINGS[code],
    fz: typeScale[code],
    dir: directionFor(code),
  });
}

const LANG_EN = buildLang('en');
const LangContext = createContext(LANG_EN);

export function LangProvider({ lang = 'en', children }) {
  const value = useMemo(() => buildLang(lang), [lang]);
  return createElement(LangContext.Provider, { value }, children);
}

/** `{ lang, t, fz, dir }` of the active language. */
export function useLang() {
  return useContext(LangContext);
}
