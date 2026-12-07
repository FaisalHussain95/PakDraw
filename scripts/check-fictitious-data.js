#!/usr/bin/env node
/**
 * PD-006: repo guard against real identity data.
 *
 * Usage:
 *   node scripts/check-fictitious-data.js            # tracked + untracked (not ignored) files
 *   node scripts/check-fictitious-data.js <file...>  # only these files
 *
 * Rules (each violation names its rule; matched values are never printed):
 *   REPO-NO-IMAGE         an image/PDF file (by extension or by magic bytes) that
 *                         is not on the allow-list (template launcher icons)
 *   REPO-PRIVATE-PATH     a path under specimens-private/ or bench-output/, or a
 *                         *.real.*, *.ocr.txt, *.mrz.txt file (see .gitignore)
 *   REPO-REAL-CARD-NAME   a filename that looks like a phone/scanner capture
 *                         (IMG_20261207_..., PXL_..., WhatsApp Image ..., Screenshot_...,
 *                         CamScanner ...) or a card capture (cnic/nicop/id-card in
 *                         the name of a non-source file)
 *   REPO-FICTITIOUS-ID    a 13-digit ID shape (any digit script, with or without
 *                         separators) whose first five digits are not 99999 (D-7)
 *
 * The ID rule runs on every text file except package-lock.json. Fixtures,
 * tests, docs and code all count: a real ID in a doc is as bad as in a test.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { findIds, lineCol } = require('./lib/pii-patterns');

const REPO_ROOT = path.resolve(__dirname, '..');

const FICTITIOUS_PREFIX = '99999';

// Paths (repo-relative, POSIX) where an image is allowed. Keep this list
// short and specific; PD-031 synthetic scenes will add their own entry.
const IMAGE_ALLOW_LIST = [
  /^mobile\/android\/app\/src\/[a-z]+\/res\/mipmap-[a-z]+\/ic_launcher(?:_round|_foreground|_background)?\.(?:png|webp)$/,
];

const IMAGE_EXT =
  /\.(?:jpe?g|png|webp|heic|heif|avif|gif|bmp|tiff?|pdf|dng|cr2|nef|arw|raw|jp2|jfif)$/i;

// Files skipped by the text rules (generated, huge, no fixtures inside).
const TEXT_SKIP = [/(^|\/)package-lock\.json$/];

const PRIVATE_PATH = [
  /(^|\/)specimens-private\//i,
  /(^|\/)bench-output\//i,
  /\.real\.[^/]+$/i,
  /\.(?:ocr|mrz)\.txt$/i,
];

// Camera roll / messaging / scanner app names.
const CAPTURE_NAME = [
  /^(?:IMG|VID|PXL|DSC|DCIM|MVIMG)[_-]?\d{4,}/i,
  /^WhatsApp (?:Image|Video)/i,
  /^Screenshot[ _-]/i,
  /^CamScanner/i,
  /^Scan(?:ned)?[ _-]?\d/i,
];

// Card words in a file name. Source and doc files may legitimately be named
// after the card family (cnicParser.kt, nicop-fronts.json), so this applies
// only to other extensions (images, archives, office docs, unknown).
const CARD_WORD =
  /(?:^|[^a-z])(?:s?cnic|s?nicop|poc|id[ _-]?card|smart[ _-]?card|shanakhti)(?:[^a-z]|$)/i;
const SOURCE_EXT =
  /\.(?:js|jsx|cjs|mjs|ts|tsx|json|md|kt|kts|java|gradle|xml|properties|txt|yml|yaml|sh|pro|cfg|toml|lock|snap)$/i;

function isAllowedImage(rel) {
  return IMAGE_ALLOW_LIST.some(re => re.test(rel));
}

/**
 * Magic bytes of image and PDF formats, so a renamed photo is still caught.
 * @param {Buffer} buf first bytes of a file
 */
function imageMagic(buf) {
  if (buf.length < 4) {
    return null;
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'jpeg';
  }
  if (buf.slice(0, 4).toString('hex') === '89504e47') {
    return 'png';
  }
  if (buf.slice(0, 4).toString('latin1') === '%PDF') {
    return 'pdf';
  }
  if (buf.slice(0, 3).toString('latin1') === 'GIF') {
    return 'gif';
  }
  if (
    buf.length >= 12 &&
    buf.slice(0, 4).toString('latin1') === 'RIFF' &&
    buf.slice(8, 12).toString('latin1') === 'WEBP'
  ) {
    return 'webp';
  }
  if (buf.length >= 12 && buf.slice(4, 8).toString('latin1') === 'ftyp') {
    const brand = buf.slice(8, 12).toString('latin1');
    if (/^(?:hei|hev|mif1|msf1|avif|avis)/.test(brand)) {
      return 'heif';
    }
  }
  if (
    buf.slice(0, 4).toString('hex') === '49492a00' ||
    buf.slice(0, 4).toString('hex') === '4d4d002a'
  ) {
    return 'tiff';
  }
  return null;
}

function isBinary(buf) {
  const n = Math.min(buf.length, 8000);
  for (let i = 0; i < n; i += 1) {
    if (buf[i] === 0) {
      return true;
    }
  }
  return false;
}

/**
 * Checks one file. Pure apart from reading `content` if not given.
 * @param {string} rel repo-relative POSIX path
 * @param {Buffer} content file bytes
 * @returns {{ rule: string, file: string, line?: number, column?: number, detail: string }[]}
 */
function checkFile(rel, content) {
  const violations = [];
  const base = rel.split('/').pop();
  const add = (rule, detail, pos) =>
    violations.push({ rule, file: rel, ...(pos || {}), detail });

  if (PRIVATE_PATH.some(re => re.test(rel))) {
    add(
      'REPO-PRIVATE-PATH',
      'private specimen / raw OCR / bench path must never be committed',
    );
  }

  const magic = imageMagic(content);
  if ((IMAGE_EXT.test(base) || magic) && !isAllowedImage(rel)) {
    add(
      'REPO-NO-IMAGE',
      magic
        ? `image content (${magic}) outside the allow-list`
        : 'image/PDF extension outside the allow-list',
    );
  }

  if (CAPTURE_NAME.some(re => re.test(base))) {
    add('REPO-REAL-CARD-NAME', 'file name looks like a phone/scanner capture');
  } else if (CARD_WORD.test(base) && !SOURCE_EXT.test(base)) {
    add('REPO-REAL-CARD-NAME', 'non-source file named after an identity card');
  }

  if (!magic && !isBinary(content) && !TEXT_SKIP.some(re => re.test(rel))) {
    const text = content.toString('utf8');
    for (const hit of findIds(text)) {
      if (!hit.digits.startsWith(FICTITIOUS_PREFIX)) {
        add(
          'REPO-FICTITIOUS-ID',
          `13-digit ID shape without the fictitious ${FICTITIOUS_PREFIX}- prefix (D-7)`,
          lineCol(text, hit.index),
        );
      }
    }
  }
  return violations;
}

/** Tracked + untracked-but-not-ignored files, repo-relative. */
function listRepoFiles(root) {
  const out = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  return [...new Set(out.split('\0').filter(Boolean))];
}

function checkRepo(root, files) {
  const violations = [];
  for (const rel of files) {
    const abs = path.join(root, rel);
    let stat;
    try {
      stat = fs.statSync(abs);
    } catch (e) {
      continue; // deleted in the working tree
    }
    if (!stat.isFile()) {
      continue;
    }
    violations.push(
      ...checkFile(rel.split(path.sep).join('/'), fs.readFileSync(abs)),
    );
  }
  return violations;
}

function format(v) {
  const pos = v.line ? `:${v.line}:${v.column}` : '';
  return `FAIL [${v.rule}] ${v.file}${pos}: ${v.detail}`;
}

function main(argv) {
  const args = argv.slice(2);
  const files = args.length
    ? args.map(a => path.relative(REPO_ROOT, path.resolve(a)))
    : listRepoFiles(REPO_ROOT);
  const violations = checkRepo(REPO_ROOT, files);
  for (const v of violations) {
    console.error(format(v));
  }
  if (violations.length === 0) {
    console.log(
      `PASS check-fictitious-data: ${files.length} files, no real-data violation`,
    );
    return 0;
  }
  console.error(
    `check-fictitious-data: ${violations.length} violation(s). ` +
      'Use invented values only (IDs 99999-...), never real card images.',
  );
  return 1;
}

module.exports = {
  checkFile,
  checkRepo,
  listRepoFiles,
  imageMagic,
  IMAGE_ALLOW_LIST,
};

if (require.main === module) {
  process.exitCode = main(process.argv);
}
