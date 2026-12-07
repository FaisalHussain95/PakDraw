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
 * Rules (output gives rule + file:line:col, NEVER the matched value):
 *   PII-ID       13-digit ID shape, any digit script (ASCII, Arabic-Indic,
 *                Urdu), with dashes, dash variants, spaces, one dash or none
 *   PII-DATE     full date: DD.MM.YYYY, DD-MM-YYYY, DD/MM/YYYY, YYYY-MM-DD
 *                (also inside ISO datetimes), "03 Jul 1990", "Jul 03, 1990",
 *                in any digit script. Year-only and logcat "MM-DD hh:mm" are not hits.
 *   PII-MRZ      MRZ-like runs: 24..48 chars of [A-Z0-9<] containing '<',
 *                a PAK document line-1 prefix, or a TD1/TD3 line-2 core
 *   PII-NAME     any given name, surname or locality of the PD-010 list
 *                (Latin or Urdu, whole word, case-insensitive)
 *   PII-ADDRESS  address markers ("Present Address", "House No. 12", Urdu labels)
 *
 * False positives avoided on purpose:
 *   - HMAC refs (ADR-0001 §4.4: base64url, 43 chars) never contain '<', so no
 *     MRZ hit; 13 consecutive digits in one is ~1e-10. For the name rule,
 *     43-char base64url tokens are masked, because a short name can appear
 *     between two '-' of a ref.
 *   - 12-digit serials, 5-digit ghost numbers, 14+ digit runs, epoch seconds.
 * Known true-positive-by-design: 13-digit epoch milliseconds look like an ID.
 * Logs and exports must not carry them (use durations or epoch seconds).
 */
'use strict';

const fs = require('fs');
const path = require('path');
const {
  fold,
  findIds,
  findDates,
  findMrz,
  ADDRESS_RES,
  collect,
  wordListRegExp,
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

function maskRefs(text) {
  return text.replace(B64URL_REF, m => ' '.repeat(m.length));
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
  return wordListRegExp([...names, ...localities]);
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
  push('PII-ADDRESS', collect(fold(text), ADDRESS_RES));
  if (opts.nameRe) {
    push('PII-NAME', collect(maskRefs(text), [opts.nameRe]));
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
  DEFAULT_NAMES,
};

if (require.main === module) {
  process.exitCode = main(process.argv);
}
