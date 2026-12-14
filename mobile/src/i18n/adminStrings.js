import { useLang } from './LangContext';

/**
 * PD-082 / PD-083 / PD-086 / PD-091 — Admin-shell strings, EN and UR.
 *
 * DEV-ONLY MODULE for now: required only through the admin router, which
 * App.jsx loads behind a literal `__DEV__ ? require(…) : null`, so Metro
 * drops this table from the field bundle (scripts/check-field-bundle.js
 * checks for its markers). Move it into strings.js when the admin UI ships
 * in the field build.
 *
 * Design screen 11 keys (a_*) are copied from the approved design, with the
 * owner's changes: no "Accept expired cards" row (D-36) and a fixed,
 * read-only "Tickets per person" (D-28). Everything else was written for the
 * shell and is not in the design.
 *
 * URDU IS A DRAFT, NEEDS NATIVE-SPEAKER REVIEW (PD-039).
 *
 * Templates: `{n}` is filled by <Tpl> with an LTR number or device code.
 * Wording: nothing here may say a card is verified or authentic.
 */
export const ADMIN_STRINGS = Object.freeze({
  en: Object.freeze({
    // Mode chooser (PD-082)
    c_title: 'What will this phone do?',
    c_create: 'Create an event',
    c_createSub: 'This phone becomes the admin phone, device {n}.',
    c_join: 'Join an event',
    c_joinSub: 'Scan the admin phone, then register participants.',
    // Create event (design screen 11, PD-083)
    a_new: 'New event',
    a_name: 'Event name',
    a_date: 'Date',
    a_minAge: 'Minimum age',
    a_max: 'Tickets per person',
    a_maxFixed: 'Fixed for every event',
    a_public: 'Public screen shows',
    a_ticketOnly: 'Ticket number only',
    a_showNames: 'Ticket number + name',
    a_default: 'Default',
    a_optin: 'Opt-in',
    a_warn: "If you lose this phone, this event's data cannot be recovered.",
    a_ack: 'I understand',
    a_create: 'Create event',
    a_needName: 'Enter the event name to continue',
    a_nameLong: 'Event name: {n} characters at most',
    a_nameBad: 'Remove line breaks and special characters from the name',
    a_needAck: 'Tick "I understand" to continue',
    a_dateSheet: 'Event date',
    a_namesTitle: 'Show names in public?',
    a_namesBody:
      "Winners' names will be shown in public next to their ticket number. Ticket number only is safer.",
    a_namesYes: 'Show names',
    a_namesNo: 'Keep ticket number only',
    a_creating: 'Creating the event keys…',
    a_creatingSub: 'This can take several seconds. Keep the app open.',
    a_errNotSecure: 'Set a screen lock on this phone, then try again.',
    a_errNoHw: 'This phone cannot protect the event keys. Use another phone.',
    a_errCreate: 'The event was not created. Try again.',
    a_errOldAndroid:
      'The admin phone needs Android 11 or later. Use another phone.',
    a_errAuth: 'The phone unlock was cancelled. Nothing was created.',
    a_errExists: 'This phone already has an event.',
    back: 'Back',
    // Admin home (PD-086, V1 scope)
    h_total: 'registered in total',
    h_devices: 'Devices',
    h_thisPhone: 'This phone',
    h_registered: 'registered',
    h_lastBatch: 'Last batch',
    h_noBatch: 'No batch yet',
    h_noPaired: 'No paired device yet',
    h_registerAs: 'Register as {n}',
    h_regPaused:
      'Registration on this phone is paused during the draw and the prize hand-over.',
    h_pair: 'Pair a device',
    h_tools: 'Supervisor tools',
    h_adminHome: 'Admin home',
    // Not built yet (PD-084 / PD-085 wait for ADR-0004 rev 2)
    x_later: 'Pairing comes in a later build.',
    // Supervisor gate and tools (PD-070, PD-091)
    sv_wrongPin: 'Wrong PIN. Try again.',
    sv_locked: 'Too many wrong PINs. Try again in {n} seconds.',
    sv_authExpired: 'The supervisor PIN was not confirmed. Try again.',
    sv_lookTitle: 'Manual lookup lock',
    sv_lookBody: 'Lets this device check numbers by hand again.',
    sv_lookReset: 'Reset lookup lock',
    sv_lookDone: 'Lookup lock reset on this device.',
    sv_lookFail: 'Not reset. Try again.',
    sv_abTitle: 'Abandon event',
    sv_abBody: 'Removes this event from this phone.',
    sv_abAdminLater: 'Not available on the admin phone in V1.',
    sv_done: 'Done',
    // Abandon event, agent device (PD-092 AC1, D-25)
    ab_warn:
      'This deletes the event keys and every registration on this phone. Registrations not yet sent to the admin will be lost. This cannot be undone.',
    ab_type: 'To confirm, type this device code:',
    ab_needType: 'Type the device code to continue',
    ab_confirm: 'Abandon event',
    ab_working: 'Removing the event from this phone…',
    ab_fail: 'The event was not removed. Try again.',
    // Admin PIN lock and PINs (PD-086 AC5b, PD-070 AC2/AC7, PD-083 AC1)
    ap_title: 'Admin PIN',
    ap_hint: 'Enter the admin PIN to open admin home.',
    ap_current: 'Enter the current admin PIN to change it.',
    ap_change: 'Change admin PIN',
    ap_new: 'New admin PIN',
    ap_newHint: 'Choose the admin PIN for this event.',
    ap_changed: 'Admin PIN changed.',
    ap_supNew: 'Supervisor PIN',
    ap_supNewHint: 'Supervisor: choose the supervisor PIN for this event.',
    ap_again: 'Type the same PIN again',
    ap_mismatch: 'The two PINs were not the same. Start again.',
    ap_reused:
      'This PIN is already used for another role. Choose a different PIN.',
    ap_paused: 'PIN changes are paused. Try again in a few minutes.',
    ap_expired: 'Not confirmed in time. Start again.',
    ap_failed: 'That did not work. Try again.',
    ap_notSecure: 'Set a screen lock on this phone, then try again.',
    ap_pending: 'The PINs of this event are not set.',
  }),
  // DRAFT, needs native-speaker review.
  ur: Object.freeze({
    c_title: 'یہ فون کیا کرے گا؟',
    c_create: 'نیا ایونٹ بنائیں',
    c_createSub: 'یہ فون ایڈمن فون بنے گا، ڈیوائس {n}۔',
    c_join: 'ایونٹ میں شامل ہوں',
    c_joinSub: 'ایڈمن فون اسکین کریں، پھر شرکاء کی رجسٹریشن کریں۔',
    a_new: 'نیا ایونٹ',
    a_name: 'ایونٹ کا نام',
    a_date: 'تاریخ',
    a_minAge: 'کم از کم عمر',
    a_max: 'فی شخص ٹکٹ',
    a_maxFixed: 'ہر ایونٹ کے لیے مقرر',
    a_public: 'عوامی اسکرین پر',
    a_ticketOnly: 'صرف ٹکٹ نمبر',
    a_showNames: 'ٹکٹ نمبر + نام',
    a_default: 'ڈیفالٹ',
    a_optin: 'اختیاری',
    a_warn: 'یہ فون گم ہو گیا تو اس ایونٹ کا ڈیٹا واپس نہیں آ سکے گا۔',
    a_ack: 'میں سمجھ گیا',
    a_create: 'ایونٹ بنائیں',
    a_needName: 'آگے بڑھنے کے لیے ایونٹ کا نام درج کریں',
    a_nameLong: 'ایونٹ کا نام: زیادہ سے زیادہ {n} حروف',
    a_nameBad: 'نام سے لائن بریک اور خاص علامات ہٹائیں',
    a_needAck: 'آگے بڑھنے کے لیے "میں سمجھ گیا" پر نشان لگائیں',
    a_dateSheet: 'ایونٹ کی تاریخ',
    a_namesTitle: 'نام عوامی طور پر دکھائیں؟',
    a_namesBody:
      'جیتنے والوں کے نام ان کے ٹکٹ نمبر کے ساتھ عوامی طور پر دکھائے جائیں گے۔ صرف ٹکٹ نمبر زیادہ محفوظ ہے۔',
    a_namesYes: 'نام دکھائیں',
    a_namesNo: 'صرف ٹکٹ نمبر رکھیں',
    a_creating: 'ایونٹ کی چابیاں بن رہی ہیں…',
    a_creatingSub: 'اس میں چند سیکنڈ لگ سکتے ہیں۔ ایپ کھلی رکھیں۔',
    a_errNotSecure: 'اس فون پر اسکرین لاک لگائیں، پھر دوبارہ کوشش کریں۔',
    a_errNoHw:
      'یہ فون ایونٹ کی چابیاں محفوظ نہیں رکھ سکتا۔ دوسرا فون استعمال کریں۔',
    a_errCreate: 'ایونٹ نہیں بنا۔ دوبارہ کوشش کریں۔',
    a_errOldAndroid:
      'ایڈمن فون کے لیے اینڈرائیڈ 11 یا نیا ضروری ہے۔ دوسرا فون استعمال کریں۔',
    a_errAuth: 'فون کا لاک کھولنا منسوخ ہوا۔ کچھ نہیں بنا۔',
    a_errExists: 'اس فون پر پہلے سے ایک ایونٹ موجود ہے۔',
    back: 'واپس',
    h_total: 'کل رجسٹریشن',
    h_devices: 'ڈیوائسز',
    h_thisPhone: 'یہ فون',
    h_registered: 'رجسٹرڈ',
    h_lastBatch: 'آخری بیچ',
    h_noBatch: 'ابھی کوئی بیچ نہیں',
    h_noPaired: 'ابھی کوئی ڈیوائس نہیں جڑی',
    h_registerAs: '{n} کے طور پر رجسٹریشن',
    h_regPaused:
      'قرعہ اندازی اور انعام کی حوالگی کے دوران اس فون پر رجسٹریشن بند ہے۔',
    h_pair: 'ڈیوائس جوڑیں',
    h_tools: 'سپروائزر ٹولز',
    h_adminHome: 'ایڈمن ہوم',
    x_later: 'ڈیوائس جوڑنے کی سہولت اگلے ورژن میں آئے گی۔',
    sv_wrongPin: 'غلط پن۔ دوبارہ کوشش کریں۔',
    sv_locked: 'بہت زیادہ غلط پن۔ {n} سیکنڈ بعد دوبارہ کوشش کریں۔',
    sv_authExpired: 'سپروائزر پن کی تصدیق نہیں ہوئی۔ دوبارہ کوشش کریں۔',
    sv_lookTitle: 'دستی اندراج کا لاک',
    sv_lookBody: 'اس ڈیوائس پر دوبارہ دستی نمبر چیک ہو سکیں گے۔',
    sv_lookReset: 'لاک ختم کریں',
    sv_lookDone: 'اس ڈیوائس پر لاک ختم ہو گیا۔',
    sv_lookFail: 'لاک ختم نہیں ہوا۔ دوبارہ کوشش کریں۔',
    sv_abTitle: 'ایونٹ چھوڑ دیں',
    sv_abBody: 'یہ ایونٹ اس فون سے ہٹا دیتا ہے۔',
    sv_abAdminLater: 'ورژن 1 میں ایڈمن فون پر دستیاب نہیں۔',
    sv_done: 'مکمل',
    ab_warn:
      'اس سے اس فون پر ایونٹ کی چابیاں اور تمام رجسٹریشنز مٹ جائیں گی۔ جو رجسٹریشنز ایڈمن کو نہیں بھیجی گئیں وہ ضائع ہو جائیں گی۔ یہ واپس نہیں ہو سکتا۔',
    ab_type: 'تصدیق کے لیے یہ ڈیوائس کوڈ لکھیں:',
    ab_needType: 'آگے بڑھنے کے لیے ڈیوائس کوڈ لکھیں',
    ab_confirm: 'ایونٹ چھوڑ دیں',
    ab_working: 'ایونٹ اس فون سے ہٹایا جا رہا ہے…',
    ab_fail: 'ایونٹ نہیں ہٹا۔ دوبارہ کوشش کریں۔',
    // DRAFT, needs native-speaker review.
    ap_title: 'ایڈمن پن',
    ap_hint: 'ایڈمن ہوم کھولنے کے لیے ایڈمن پن درج کریں۔',
    ap_current: 'تبدیل کرنے کے لیے موجودہ ایڈمن پن درج کریں۔',
    ap_change: 'ایڈمن پن تبدیل کریں',
    ap_new: 'نیا ایڈمن پن',
    ap_newHint: 'اس ایونٹ کے لیے ایڈمن پن چنیں۔',
    ap_changed: 'ایڈمن پن تبدیل ہو گیا۔',
    ap_supNew: 'سپروائزر پن',
    ap_supNewHint: 'سپروائزر: اس ایونٹ کے لیے سپروائزر پن چنیں۔',
    ap_again: 'وہی پن دوبارہ درج کریں',
    ap_mismatch: 'دونوں پن ایک جیسے نہیں تھے۔ دوبارہ شروع کریں۔',
    ap_reused: 'یہ پن کسی اور کردار کا ہے۔ کوئی دوسرا پن چنیں۔',
    ap_paused: 'پن کی تبدیلی رکی ہوئی ہے۔ چند منٹ بعد دوبارہ کوشش کریں۔',
    ap_expired: 'وقت پر تصدیق نہیں ہوئی۔ دوبارہ شروع کریں۔',
    ap_failed: 'یہ کام نہیں ہوا۔ دوبارہ کوشش کریں۔',
    ap_notSecure: 'اس فون پر اسکرین لاک لگائیں، پھر دوبارہ کوشش کریں۔',
    ap_pending: 'اس ایونٹ کے پن ابھی نہیں بنے۔',
  }),
});

/** Admin strings of the active language (LangProvider). */
export function useAdminStrings() {
  const { lang } = useLang();
  return ADMIN_STRINGS[lang] || ADMIN_STRINGS.en;
}
