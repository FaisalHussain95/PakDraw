/**
 * Shared PII pattern detection for repo tooling (PD-006 guard, PD-020 scanner).
 *
 * Node-only test/CI tooling. Never shipped in the app. Never prints matched
 * values: callers receive positions and rule names, plus the folded ID digits
 * only where the guard needs them to test the fictitious prefix (in memory).
 *
 * Text is first "folded": Arabic-Indic (U+0660-0669) and Extended Arabic-Indic
 * / Urdu (U+06F0-06F9) digits become ASCII digits, and dash variants become
 * '-'. Every mapped character is one UTF-16 unit, so indexes are preserved.
 */
'use strict';

const DASH_VARIANTS = /[‐-―−﹣－]/g;

/**
 * @param {string} text
 * @returns {string} same length, digits folded to ASCII, dashes to '-'
 */
function fold(text) {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    if (c >= 0x0660 && c <= 0x0669) {
      out += String.fromCharCode(0x30 + (c - 0x0660));
    } else if (c >= 0x06f0 && c <= 0x06f9) {
      out += String.fromCharCode(0x30 + (c - 0x06f0));
    } else {
      out += text[i];
    }
  }
  return out.replace(DASH_VARIANTS, '-');
}

// 13-digit identity number shapes (after folding). Bounded by non-digits so a
// 12-digit serial or a 14+ digit run is not reported as an ID.
//   separated:    5-7-1 with '-', ' - ' or a single space at both boundaries
//   contiguous:   13 digits
//   partial-dash: one of the two dashes missing (OCR / typing slip)
// Spaces are accepted only when both boundaries are separated, so
// "<12-digit serial> 1" is not merged into an ID (PD-012 AC2 trap).
const SEP = '(?: ?- ?| )';
const ID_RES = [
  new RegExp(`(?<!\\d)\\d{5}${SEP}\\d{7}${SEP}\\d(?!\\d)`, 'g'),
  /(?<!\d)\d{13}(?!\d)/g,
  /(?<!\d)(?:\d{5}-\d{8}|\d{12}-\d)(?!\d)/g,
];

/**
 * @param {string} text raw text (any digit script)
 * @returns {{ index: number, length: number, digits: string }[]}
 */
function findIds(text) {
  const folded = fold(text);
  const hits = [];
  for (const re of ID_RES) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(folded)) !== null) {
      const start = m.index;
      const end = start + m[0].length;
      if (!hits.some(h => start < h.index + h.length && end > h.index)) {
        hits.push({
          index: start,
          length: m[0].length,
          digits: m[0].replace(/\D/g, ''),
        });
      }
    }
  }
  return hits.sort((a, b) => a.index - b.index);
}

const DAY = '(?:0?[1-9]|[12]\\d|3[01])';
const MONTH = '(?:0?[1-9]|1[0-2])';
const YEAR = '(?:19|20)\\d\\d';
const MON =
  '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?';
const DATE_RES = [
  // DD.MM.YYYY, DD-MM-YYYY, DD/MM/YYYY (same separator twice)
  new RegExp(`(?<!\\d)${DAY}([./-])${MONTH}\\1${YEAR}(?!\\d)`, 'g'),
  // YYYY-MM-DD, YYYY.MM.DD, YYYY/MM/DD (also the date part of ISO datetimes)
  new RegExp(`(?<!\\d)${YEAR}([./-])${MONTH}\\1${DAY}(?!\\d)`, 'g'),
  // 03 Jul 1990, 3-JUL-1990, 03 July, 1990
  new RegExp(`(?<!\\d)${DAY}[ -]?(?<![a-z])${MON}[ ,-]*${YEAR}(?!\\d)`, 'gi'),
  // Jul 03, 1990
  new RegExp(`(?<![a-z])${MON} ?${DAY},? ?${YEAR}(?!\\d)`, 'gi'),
];

/**
 * Full dates (day + month + year). Year-only and month-day-only values
 * (logcat "12-07 17:46:00") are not full dates and are not reported.
 */
function findDates(text) {
  return collect(fold(text), DATE_RES);
}

const MRZ_CHARS = 'A-Z0-9<';
const MRZ_RES = [
  // Any 24..48 char run of MRZ alphabet that contains a filler '<'
  // (TD1 lines are 30, TD2 36, TD3 44; OCR may add/drop a few). base64url
  // HMAC refs (ADR-0001 §4.4) never contain '<', so they cannot match.
  new RegExp(
    `(?<![A-Za-z0-9<])(?=[${MRZ_CHARS}]*<)[${MRZ_CHARS}]{24,48}(?![A-Za-z0-9<])`,
    'g',
  ),
  // Line-1 prefix of a Pakistani document, even truncated
  /(?<![A-Za-z0-9<])(?:I<|ID|IP|IC|AC|P<)PAK[A-Z0-9<]{6,}/g,
  // TD1/TD3 line-2 core: DOB+check, sex, expiry+check, nationality
  /(?<![A-Za-z0-9<])\d{6}[0-9<][MFX<]\d{6}[0-9<][A-Z<]{3}/g,
];

function findMrz(text) {
  return collect(text, MRZ_RES);
}

const ADDRESS_RES = [
  /(?<![a-z])(?:present|permanent|current|home)\s+address(?![a-z])/gi,
  /(?<![a-z])(?:house|h\.\s?no|flat|street|gali|mohallah?|sector)\s*(?:no\.?|#)?\s*\d+/gi,
  /موجودہ پتہ|مستقل پتہ/g,
];

/**
 * Builds a matcher for invented names and localities (PD-010 names list).
 * Whole-word, case-insensitive, Unicode-aware.
 * @param {string[]} words
 * @returns {RegExp | null}
 */
function wordListRegExp(words) {
  const list = [...new Set(words.filter(w => w && w.trim()))]
    .sort((a, b) => b.length - a.length)
    .map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (list.length === 0) {
    return null;
  }
  return new RegExp(
    `(?<![\\p{L}\\p{M}\\p{N}_])(?:${list.join('|')})(?![\\p{L}\\p{M}\\p{N}_])`,
    'giu',
  );
}

function collect(text, res) {
  const hits = [];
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
      if (!hits.some(h => start < h.index + h.length && end > h.index)) {
        hits.push({ index: start, length: m[0].length });
      }
    }
  }
  return hits.sort((a, b) => a.index - b.index);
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
  fold,
  findIds,
  findDates,
  findMrz,
  ADDRESS_RES,
  collect,
  wordListRegExp,
  wordsFromNamesList,
  lineCol,
};
