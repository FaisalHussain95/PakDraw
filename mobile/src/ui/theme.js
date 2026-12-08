/**
 * PD-037 / PD-039 — Design tokens of the owner-approved agent UI (design
 * files Phone/Tokens/Components, 2026-12). Colours, fonts and the type scale
 * live here only, so a palette or font swap is one edit.
 *
 * Contrast (Tokens sheet, WCAG): every text pair passes AA; ink, primary and
 * white-on-primary pass AAA. States that must be told apart also differ in
 * lightness and always carry an icon + word, never colour alone.
 *
 * Fonts (Android assets, mobile/android/app/src/main/assets/fonts/, SIL OFL,
 * licences next to the files): RN resolves `fontFamily` by asset file name.
 * Atkinson Hyperlegible is used for Latin text and for every digit (numbers
 * are always LTR and Latin, also in Urdu UI). Noto Nastaliq Urdu ships as a
 * variable font (google/fonts has no static weights): bold is requested with
 * fontWeight, so Android may synthesize it.
 */

export const colors = Object.freeze({
  // Text and grounds
  ink: '#0F1419', // 18.5:1 on white
  ink2: '#3A4450', // 9.9:1 on white
  muted: '#5B6570', // 5.9:1 on white
  placeholder: '#6B7480', // manual-entry mask remainder
  ground: '#F2F4F1', // app background
  surface: '#FFFFFF',
  transparent: 'transparent',
  line: '#D5DADF', // card / header borders
  lineSoft: '#E4E8EC',
  outline: '#8C96A0', // secondary outlines, device badge
  keyBorder: '#B9C0C7',
  keyMuted: '#E4E8EC', // backspace / clear keys
  stepper: '#EEF1F4', // DOB up/down buttons

  // Primary
  primary: '#0B4A85',
  onPrimary: '#FFFFFF',
  ticketRule: '#9FB8D4',

  // Disabled (always with an icon + reason)
  disabled: '#D6DADF',
  onDisabled: '#2B323A',

  // Banners
  warning: '#FFC94D',
  onWarning: '#1A1205',
  warningBorder: '#8A6100',
  info: '#E3ECF5',
  onInfo: '#10243A',
  infoBorder: '#9FB8D4',
  error: '#7A1B1B',
  onError: '#FFFFFF',

  // Amber: "Check" rows, refusals, blocked reasons
  amberBorder: '#C26A00', // 3.9:1, large text / UI only
  amberRow: '#FFF4E3',
  amberSoft: '#FFE2B8',
  amberInk: '#6B3300',
  amberDeep: '#4A2300',

  // Dark screens (duplicate, stopped, supervisor PIN, scanner)
  dark: '#16202B',
  darkRaised: '#2A3846',
  onDark: '#FFFFFF',
  onDark2: '#B8C4D0', // 9.3:1 on dark
  scanner: '#0F1419',
  scannerButton: '#2A3139',
  cameraArea: '#2A3037',
  cameraBand: '#3B434C',
  found: '#FFD24D', // found outline / chip, 11.5:1 on #1A1F24

  // Corrected-character mark (OCR fix proposed by native)
  fixedInk: '#3B2A7A',
  fixedSoft: '#E8E4F7',
});

/** Confidence chips (design `CH`). Word + icon + colour, never colour alone. */
export const chipColors = Object.freeze({
  read: { bg: '#EEF1F4', fg: '#3A4450', bd: '#C3CBD3' },
  match: { bg: '#E3ECF5', fg: '#1D3A5C', bd: '#9FB8D4' },
  check: { bg: '#FFE2B8', fg: '#6B3300', bd: '#C26A00' },
  missing: { bg: '#6B3300', fg: '#FFFFFF', bd: '#6B3300' },
  fixed: { bg: '#E8E4F7', fg: '#3B2A7A', bd: '#B3A6E0' },
  edited: { bg: '#EEF1F4', fg: '#3A4450', bd: '#C3CBD3' },
});

/** Eligibility chips on the DOB and expiry rows. */
export const eligibilityColors = Object.freeze({
  ok: { bg: '#E3ECF5', fg: '#1D3A5C', bd: '#9FB8D4' },
  bad: { bg: '#FFE2B8', fg: '#6B3300', bd: '#C26A00' },
  neutral: { bg: '#EEF1F4', fg: '#3A4450', bd: '#C3CBD3' },
});

/** Font families by asset file name (one place to swap). */
export const fonts = Object.freeze({
  latin: 'AtkinsonHyperlegible-Regular',
  latinBold: 'AtkinsonHyperlegible-Bold',
  urdu: 'NotoNastaliqUrdu',
  urduBold: 'NotoNastaliqUrdu',
});

/**
 * Type scale (design `FZ`): sizes in sp, line heights as ratios, with the
 * taller Urdu line heights Nastaliq needs.
 */
export const typeScale = Object.freeze({
  en: Object.freeze({
    h1: { size: 28, lh: 1.2 },
    h2: { size: 22, lh: 1.2 },
    body: { size: 18, lh: 1.35 },
    label: { size: 16, lh: 1.25 },
    btn: { size: 24, lh: 1.2 },
    small: { size: 15, lh: 1.3 },
    chip: { size: 14, lh: 1.3 },
  }),
  ur: Object.freeze({
    h1: { size: 28, lh: 1.75 },
    h2: { size: 22, lh: 1.7 },
    body: { size: 19, lh: 1.85 },
    label: { size: 16, lh: 1.7 },
    btn: { size: 24, lh: 1.6 },
    small: { size: 15, lh: 1.75 },
    chip: { size: 14, lh: 1.75 },
  }),
});

/** Number styles (always LTR, Latin font, bold, tabular). */
export const numberScale = Object.freeze({
  ticket: { size: 96, lh: 1.05 },
  count: { size: 64, lh: 1.0 },
  dupTicket: { size: 72, lh: 1.0 },
  fieldValue: { size: 22, lh: 1.3 },
  manual: { size: 30, lh: 1.2 },
  dobValue: { size: 34, lh: 1.2 },
  key: { size: 30, lh: 1.2 },
  device: { size: 18, lh: 1.25 },
});

export const radii = Object.freeze({
  chip: 999,
  row: 12,
  key: 14,
  button: 16,
  card: 18,
  sheet: 22,
});

/** Minimum touch heights from the component sheet (dp). */
export const touch = Object.freeze({
  min: 48,
  secondary: 56,
  key: 64,
  pinKey: 72,
  primary: 72,
  start: 80,
});

export const lineHeight = (size, ratio) => Math.round(size * ratio);
