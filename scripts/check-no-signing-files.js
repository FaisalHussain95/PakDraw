#!/usr/bin/env node
/**
 * PD-008 (security review H1): fail if git tracks signing material. The real
 * field key and its properties file stay in the gitignored signing/ directory
 * on the owner's machine (signing/README.md). CI never holds them.
 *
 * Usage (repo root):
 *   node scripts/check-no-signing-files.js
 *
 * Checks every file from `git ls-files` (tracked or staged).
 *
 * Rules:
 *   SIGN-KEYSTORE-FILE    keystore extension (.jks .keystore .p12 .pfx .bks .jceks)
 *   SIGN-PRIVATE-KEY-FILE private key extension (.pk8 .key)
 *   SIGN-PROPERTIES-FILE  keystore.properties, signing.properties, key.properties,
 *                         *.keystore.properties
 *   SIGN-SIGNING-DIR      anything under signing/ except signing/README.md
 *   SIGN-PRIVATE-KEY      content holds a PEM / OpenSSH private key block
 *   SIGN-KEYSTORE-MAGIC   content starts with the JKS or JCEKS magic number
 *
 * No exception, not even a debug keystore (owner decision, PD-008): debug
 * builds use each developer's ~/.android/debug.keystore, the AGP default.
 */
'use strict';

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '..');

const KEYSTORE_EXT = new Set([
  '.jks',
  '.keystore',
  '.p12',
  '.pfx',
  '.bks',
  '.jceks',
]);
const PRIVATE_KEY_EXT = new Set(['.pk8', '.key']);
const PROPERTIES_NAMES = new Set([
  'keystore.properties',
  'signing.properties',
  'key.properties',
]);
const SIGNING_DIR_ALLOWED = new Set(['signing/README.md']);

// Built from parts so this file does not itself look like a key block.
const PEM_PRIVATE = new RegExp(
  ['-----BEGIN', ' (?:[A-Z0-9]+ )*PRIVATE KEY', '-----'].join(''),
);
const MAGIC = [
  Buffer.from([0xfe, 0xed, 0xfe, 0xed]), // JKS
  Buffer.from([0xce, 0xce, 0xce, 0xce]), // JCEKS
];

/** Content checks are skipped above this size (no key file is that large). */
const MAX_SCAN_BYTES = 5 * 1024 * 1024;

/**
 * @param {{ path: string, read: () => (Buffer|null) }[]} files repo-relative
 *   POSIX paths; `read` returns the content, or null if absent/unreadable.
 * @returns {{ rule: string, detail: string }[]}
 */
function checkSigningFiles(files) {
  const violations = [];
  for (const file of files) {
    const p = file.path;
    const lower = p.toLowerCase();
    const base = path.posix.basename(lower);
    const ext = path.posix.extname(lower);

    if (KEYSTORE_EXT.has(ext)) {
      violations.push({ rule: 'SIGN-KEYSTORE-FILE', detail: p });
    } else if (PRIVATE_KEY_EXT.has(ext)) {
      violations.push({ rule: 'SIGN-PRIVATE-KEY-FILE', detail: p });
    }
    if (PROPERTIES_NAMES.has(base) || base.endsWith('.keystore.properties')) {
      violations.push({ rule: 'SIGN-PROPERTIES-FILE', detail: p });
    }
    if (p.startsWith('signing/') && !SIGNING_DIR_ALLOWED.has(p)) {
      violations.push({ rule: 'SIGN-SIGNING-DIR', detail: p });
    }

    const content = file.read();
    if (!content || content.length > MAX_SCAN_BYTES) {
      continue;
    }
    if (MAGIC.some(m => content.subarray(0, 4).equals(m))) {
      violations.push({ rule: 'SIGN-KEYSTORE-MAGIC', detail: p });
    }
    if (PEM_PRIVATE.test(content.toString('latin1'))) {
      violations.push({ rule: 'SIGN-PRIVATE-KEY', detail: p });
    }
  }
  return violations;
}

/** Tracked and staged files of the repo at `root`, as lazy readers. */
function trackedFiles(root) {
  const out = execFileSync('git', ['ls-files', '-z'], {
    cwd: root,
    maxBuffer: 64 * 1024 * 1024,
  });
  return out
    .toString('utf8')
    .split('\0')
    .filter(Boolean)
    .map(p => ({
      path: p,
      read: () => {
        try {
          const abs = path.join(root, p);
          return fs.statSync(abs).isFile() ? fs.readFileSync(abs) : null;
        } catch {
          return null;
        }
      },
    }));
}

function main() {
  const files = trackedFiles(REPO_ROOT);
  const violations = checkSigningFiles(files);
  if (violations.length === 0) {
    console.log(`PASS no signing material tracked (${files.length} files)`);
    return 0;
  }
  for (const v of violations) {
    console.error(`FAIL [${v.rule}] ${v.detail}`);
  }
  console.error(
    'Signing material must stay in the gitignored signing/ directory (signing/README.md).',
  );
  return 1;
}

module.exports = { checkSigningFiles, trackedFiles };

if (require.main === module) {
  process.exitCode = main();
}
