/**
 * Shared PII pattern detection for repo tooling (PD-006 guard, PD-020 scanner).
 *
 * Node-only test/CI tooling. Never shipped in the app. Never prints matched
 * values: callers receive positions and rule names, plus the folded ID digits
 * only where the guard needs them to test the fictitious prefix (in memory).
 *
 * Text is first normalized (see normalize()):
 *   - JSON / JS `\uXXXX` escapes are decoded (one UTF-16 unit each);
 *   - invisible format marks (zero-width, bidi marks and isolates, BOM, soft
 *     hyphen) are removed ("strip" mode) or turned into a space ("space" mode);
 *   - Arabic-Indic (U+0660-0669), Extended Arabic-Indic / Urdu (U+06F0-06F9)
 *     and fullwidth (U+FF10-FF19) digits become ASCII digits;
 *   - dash variants become '-'.
 * The normalized text can be shorter than the input, so every finder maps its
 * hits back to indexes and lengths in the ORIGINAL text.
 */
'use strict';

const DASH_VARIANTS = /[‐-―−﹣－]/;

// Zero-width and bidi controls: ZWSP..RLM (U+200B-200F), ALM (U+061C), LRE..RLO
// (U+202A-202E), word joiner & invisible operators (U+2060-2064), isolates
// (U+2066-2069), BOM / ZWNBSP (U+FEFF), soft hyphen (U+00AD).
const FORMAT_MARK =
  /[\u00AD\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/;
// ZWNJ / ZWJ shape letters inside Urdu words: never turned into a space.
const JOINER = /[\u200C\u200D]/;

const NEEDS_MAP =
  /\\u[0-9a-fA-F]{4}|[\u00AD\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/;

/**
 * @param {string} ch one UTF-16 unit
 * @returns {string} ASCII digit / '-' for folded characters, else ch
 */
function foldChar(ch) {
  const c = ch.charCodeAt(0);
  if (c >= 0x0660 && c <= 0x0669) {
    return String.fromCharCode(0x30 + (c - 0x0660));
  }
  if (c >= 0x06f0 && c <= 0x06f9) {
    return String.fromCharCode(0x30 + (c - 0x06f0));
  }
  if (c >= 0xff10 && c <= 0xff19) {
    return String.fromCharCode(0x30 + (c - 0xff10));
  }
  if (c >= 0x2010 && DASH_VARIANTS.test(ch)) {
    return '-';
  }
  return ch;
}

/**
 * Normalizes text for matching and keeps a map back to the original.
 * @param {string} text
 * @param {'strip'|'space'} [mode] what to do with format marks
 * @returns {{ text: string, toOrig: (start: number, end: number) =>
 *   { index: number, length: number } }}
 */
function normalize(text, mode = 'strip') {
  if (!NEEDS_MAP.test(text)) {
    // Fast path: folding is 1:1, indexes are preserved.
    let out = '';
    for (let i = 0; i < text.length; i += 1) {
      out += foldChar(text[i]);
    }
    return {
      text: out,
      toOrig: (start, end) => ({ index: start, length: end - start }),
    };
  }
  const parts = [];
  const starts = [];
  const ends = [];
  let i = 0;
  while (i < text.length) {
    let ch = text[i];
    let len = 1;
    if (
      ch === '\\' &&
      text[i + 1] === 'u' &&
      /^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6))
    ) {
      ch = String.fromCharCode(parseInt(text.slice(i + 2, i + 6), 16));
      len = 6;
    }
    if (FORMAT_MARK.test(ch)) {
      if (mode === 'strip' || JOINER.test(ch)) {
        i += len;
        continue;
      }
      ch = ' ';
    }
    parts.push(foldChar(ch));
    starts.push(i);
    ends.push(i + len);
    i += len;
  }
  return {
    text: parts.join(''),
    toOrig: (start, end) => {
      const index = start < starts.length ? starts[start] : text.length;
      const last = end > start ? ends[end - 1] : index;
      return { index, length: last - index };
    },
  };
}

/**
 * @param {string} text
 * @returns {string} normalized text ("strip" mode): escapes decoded, format
 *   marks removed, digits folded to ASCII, dashes to '-'
 */
function fold(text) {
  return normalize(text).text;
}

// 13-digit identity number shapes (after normalization). Bounded by non-digits
// so a 12-digit serial or a 14+ digit run is not reported as an ID.
//   separated:    5-7-1 with 1..3 separator characters at BOTH boundaries,
//                 among '-', '.', '/', '_', space and tab ("99999 - 1234567")
//   contiguous:   13 digits
//   partial:      one of the two boundaries missing (OCR / typing slip); the
//                 other is '-', '/' or '_', optionally spaced. '.' and a bare
//                 space are not accepted here: "12345.12345678" is a float and
//                 "<12-digit serial> 1" is not an ID (PD-012 AC2 trap).
const SEP = '[ \\t._/-]{1,3}';
const PSEP = '[ \\t]?[_/-][ \\t]?';
const ID_RES = [
  new RegExp(`(?<!\\d)\\d{5}${SEP}\\d{7}${SEP}\\d(?!\\d)`, 'g'),
  /(?<!\d)\d{13}(?!\d)/g,
  new RegExp(`(?<!\\d)(?:\\d{5}${PSEP}\\d{8}|\\d{12}${PSEP}\\d)(?!\\d)`, 'g'),
];

// An ID split across consecutive quoted JSON values or array items, e.g.
// {"a":"99999","b":"1234567","c":"1"} or ["99999","1234567-1"]. Only quoted
// values made of digits and separators take part; the values are joined with
// '-' and the result must match an ID shape above, field boundaries included.
const JSON_DIGIT_VALUE = '"[0-9 \\t._/-]{1,16}"';
const JSON_NEXT = '\\s*,\\s*(?:"(?:[^"\\\\\\n]|\\\\.){0,64}"\\s*:\\s*)?';
const JSON_SPLIT_RE = new RegExp(
  `${JSON_DIGIT_VALUE}(?:${JSON_NEXT}${JSON_DIGIT_VALUE})+`,
  'g',
);

function findSplitJsonIds(folded) {
  const hits = [];
  JSON_SPLIT_RE.lastIndex = 0;
  let m;
  while ((m = JSON_SPLIT_RE.exec(folded)) !== null) {
    const values = [];
    // Values only: a digit-only key ("12345": ...) is followed by ':'.
    const valueRe = new RegExp(
      `(?<=^|[,:[]\\s*)${JSON_DIGIT_VALUE}(?!\\s*:)`,
      'g',
    );
    let v;
    while ((v = valueRe.exec(m[0])) !== null) {
      values.push(v[0].slice(1, -1));
    }
    if (values.length < 2) {
      continue;
    }
    const joined = values.join('-');
    for (const re of ID_RES) {
      re.lastIndex = 0;
      const id = re.exec(joined);
      if (id) {
        hits.push({
          start: m.index,
          end: m.index + m[0].length,
          digits: id[0].replace(/\D/g, ''),
        });
        break;
      }
    }
  }
  return hits;
}

/**
 * @param {string} text raw text (any digit script)
 * @returns {{ index: number, length: number, digits: string }[]} positions in
 *   the original text
 */
function findIds(text) {
  const norm = normalize(text);
  const folded = norm.text;
  const spans = [];
  const add = (start, end, digits) => {
    if (!spans.some(h => start < h.end && end > h.start)) {
      spans.push({ start, end, digits });
    }
  };
  for (const re of ID_RES) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(folded)) !== null) {
      add(m.index, m.index + m[0].length, m[0].replace(/\D/g, ''));
    }
  }
  for (const h of findSplitJsonIds(folded)) {
    add(h.start, h.end, h.digits);
  }
  return spans
    .map(s => ({ ...norm.toOrig(s.start, s.end), digits: s.digits }))
    .sort((a, b) => a.index - b.index);
}

const DAY = '(?:0?[1-9]|[12]\\d|3[01])';
const MONTH = '(?:0?[1-9]|1[0-2])';
const DD = '(?:0[1-9]|[12]\\d|3[01])';
const MM = '(?:0[1-9]|1[0-2])';
const YEAR = '(?:19|20)\\d\\d';
// Compact dates only for plausible birth years (see findDates).
const BIRTH_YEAR = '(?:19[2-9]\\d|200\\d|201[0-2])';
// Punctuation separator (optionally spaced) and "any" separator (adds a bare
// space or tab). Separators may differ inside one date ("03.07-1990").
const PS = '[ \\t]?[./-][ \\t]?';
const AS = `(?:${PS}|[ \\t])`;
const MON =
  '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?![a-z])\\.?';
const URDU_MON =
  '(?:جنوری|فروری|مارچ|اپریل|مئی|مئ|جون|جولائی|جولائ|اگست|ستمبر|اکتوبر|نومبر|دسمبر)';
// Measures and timestamps whose 8-digit values must not be read as compact
// dates: "durationMs=19900703", "bytes: 20010101", "19900703 ms".
const MEASURE_KEY =
  '(?:ms|millis|ns|us|sec|secs|seconds|duration|elapsed|took|time|ts|timestamp|epoch|size|bytes|len|length|count|total|offset|seq|id|pid|tid|uid|port|crc|hash|nonce|serial)';
const NOT_MEASURE_BEFORE = `(?<!${MEASURE_KEY}["']?\\s*[=:]\\s*["']?)`;
const NOT_UNIT_AFTER =
  '(?!\\s?(?:ms|us|ns|s|sec|secs|b|kb|mb|gb|bytes|px|dp)(?![a-z]))';

const DATE_RES = [
  // DD.MM.YYYY, D-M-YYYY, DD/MM/YYYY, mixed "03.07-1990", spaced "03 - 07 - 1990"
  new RegExp(`(?<!\\d)${DAY}${PS}${MONTH}${PS}${YEAR}(?!\\d)`, 'g'),
  // bare space / tab separators: 2-digit day and month only ("03 07 1990")
  new RegExp(`(?<!\\d)${DD}${AS}${MM}${AS}${YEAR}(?!\\d)`, 'g'),
  // YYYY-MM-DD, YYYY.MM.DD, YYYY/MM/DD (also the date part of ISO datetimes)
  new RegExp(`(?<!\\d)${YEAR}${PS}${MONTH}${PS}${DAY}(?!\\d)`, 'g'),
  new RegExp(`(?<!\\d)${YEAR}${AS}${MM}${AS}${DD}(?!\\d)`, 'g'),
  // 2-digit year: DD.MM.YY (2-digit day and month, punctuation only; not a
  // part of a longer dotted run like an IP address "10.10.10.10")
  new RegExp(
    `(?<!\\d|\\d[./-])${DD}[./-]${MM}[./-]\\d\\d(?!\\d|[./-]\\d)`,
    'g',
  ),
  // compact YYYYMMDD / DDMMYYYY, plausible birth years only
  new RegExp(
    `(?<![A-Za-z0-9.])${NOT_MEASURE_BEFORE}(?:${BIRTH_YEAR}${MM}${DD}|${DD}${MM}${BIRTH_YEAR})(?=T\\d|[^A-Za-z0-9]|$)(?!\\.\\d)${NOT_UNIT_AFTER}`,
    'gi',
  ),
  // 03 Jul 1990, 3-JUL-1990, 03 July, 1990, 3-Jul-90, 03JUL90. Bounded by
  // non-alphanumerics: random base64url refs contain runs like "5apr59".
  new RegExp(
    `(?<![a-z0-9])${DAY}[ ./-]?(?<![a-z])${MON}[ ,./-]*(?:${YEAR}|\\d\\d)(?![a-z0-9])`,
    'gi',
  ),
  // Jul 03, 1990
  new RegExp(`(?<![a-z0-9])${MON} ?${DAY},? ?${YEAR}(?![a-z0-9])`, 'gi'),
  // Urdu month names: "03 جولائی 1990", "۳ جولائی، ۹۰", "جولائی 3، 1990"
  new RegExp(
    `(?<!\\d)${DAY}[\\s.,،/-]*${URDU_MON}[\\s.,،/-]*(?:${YEAR}|\\d\\d)(?!\\d)`,
    'g',
  ),
  new RegExp(`${URDU_MON}\\s*${DAY}[\\s,،]*${YEAR}(?!\\d)`, 'g'),
];

/**
 * Full dates (day + month + year). Year-only and month-day-only values
 * (logcat "12-07 17:46:00") are not full dates and are not reported.
 */
function findDates(text) {
  return collectNormalized(normalize(text), DATE_RES);
}

const MRZ_CHARS = 'A-Z0-9<';
// ICAO 9303 check digit (weights 7, 3, 1) over digits only.
function mrzCheckDigit(digits) {
  const w = [7, 3, 1];
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    sum += (digits.charCodeAt(i) - 48) * w[i % 3];
  }
  return sum % 10;
}

function isValidDobCheck(m) {
  const yymmdd = m[1];
  const mm = +yymmdd.slice(2, 4);
  const dd = +yymmdd.slice(4, 6);
  return (
    mm >= 1 &&
    mm <= 12 &&
    dd >= 1 &&
    dd <= 31 &&
    mrzCheckDigit(yymmdd) === +m[2]
  );
}

const MRZ_RES = [
  // Any 24..48 char run of MRZ alphabet that contains a filler '<'
  // (TD1 lines are 30, TD2 36, TD3 44; OCR may add/drop a few). base64url
  // HMAC refs (ADR-0001 §4.4) never contain '<', so they cannot match.
  new RegExp(
    `(?<![A-Za-z0-9<])(?=[${MRZ_CHARS}]*<)[${MRZ_CHARS}]{24,48}(?![A-Za-z0-9<])`,
    'g',
  ),
  // Same, any case (lower-cased logs), but a filler run '<<' is required and
  // no '>' may follow, so generics like "List<Promise<SomethingLong>>" and
  // HTML do not match.
  new RegExp(
    `(?<![A-Za-z0-9<>])(?=[${MRZ_CHARS}]*<<)[${MRZ_CHARS}]{24,48}(?![A-Za-z0-9<>])`,
    'gi',
  ),
  // Line-1 prefix of a Pakistani document, even truncated
  /(?<![A-Za-z0-9<])(?:I<|ID|IP|IC|AC|P<)PAK[A-Z0-9<]{6,}/gi,
  // TD1/TD3 line-2 core: DOB+check, sex, expiry+check, nationality
  /(?<![A-Za-z0-9<])\d{6}[0-9<][MFX<]\d{6}[0-9<][A-Z<]{3}/gi,
];

// Lone line-2 fragment: YYMMDD + valid check digit + sex, optionally followed
// by the expiry digits ("7402175F", "7402175F3011238"). The check digit and
// the date are verified, so random 8-char tokens almost never match.
const MRZ_DOB_FRAGMENT =
  /(?<![A-Za-z0-9<_-])(\d{6})(\d)[MFX<](?:\d{6}[0-9<]?)?(?![A-Za-z0-9<_-])/gi;

function findMrz(text) {
  const norm = normalize(text);
  const spans = collectSpans(norm.text, MRZ_RES);
  MRZ_DOB_FRAGMENT.lastIndex = 0;
  let m;
  while ((m = MRZ_DOB_FRAGMENT.exec(norm.text)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (
      isValidDobCheck(m) &&
      !spans.some(h => start < h.end && end > h.start)
    ) {
      spans.push({ start, end });
    }
  }
  return toOrigHits(norm, spans);
}

const ADDRESS_RES = [
  /(?<![a-z])(?:present|permanent|current|home)\s+address(?![a-z])/gi,
  /(?<![a-z])(?:house|h\.\s?no|flat|street|gali|mohallah?|sector)\s*(?:no\.?|#)?\s*\d+/gi,
  /موجودہ\s*پتہ|مستقل\s*پتہ/g,
];

function findAddresses(text) {
  return collectNormalized(normalize(text, 'space'), ADDRESS_RES);
}

const escapeRe = w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Builds a matcher for invented names and localities (PD-010 names list).
 * Whole-word, case-insensitive, Unicode-aware. '_' is a word separator
 * ("ayesha_qureshi"), digits and letters are not.
 * @param {string[]} words
 * @returns {RegExp | null}
 */
function wordListRegExp(words) {
  const list = [...new Set(words.filter(w => w && w.trim()))]
    .sort((a, b) => b.length - a.length)
    .map(escapeRe);
  if (list.length === 0) {
    return null;
  }
  return new RegExp(
    `(?<![\\p{L}\\p{M}\\p{N}])(?:${list.join('|')})(?![\\p{L}\\p{M}\\p{N}])`,
    'giu',
  );
}

/**
 * camelCase / PascalCase matcher: a Title-case Latin name not followed by a
 * lowercase letter ("AyeshaQureshi", "holderBilalKhan"). Case-sensitive.
 * @param {string[]} words
 * @returns {RegExp | null}
 */
function camelCaseRegExp(words) {
  const list = [
    ...new Set(
      words
        .filter(w => w && /^[A-Za-z][A-Za-z ]*$/.test(w.trim()))
        .map(w =>
          w
            .trim()
            .split(/ +/)
            .map(p => p[0].toUpperCase() + p.slice(1).toLowerCase())
            .join(''),
        ),
    ),
  ]
    .sort((a, b) => b.length - a.length)
    .map(escapeRe);
  if (list.length === 0) {
    return null;
  }
  return new RegExp(`(?:${list.join('|')})(?![\\p{Ll}\\p{M}])`, 'gu');
}

function collectSpans(text, res) {
  const spans = [];
  for (const re of res) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      if (m[0].length === 0) {
        re.lastIndex += 1;
        continue;
      }
      const start = m.index;
      const end = start + m[0].length;
      if (!spans.some(h => start < h.end && end > h.start)) {
        spans.push({ start, end });
      }
    }
  }
  return spans;
}

function toOrigHits(norm, spans) {
  return spans
    .map(s => norm.toOrig(s.start, s.end))
    .sort((a, b) => a.index - b.index);
}

function collectNormalized(norm, res) {
  return toOrigHits(norm, collectSpans(norm.text, res));
}

/**
 * Matches the regexes on text as given (no normalization).
 * @returns {{ index: number, length: number }[]}
 */
function collect(text, res) {
  return collectSpans(text, res)
    .map(s => ({ index: s.start, length: s.end - s.start }))
    .sort((a, b) => a.index - b.index);
}

/**
 * Loads the invented names list written by the PD-010 generator.
 * @param {object} namesJson parsed fixtures/synthetic/names.json
 * @returns {{ names: string[], localities: string[] }}
 */
function wordsFromNamesList(namesJson) {
  const names = [];
  for (const key of ['givenNamesMale', 'givenNamesFemale', 'surnames']) {
    for (const n of namesJson[key] || []) {
      names.push(n.latin, n.urdu);
    }
  }
  const localities = [];
  for (const l of namesJson.localities || []) {
    localities.push(l.latin, l.urdu);
  }
  return { names, localities };
}

/** 1-based line and column of an index. */
function lineCol(text, index) {
  let line = 1;
  let last = -1;
  for (let i = 0; i < index; i += 1) {
    if (text.charCodeAt(i) === 10) {
      line += 1;
      last = i;
    }
  }
  return { line, column: index - last };
}

module.exports = {
  normalize,
  fold,
  findIds,
  findDates,
  findMrz,
  findAddresses,
  mrzCheckDigit,
  ADDRESS_RES,
  collect,
  collectNormalized,
  wordListRegExp,
  camelCaseRegExp,
  wordsFromNamesList,
  lineCol,
};
