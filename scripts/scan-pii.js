#!/usr/bin/env node
/**
 * PD-020 (scanner part): scan logs, exports, DB dumps and backups for PII
 * patterns. Exits 1 on any hit, 0 when clean, 2 on usage error.
 *
 * Usage:
 *   node scripts/scan-pii.js [options] <file|dir>...
 *     --names <names.json>   name list (default fixtures/synthetic/names.json)
 *     --no-names             do not check names / localities
 *     --allow-missing        a missing path is skipped instead of exit 2
 *     --quiet                print only the summary
 *
 * Rules (output gives rule + file:line:col, NEVER the matched value).
 * Text is normalized first: JSON `\uXXXX` escapes decoded, zero-width / bidi
 * marks removed, Arabic-Indic, Urdu and fullwidth digits folded to ASCII.
 *   PII-ID       13-digit ID shape: 5-7-1 with 1..3 separator chars among
 *                '-' (and variants), '.', '/', '_', space, tab; one boundary
 *                missing; no separator; or split over consecutive quoted JSON
 *                values ({"a":"99999","b":"1234567","c":"1"})
 *   PII-DATE     full date, separators '.', '-', '/', space, mixed; 4- or
 *                2-digit year (DD.MM.YY); YYYY-MM-DD (also in ISO datetimes);
 *                compact YYYYMMDD / DDMMYYYY for birth years 1920-2012 unless
 *                tagged as a measure ("durationMs=", "bytes:", "... ms");
 *                "03 Jul 1990", "3-Jul-90", "Jul 03, 1990"; Urdu month names.
 *                Year-only and logcat "MM-DD hh:mm" are not hits.
 *   PII-MRZ      MRZ-like runs: 24..48 chars of [A-Z0-9<] containing '<'
 *                (any case if it contains '<<'), a PAK document line-1 prefix,
 *                a TD1/TD3 line-2 core, or a lone line-2 "YYMMDD+check+sex"
 *                fragment whose check digit is valid
 *   PII-NAME     any given name, surname or locality of the PD-010 list
 *                (Latin or Urdu, whole word, case-insensitive, '_' counts as a
 *                separator), and Title-case names inside camelCase identifiers
 *   PII-ADDRESS  address markers ("Present Address", "House No. 12", Urdu labels)
 *
 * False positives avoided on purpose:
 *   - HMAC refs (ADR-0001 §4.4: base64url, 43 chars) never contain '<', so no
 *     MRZ hit; 13 consecutive digits in one is ~1e-10. For the name rule,
 *     43-char base64url tokens are masked unless they read like a slug of
 *     words ("ayesha_qureshi_..."), because a short name can appear between
 *     two '-' or '_' of a random ref.
 *   - 12-digit serials, 5-digit ghost numbers, 14+ digit runs, epoch seconds,
 *     build dates after 2012 (20261207), IP addresses, logcat timestamps.
 * Known true-positive-by-design: 13-digit epoch milliseconds look like an ID,
 * and 8-digit counters that read as a 1920-2012 date (19900703) look like a
 * compact date unless their key or unit marks them as a measure. Logs and
 * exports must not carry them (use durations or epoch seconds).
 */
'use strict';

const fs = require('fs');
const path = require('path');
const {
  normalize,
  findIds,
  findDates,
  findMrz,
  findAddresses,
  collectNormalized,
  wordListRegExp,
  camelCaseRegExp,
  wordsFromNamesList,
  lineCol,
} = require('./lib/pii-patterns');

const REPO_ROOT = path.resolve(__dirname, '..');
const DEFAULT_NAMES = path.join(
  REPO_ROOT,
  'fixtures',
  'synthetic',
  'names.json',
);

const B64URL_REF = /(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/g;
// A slug is made of word-like segments: lowercase words with at most one
// leading capital, all-caps words, numbers. Random base64url almost never is.
const SLUG_SEGMENT = /^(?:[A-Z]?[a-z]{2,}|[A-Z]{2,}(?![a-z])|\d+)+$/;

/** True when a 43-char base64url-alphabet token reads like words. */
function isSlug(token) {
  const segments = token.split(/[_-]+/).filter(Boolean);
  return segments.length > 0 && segments.every(s => SLUG_SEGMENT.test(s));
}

/**
 * Blanks 43-char base64url tokens (HMAC refs) before the name rule, except
 * slug-like tokens, which may legitimately carry a name. Same length out.
 */
function maskRefs(text) {
  return text.replace(B64URL_REF, m => (isSlug(m) ? m : ' '.repeat(m.length)));
}

/**
 * Loads the matcher for names and localities.
 * @param {string|null} namesFile
 * @returns {RegExp|null}
 */
function loadNameMatcher(namesFile) {
  if (!namesFile) {
    return null;
  }
  const { names, localities } = wordsFromNamesList(
    JSON.parse(fs.readFileSync(namesFile, 'utf8')),
  );
  const re = wordListRegExp([...names, ...localities]);
  if (re) {
    // Companion matcher for camelCase identifiers, used by scanText.
    re.camelCase = camelCaseRegExp([...names, ...localities]);
  }
  return re;
}

/**
 * Name hits, on the text normalized two ways: format marks removed
 * ("Bi<ZWSP>lal") and format marks as spaces ("Bilal<ZWSP>khan").
 */
function findNames(text, nameRe) {
  const res = [nameRe, nameRe.camelCase].filter(Boolean);
  const hits = [];
  for (const mode of ['strip', 'space']) {
    const norm = normalize(text, mode);
    const masked = { text: maskRefs(norm.text), toOrig: norm.toOrig };
    for (const h of collectNormalized(masked, res)) {
      if (
        !hits.some(
          x => h.index < x.index + x.length && h.index + h.length > x.index,
        )
      ) {
        hits.push(h);
      }
    }
  }
  return hits;
}

/**
 * Scans a text. Returns positions and rule names only.
 * @param {string} text
 * @param {{ nameRe?: RegExp|null }} [opts]
 * @returns {{ rule: string, index: number, length: number }[]}
 */
function scanText(text, opts = {}) {
  const hits = [];
  const push = (rule, list) =>
    list.forEach(h => hits.push({ rule, index: h.index, length: h.length }));
  push('PII-ID', findIds(text));
  push('PII-DATE', findDates(text));
  push('PII-MRZ', findMrz(text));
  push('PII-ADDRESS', findAddresses(text));
  if (opts.nameRe) {
    push('PII-NAME', findNames(text, opts.nameRe));
  }
  return hits.sort((a, b) => a.index - b.index || a.rule.localeCompare(b.rule));
}

/**
 * Decodes a file for scanning. UTF-8 (lossy) covers text logs, JSON/CSV
 * exports and default SQLite files; files with many NULs at odd offsets are
 * also decoded as UTF-16LE (SQLite UTF-16, some Windows exports).
 */
function decode(buf) {
  const texts = [buf.toString('utf8')];
  let zerosOdd = 0;
  const n = Math.min(buf.length, 4096);
  for (let i = 1; i < n; i += 2) {
    if (buf[i] === 0) {
      zerosOdd += 1;
    }
  }
  if (n > 16 && zerosOdd > n / 8) {
    texts.push(buf.toString('utf16le'));
  }
  return texts;
}

function listFiles(target) {
  const st = fs.statSync(target);
  if (st.isFile()) {
    return [target];
  }
  const out = [];
  for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
    const p = path.join(target, entry.name);
    if (entry.isDirectory()) {
      out.push(...listFiles(p));
    } else if (entry.isFile()) {
      out.push(p);
    }
  }
  return out.sort();
}

/**
 * @returns {{ rule: string, file: string, line: number, column: number }[]}
 */
function scanFile(file, opts = {}) {
  const results = [];
  const seen = new Set();
  for (const text of decode(fs.readFileSync(file))) {
    for (const h of scanText(text, opts)) {
      const { line, column } = lineCol(text, h.index);
      const key = `${h.rule}:${line}:${column}`;
      if (!seen.has(key)) {
        seen.add(key);
        results.push({ rule: h.rule, file, line, column });
      }
    }
  }
  return results;
}

function parseArgs(args) {
  const opts = {
    names: DEFAULT_NAMES,
    allowMissing: false,
    quiet: false,
    paths: [],
  };
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === '--names') {
      opts.names = args[(i += 1)];
    } else if (a === '--no-names') {
      opts.names = null;
    } else if (a === '--allow-missing') {
      opts.allowMissing = true;
    } else if (a === '--quiet') {
      opts.quiet = true;
    } else if (a.startsWith('--')) {
      throw new Error(`unknown option ${a}`);
    } else {
      opts.paths.push(a);
    }
  }
  return opts;
}

function main(argv) {
  let opts;
  try {
    opts = parseArgs(argv.slice(2));
  } catch (e) {
    console.error(`scan-pii: ${e.message}`);
    return 2;
  }
  if (opts.paths.length === 0) {
    console.error('scan-pii: give at least one file or directory');
    return 2;
  }
  const nameRe = loadNameMatcher(opts.names);
  const files = [];
  for (const p of opts.paths) {
    if (!fs.existsSync(p)) {
      if (opts.allowMissing) {
        console.log(`scan-pii: skip missing ${p}`);
        continue;
      }
      console.error(`scan-pii: path not found: ${p}`);
      return 2;
    }
    files.push(...listFiles(p));
  }
  const hits = files.flatMap(f => scanFile(f, { nameRe }));
  if (!opts.quiet) {
    for (const h of hits) {
      const rel = path.relative(process.cwd(), h.file) || h.file;
      console.error(`HIT [${h.rule}] ${rel}:${h.line}:${h.column}`);
    }
  }
  const byRule = {};
  hits.forEach(h => {
    byRule[h.rule] = (byRule[h.rule] || 0) + 1;
  });
  if (hits.length) {
    console.error(
      `scan-pii: ${hits.length} hit(s) in ${
        files.length
      } file(s) ${JSON.stringify(byRule)}`,
    );
    return 1;
  }
  console.log(
    `PASS scan-pii: ${files.length} file(s), 0 hits${
      nameRe ? '' : ' (names not checked)'
    }`,
  );
  return 0;
}

module.exports = {
  scanText,
  scanFile,
  loadNameMatcher,
  maskRefs,
  isSlug,
  DEFAULT_NAMES,
};

if (require.main === module) {
  process.exitCode = main(process.argv);
}
