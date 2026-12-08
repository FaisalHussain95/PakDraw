'use strict';

/** ADR-0005 §3 self-tests: arm-only field APK, read from a hand-built ZIP. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { checkFieldApkEntries, zipEntryNames } = require('../check-field-apk');

/** Minimal ZIP: central directory records and an end record (no data). */
function fakeZip(names) {
  const cen = names.map(name => {
    const n = Buffer.from(name, 'utf8');
    const h = Buffer.alloc(46);
    h.writeUInt32LE(0x02014b50, 0);
    h.writeUInt16LE(n.length, 28);
    return Buffer.concat([h, n]);
  });
  const dir = Buffer.concat(cen);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(names.length, 8);
  eocd.writeUInt16LE(names.length, 10);
  eocd.writeUInt32LE(dir.length, 12);
  eocd.writeUInt32LE(0, 16);
  return Buffer.concat([dir, eocd]);
}

const ARM = [
  'AndroidManifest.xml',
  'lib/arm64-v8a/libsqlcipher.so',
  'lib/armeabi-v7a/libsqlcipher.so',
  'lib/arm64-v8a/libreactnative.so',
];

test('zip central directory is read', () => {
  assert.deepEqual(zipEntryNames(fakeZip(ARM)), ARM);
  assert.throws(() => zipEntryNames(Buffer.from('not a zip')));
});

test('arm-only APK passes', () => {
  assert.deepEqual(checkFieldApkEntries(ARM), []);
});

test('any x86 library fails', () => {
  const v = checkFieldApkEntries([
    ...ARM,
    'lib/x86/libreactnative.so',
    'lib/x86_64/libsqlcipher.so',
  ]);
  assert.deepEqual(
    v.map(x => x.rule),
    ['FIELD-APK-X86', 'FIELD-APK-X86'],
  );
});

test('an APK without arm64 libraries fails', () => {
  assert.deepEqual(
    checkFieldApkEntries(['AndroidManifest.xml']).map(x => x.rule),
    ['FIELD-APK-NO-ARM'],
  );
});
