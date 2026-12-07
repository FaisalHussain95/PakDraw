'use strict';

/**
 * PD-006 self-tests: the guard reports seeded violations (AC4) and the real
 * repo passes. Non-fictitious ID samples are assembled at runtime so this file
 * itself never contains one (the guard scans it too).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const {
  checkFile,
  checkRepo,
  listRepoFiles,
  imageMagic,
} = require('../check-fictitious-data');

const ROOT = path.resolve(__dirname, '../..');
const rules = vs => vs.map(v => v.rule);
const txt = s => Buffer.from(s, 'utf8');

// Non-fictitious sample built at runtime (prefix 12345, not 99999).
const NOT_FICT = ['12345', '6789012', '3'];
const URDU = d =>
  d.replace(/\d/g, c => String.fromCharCode(0x06f0 + Number(c)));
const ARABIC = d =>
  d.replace(/\d/g, c => String.fromCharCode(0x0660 + Number(c)));

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const JPEG = Buffer.from('ffd8ffe000104a464946', 'hex');

test('AC1: .gitignore ignores specimens-private/', () => {
  const out = execFileSync(
    'git',
    ['check-ignore', '--no-index', 'specimens-private/x.jpg'],
    { cwd: ROOT, encoding: 'utf8' },
  );
  assert.match(out, /specimens-private/);
});

test('AC2: an image outside the allow-list is reported', () => {
  for (const [rel, buf] of [
    ['fixtures/synthetic/card.jpg', JPEG],
    ['docs/photo.png', PNG],
    ['mobile/src/assets/x.webp', txt('RIFF....WEBP')],
    ['docs/scan.pdf', txt('%PDF-1.7')],
    ['fixtures/a.heic', txt('anything')],
  ]) {
    assert.ok(rules(checkFile(rel, buf)).includes('REPO-NO-IMAGE'), rel);
  }
});

test('AC2: a renamed image (magic bytes) is reported', () => {
  assert.equal(imageMagic(JPEG), 'jpeg');
  assert.equal(imageMagic(PNG), 'png');
  assert.ok(
    rules(checkFile('fixtures/synthetic/front.json', JPEG)).includes(
      'REPO-NO-IMAGE',
    ),
  );
  const heic = Buffer.concat([
    Buffer.from('00000018', 'hex'),
    txt('ftypheic0000'),
  ]);
  assert.ok(rules(checkFile('docs/notes.bin', heic)).includes('REPO-NO-IMAGE'));
});

test('AC2: template launcher icons are allow-listed', () => {
  for (const rel of [
    'mobile/android/app/src/main/res/mipmap-hdpi/ic_launcher.png',
    'mobile/android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_round.png',
  ]) {
    assert.deepEqual(checkFile(rel, PNG), [], rel);
  }
  // ... but not any PNG dropped into a mipmap folder
  assert.ok(
    rules(
      checkFile('mobile/android/app/src/main/res/mipmap-hdpi/card.png', PNG),
    ).includes('REPO-NO-IMAGE'),
  );
});

test('AC3: a non-fictitious ID is reported in every shape and digit script', () => {
  const samples = [
    NOT_FICT.join('-'),
    NOT_FICT.join(''),
    NOT_FICT.join(' '),
    NOT_FICT.join(' - '),
    NOT_FICT.join('–'),
    `${NOT_FICT[0]}-${NOT_FICT[1]}${NOT_FICT[2]}`,
    URDU(NOT_FICT.join('-')),
    ARABIC(NOT_FICT.join('')),
  ];
  for (const s of samples) {
    const v = checkFile('fixtures/synthetic/x.json', txt(`{"id":"${s}"}\n`));
    assert.deepEqual(rules(v), ['REPO-FICTITIOUS-ID'], JSON.stringify(s));
    assert.equal(v[0].line, 1);
    assert.ok(!v[0].detail.includes(NOT_FICT[1]), 'value must not be echoed');
  }
});

test('AC3: the check covers tests, docs and code, with a line number', () => {
  const body = `# Notes\n\nExample: ${NOT_FICT.join('-')}\n`;
  for (const rel of [
    'docs/qa/x.md',
    'packages/domain/test/x.test.js',
    'mobile/android/scanner-core/src/test/kotlin/X.kt',
  ]) {
    const v = checkFile(rel, txt(body));
    assert.deepEqual(rules(v), ['REPO-FICTITIOUS-ID'], rel);
    assert.equal(v[0].line, 3);
  }
});

test('AC3: fictitious IDs and non-ID numbers pass', () => {
  const ok = [
    '99999-1234567-1',
    '9999912345671',
    URDU('99999-7654321-0'),
    ARABIC('9999900000011'),
    '12-digit serial 123456789012',
    'ghost 12345',
    '14 digits 12345678901234',
    'phone 0300-1234567',
    'misplaced 1234-51234567-1',
  ].join('\n');
  assert.deepEqual(checkFile('fixtures/synthetic/x.json', txt(ok)), []);
});

test('real-card filenames and private paths are reported', () => {
  const cases = [
    ['IMG_20261207_101500.json', 'REPO-REAL-CARD-NAME'],
    ['docs/WhatsApp Image 2026-12-07 at 10.15.00.txt', 'REPO-REAL-CARD-NAME'],
    ['docs/Screenshot_20261207.txt', 'REPO-REAL-CARD-NAME'],
    ['fixtures/my-cnic-front.zip', 'REPO-REAL-CARD-NAME'],
    ['fixtures/nicop_back.bin', 'REPO-REAL-CARD-NAME'],
    ['specimens-private/notes.md', 'REPO-PRIVATE-PATH'],
    ['fixtures/front.real.json', 'REPO-PRIVATE-PATH'],
    ['bench/run1.ocr.txt', 'REPO-PRIVATE-PATH'],
    ['bench/run1.mrz.txt', 'REPO-PRIVATE-PATH'],
  ];
  for (const [rel, rule] of cases) {
    assert.ok(rules(checkFile(rel, txt('x'))).includes(rule), rel);
  }
  // Source files named after the card family are fine.
  for (const rel of [
    'mobile/android/scanner-core/src/main/kotlin/CnicFrontParser.kt',
    'fixtures/synthetic/nicop-backs.json',
    'docs/cnic-notes.md',
  ]) {
    assert.deepEqual(checkFile(rel, txt('x')), [], rel);
  }
});

test('AC4: checkRepo reports a seeded violating tree and passes a clean one', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd006-'));
  try {
    fs.mkdirSync(path.join(dir, 'fixtures'));
    fs.writeFileSync(
      path.join(dir, 'fixtures/ok.json'),
      '{"id":"99999-1234567-1"}',
    );
    assert.deepEqual(checkRepo(dir, ['fixtures/ok.json']), []);
    fs.writeFileSync(path.join(dir, 'fixtures/card.jpg'), JPEG);
    fs.writeFileSync(
      path.join(dir, 'fixtures/bad.json'),
      `{"id":"${NOT_FICT.join('-')}"}`,
    );
    const v = checkRepo(dir, [
      'fixtures/ok.json',
      'fixtures/card.jpg',
      'fixtures/bad.json',
      'fixtures/deleted.json',
    ]);
    assert.deepEqual(rules(v).sort(), ['REPO-FICTITIOUS-ID', 'REPO-NO-IMAGE']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the CLI exits non-zero on a seeded violation', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd006-cli-'));
  try {
    const bad = path.join(dir, 'bad.json');
    fs.writeFileSync(bad, `{"id":"${NOT_FICT.join('')}"}`);
    let code = 0;
    let stderr = '';
    try {
      execFileSync(
        process.execPath,
        [path.join(ROOT, 'scripts/check-fictitious-data.js'), bad],
        { encoding: 'utf8', stdio: 'pipe' },
      );
    } catch (e) {
      code = e.status;
      stderr = e.stderr;
    }
    assert.equal(code, 1);
    assert.match(stderr, /REPO-FICTITIOUS-ID/);
    assert.ok(!stderr.includes(NOT_FICT[1]), 'value must not be echoed');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the current repository passes the guard', () => {
  const v = checkRepo(ROOT, listRepoFiles(ROOT));
  assert.deepEqual(
    v.map(x => `${x.rule} ${x.file}:${x.line || ''}`),
    [],
    'fix or remove the reported files',
  );
});
