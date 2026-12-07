'use strict';

/**
 * PD-008 self-tests: one seeded violation per rule, no debug-keystore
 * exception, and the real repository. Seeded content is fake bytes built in
 * memory; nothing here is a real key.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  checkSigningFiles,
  trackedFiles,
} = require('../check-no-signing-files');

const ROOT = path.resolve(__dirname, '../..');

const file = (p, content = 'x') => ({
  path: p,
  read: () => (content === null ? null : Buffer.from(content)),
});
const rules = files => checkSigningFiles(files).map(v => v.rule);

// Fake PEM block, assembled so this test file holds no literal key header.
const FAKE_PEM = [
  '-----BEGIN',
  ' RSA PRIVATE KEY-----\nAAAAfakeAAAA\n-----END',
  ' RSA PRIVATE KEY-----\n',
].join('');

test('ordinary source files pass', () => {
  assert.deepEqual(
    rules([
      file('mobile/src/App.jsx', 'export default 1;'),
      file('signing/README.md', '# owner instructions'),
      file('docs/adr/0003-build-variants-debug-field.md', 'keystore text'),
      file('mobile/android/gradle.properties', 'pakdrawFieldCertSha256='),
    ]),
    [],
  );
});

test('no exception for debug keystores (removed from the repo, PD-008)', () => {
  const jks = Buffer.from([0xfe, 0xed, 0xfe, 0xed, 0, 0, 0, 2]);
  for (const p of [
    'mobile/android/app/debug.keystore',
    'android/debug.keystore',
  ]) {
    assert.deepEqual(rules([{ path: p, read: () => jks }]).sort(), [
      'SIGN-KEYSTORE-FILE',
      'SIGN-KEYSTORE-MAGIC',
    ]);
  }
});

test('SIGN-KEYSTORE-FILE: keystore extensions anywhere', () => {
  for (const p of [
    'pakdraw-field.jks',
    'mobile/android/app/release.keystore',
    'tmp/KEY.P12',
    'a/b.pfx',
    'a/b.bks',
    'a/b.jceks',
  ]) {
    assert.ok(rules([file(p)]).includes('SIGN-KEYSTORE-FILE'), p);
  }
});

test('SIGN-PRIVATE-KEY-FILE: .pk8 / .key', () => {
  assert.deepEqual(rules([file('certs/platform.pk8')]), [
    'SIGN-PRIVATE-KEY-FILE',
  ]);
  assert.deepEqual(rules([file('server.key')]), ['SIGN-PRIVATE-KEY-FILE']);
});

test('SIGN-PROPERTIES-FILE: signing properties anywhere', () => {
  for (const p of [
    'mobile/android/keystore.properties',
    'signing.properties',
    'android/key.properties',
    'x/field.keystore.properties',
  ]) {
    assert.ok(rules([file(p)]).includes('SIGN-PROPERTIES-FILE'), p);
  }
});

test('SIGN-SIGNING-DIR: anything in signing/ but the README', () => {
  assert.deepEqual(rules([file('signing/notes.txt')]), ['SIGN-SIGNING-DIR']);
  assert.deepEqual(rules([file('signing/keystore.properties')]).sort(), [
    'SIGN-PROPERTIES-FILE',
    'SIGN-SIGNING-DIR',
  ]);
});

test('SIGN-PRIVATE-KEY: PEM private key in any file', () => {
  assert.deepEqual(rules([file('docs/notes.txt', `hello\n${FAKE_PEM}`)]), [
    'SIGN-PRIVATE-KEY',
  ]);
  const openssh = FAKE_PEM.replace(/RSA/g, 'OPENSSH');
  assert.deepEqual(rules([file('id', openssh)]), ['SIGN-PRIVATE-KEY']);
  // A public certificate is not a private key.
  const cert = ['-----BEGIN', ' CERTIFICATE-----\nAAAA\n'].join('');
  assert.deepEqual(rules([file('ca.pem', cert)]), []);
});

test('SIGN-KEYSTORE-MAGIC: JKS / JCEKS content under any name', () => {
  const jks = Buffer.from([0xfe, 0xed, 0xfe, 0xed, 0, 0, 0, 2]);
  const jceks = Buffer.from([0xce, 0xce, 0xce, 0xce, 0, 0, 0, 2]);
  assert.deepEqual(rules([{ path: 'assets/blob.bin', read: () => jks }]), [
    'SIGN-KEYSTORE-MAGIC',
  ]);
  assert.deepEqual(rules([{ path: 'x.dat', read: () => jceks }]), [
    'SIGN-KEYSTORE-MAGIC',
  ]);
});

test('unreadable (deleted but still tracked) files only get name checks', () => {
  assert.deepEqual(rules([file('src/a.js', null)]), []);
  assert.deepEqual(rules([file('a.jks', null)]), ['SIGN-KEYSTORE-FILE']);
});

test('staged files in a git repo are seen (seeded fake keystore)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pakdraw-sign-'));
  try {
    const git = args => execFileSync('git', args, { cwd: dir, stdio: 'pipe' });
    git(['init', '-q']);
    fs.mkdirSync(path.join(dir, 'signing'));
    fs.writeFileSync(path.join(dir, 'signing', 'pakdraw-field.jks'), 'fake');
    fs.writeFileSync(path.join(dir, 'ok.js'), '1');
    git(['add', '-f', '.']);
    assert.deepEqual(rules(trackedFiles(dir)).sort(), [
      'SIGN-KEYSTORE-FILE',
      'SIGN-SIGNING-DIR',
    ]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('this repository tracks no signing material', () => {
  assert.deepEqual(checkSigningFiles(trackedFiles(ROOT)), []);
});
