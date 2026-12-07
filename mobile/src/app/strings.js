/**
 * Strings for the fatal-error reset (PD-020, owner decision (a)), reviewed
 * by the field-agent persona: neutral wording, no blame, no error text.
 *
 * There is no i18n layer yet, so both languages live here and the screens
 * show Urdu under English (Urdu RTL, numbers LTR).
 * TODO(PD-039): move these into the i18n catalogue and show only the active
 * language.
 *
 * These are fixed texts: error messages, codes or stacks are never shown.
 */
export const FATAL_STRINGS = Object.freeze({
  en: Object.freeze({
    resetNotice: 'The app restarted. Scan the card again.',
    dismiss: 'Close message',
    lockedTitle: 'PakDraw stopped',
    lockedBody:
      'Close the app from Recent apps and open it again. If it stops again, call your supervisor. Registrations already saved are not lost.',
    supervisorContact: 'Supervisor',
  }),
  ur: Object.freeze({
    resetNotice: 'ایپ دوبارہ شروع ہوئی۔ کارڈ دوبارہ اسکین کریں۔',
    dismiss: 'پیغام بند کریں',
    lockedTitle: 'PakDraw رک گئی',
    lockedBody:
      'ایپ بند کر کے دوبارہ کھولیں۔ مسئلہ رہے تو سپروائزر کو بلائیں۔ محفوظ شدہ رجسٹریشن ضائع نہیں ہوئیں۔',
    supervisorContact: 'سپروائزر',
  }),
});
