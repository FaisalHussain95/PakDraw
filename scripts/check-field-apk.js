#!/usr/bin/env node
/**
 * ADR-0005 §3: the field APK ships armeabi-v7a and arm64-v8a native libraries
 * only. Fails on any lib/x86* entry (x86 is for the emulator debug build).
 *
 * Usage (repo root, after the field build):
 *   node scripts/check-field-apk.js [path/to/field.apk]
 * Without an argument, every .apk under
 * mobile/android/app/build/outputs/apk/field/ is checked.
 *
 * Rules:
 *   FIELD-APK-X86      a lib/x86/ or lib/x86_64/ entry
 *   FIELD-APK-NO-ARM   no lib/arm64-v8a/ entry at all (wrong file or empty build)
 *
 * Reads the ZIP central directory only (no dependency, no extraction).
 */
'use strict';

const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '..');
const FIELD_APK_DIR = 'mobile/android/app/build/outputs/apk/field';

/**
 * Entry names of a ZIP file, from its central directory.
 * @param {Buffer} buf
 * @returns {string[]}
 */
function zipEntryNames(buf) {
  const EOCD = 0x06054b50;
  const CEN = 0x02014b50;
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i -= 1) {
    if (buf.readUInt32LE(i) === EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) {
    throw new Error('not a zip file');
  }
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const names = [];
  for (let n = 0; n < count; n += 1) {
    if (buf.readUInt32LE(off) !== CEN) {
      throw new Error('bad central directory');
    }
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    names.push(buf.toString('utf8', off + 46, off + 46 + nameLen));
    off += 46 + nameLen + extraLen + commentLen;
  }
  return names;
}

/**
 * @param {string[]} names APK entry names
 * @returns {{ rule: string, detail: string }[]}
 */
function checkFieldApkEntries(names) {
  const violations = [];
  for (const name of names) {
    if (/^lib\/x86(?:_64)?\//.test(name)) {
      violations.push({ rule: 'FIELD-APK-X86', detail: name });
    }
  }
  if (!names.some(n => n.startsWith('lib/arm64-v8a/'))) {
    violations.push({ rule: 'FIELD-APK-NO-ARM', detail: 'lib/arm64-v8a/' });
  }
  return violations;
}

function main(argv) {
  let apks = argv.slice(2);
  if (apks.length === 0) {
    const dir = path.join(REPO_ROOT, FIELD_APK_DIR);
    apks = fs.existsSync(dir)
      ? fs
          .readdirSync(dir)
          .filter(f => f.endsWith('.apk'))
          .map(f => path.join(dir, f))
      : [];
  }
  if (apks.length === 0) {
    console.error(
      'check-field-apk: no field APK found. Build first: npm run android:field:ci-test',
    );
    return 2;
  }
  let failed = false;
  for (const apk of apks) {
    const v = checkFieldApkEntries(zipEntryNames(fs.readFileSync(apk)));
    for (const x of v) {
      console.error(`FAIL [${x.rule}] ${x.detail}`);
    }
    if (v.length === 0) {
      console.log(`PASS ${path.relative(REPO_ROOT, apk)}: arm ABIs only`);
    }
    failed = failed || v.length > 0;
  }
  return failed ? 1 : 0;
}

module.exports = { checkFieldApkEntries, zipEntryNames };

if (require.main === module) {
  process.exitCode = main(process.argv);
}
