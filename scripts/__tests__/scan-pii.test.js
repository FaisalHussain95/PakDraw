'use strict';

/**
 * PD-020 scanner self-tests: every seeded positive is reported (AC3), known
 * look-alikes are not (HMAC refs, serials, logcat timestamps), the CLI exit
 * codes work, and the Jest log capture really captures console output (AC4).
 * Samples use fictitious 99999- IDs and the PD-010 name list.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const {
  scanText,
  scanFile,
  loadNameMatcher,
  DEFAULT_NAMES,
} = require('../scan-pii');
const { generate } = require('../generate-synthetic-fixtures');

const ROOT = path.resolve(__dirname, '../..');
const SCAN = path.join(ROOT, 'scripts/scan-pii.js');
const nameRe = loadNameMatcher(DEFAULT_NAMES);
const rulesOf = (text, opts = { nameRe }) =>
  [...new Set(scanText(text, opts).map(h => h.rule))].sort();

const urdu = s => s.replace(/\d/g, c => String.fromCharCode(0x06f0 + +c));
const arabic = s => s.replace(/\d/g, c => String.fromCharCode(0x0660 + +c));

const POSITIVES = {
  'PII-ID': [
    'id=99999-1234567-1',
    'id=9999912345671',
    'id=99999 1234567 1',
    'id=99999 - 1234567 - 1',
    'id=99999–1234567–1',
    'id=99999−1234567−1',
    'id=99999-12345671',
    'id=999991234567-1',
    `id=${urdu('99999-1234567-1')}`,
    `id=${arabic('9999912345671')}`,
    `id=${urdu('99999')}–${urdu('1234567')}–${urdu('1')}`,
    '{"identityNumber":"99999-7654321-0"}',
  ],
  'PII-DATE': [
    'dob 03.07.1990',
    'dob 3.7.1990',
    'dob 03-07-1990',
    'dob 03/07/1990',
    'dob 1990-07-03',
    'dob 1990-07-02T19:00:00.000Z',
    'dob 1990/07/03',
    `dob ${urdu('03.07.1990')}`,
    `dob ${arabic('1990-07-03')}`,
    'dob 03 Jul 1990',
    'dob 3-JUL-1990',
    'dob July 3, 1990',
    '{"dateOfBirth":"29.02.2000"}',
  ],
  'PII-MRZ': [
    'I<PAKPQ097812089999913530160<<',
    '7402175F3011238PAK<<<<<<<<<<<8',
    'SHAH<<MEHWISH<<<<<<<<<<<<<<<<<',
    'line I<PAKPQ0978',
    'P<PAKKHAN<<AHMED<<<<<<<<<<<<<<<<<<<<<<<<<<<<',
  ],
  'PII-NAME': [
    'holder Bilal',
    'name=Ayesha Qureshi',
    'name: MALIK',
    'نام: عائشہ',
    'locality Farzi Nagar',
    'ref-Khan-x',
  ],
  'PII-ADDRESS': [
    'Present Address: x',
    'House No. 12',
    'Street 4',
    'موجودہ پتہ',
  ],
};

for (const [rule, samples] of Object.entries(POSITIVES)) {
  test(`AC3: every seeded ${rule} sample is reported`, () => {
    for (const s of samples) {
      assert.ok(
        rulesOf(s).includes(rule),
        `${rule} missed: ${JSON.stringify(s)}`,
      );
    }
  });
}

test('AC2: hits give positions only (the output format never needs the value)', () => {
  const hits = scanText('ok\nx 99999-1234567-1', { nameRe });
  assert.deepEqual(Object.keys(hits[0]).sort(), ['index', 'length', 'rule']);
});

test('no false positive on clean redacted log lines', () => {
  const clean = [
    '12-07 17:46:00.123  4321  4400 I PakDraw: REG_OK ticket=T-000123 device=A01 ms=412',
    'event=DUP_HIT ticket=000981 origin=A03 durationMs=87',
    'serial 123456789012 ghost 12345',
    'count=14 digits 12345678901234',
    'birthYear=1990',
    'version 0.88.2 build 20261207',
    'epochSeconds=1765123456',
    'uuid 3f2b1c9e-8a7d-4e6f-9b0a-1c2d3e4f5a6b',
    'reason=underage code=MAJ_UNDERAGE',
    'Address book sync disabled', // "address" without a marker word
    'I PakDraw: state=stable quality=0.82 hints=hold_still',
    'sha256-AbCdEf0123456789_-AbCdEf0123456789_-AbCdE',
  ].join('\n');
  assert.deepEqual(scanText(clean, { nameRe }), []);
});

test('no false positive on 10,000 base64url HMAC references (ADR-0001 §4.4)', () => {
  const key = Buffer.alloc(32, 7);
  const refs = [];
  for (let i = 0; i < 10000; i += 1) {
    const id = `99999-${String(i).padStart(7, '0')}-${i % 10}`;
    refs.push(
      crypto.createHmac('sha256', key).update(`PDv1|${id}`).digest('base64url'),
    );
  }
  assert.ok(refs.every(r => r.length === 43));
  const text = refs.map((r, i) => `ref=${r} ticket=${i}`).join('\n');
  assert.deepEqual(scanText(text, { nameRe }), []);
});

test('hex digests are noted as a risk: 13-digit runs inside hex DO hit', () => {
  // Documents why ADR-0001 chose base64url: hex refs would trip PII-ID.
  assert.deepEqual(rulesOf('ref=ab1234567890123cd'), ['PII-ID']);
});

test('every PD-010 fixture value is caught when it lands in a log', () => {
  const files = generate();
  const fronts = files['fronts.json'].fixtures.filter(f =>
    f.variants.includes('clean'),
  );
  for (const f of fronts) {
    for (const b of f.blocks.filter(x =>
      /^value:(identityNumber|dateOfBirth|name|nameUrdu)$/.test(x.role),
    )) {
      assert.ok(
        scanText(`log ${b.text}`, { nameRe }).length > 0,
        `${f.id} ${b.role}`,
      );
    }
  }
  for (const m of files['mrz.json'].fixtures) {
    for (const line of m.lines) {
      assert.ok(
        rulesOf(line).includes('PII-MRZ') || rulesOf(line).includes('PII-NAME'),
        m.id,
      );
    }
  }
});

test('files: UTF-8 export, UTF-16LE dump and binary SQLite-like file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd020-'));
  try {
    const csv = path.join(dir, 'export.csv');
    fs.writeFileSync(csv, 'ticket,ref\n000001,ok\n000002,99999-1234567-1\n');
    assert.deepEqual(
      scanFile(csv, { nameRe }).map(h => [h.rule, h.line, h.column]),
      [['PII-ID', 3, 8]],
    );
    const u16 = path.join(dir, 'dump.txt');
    fs.writeFileSync(
      u16,
      Buffer.from(
        'ticket 000002 dob 03.07.1990 and more padding text',
        'utf16le',
      ),
    );
    assert.ok(scanFile(u16, { nameRe }).some(h => h.rule === 'PII-DATE'));
    const db = path.join(dir, 'pakdraw.db');
    fs.writeFileSync(
      db,
      Buffer.concat([
        Buffer.from('SQLite format 3\0'),
        Buffer.alloc(200, 0),
        Buffer.from('\x07\x1bBilal\x0099999-1234567-1'),
      ]),
    );
    const rules = scanFile(db, { nameRe }).map(h => h.rule);
    assert.ok(
      rules.includes('PII-ID') && rules.includes('PII-NAME'),
      rules.join(),
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function runCli(args) {
  return spawnSync(process.execPath, [SCAN, ...args], { encoding: 'utf8' });
}

test('CLI: exit 1 with rule + position and no value; exit 0 when clean; exit 2 on bad usage', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd020-cli-'));
  try {
    fs.mkdirSync(path.join(dir, 'logs'));
    fs.writeFileSync(path.join(dir, 'logs/ok.log'), 'REG_OK ticket=000001\n');
    let r = runCli([dir]);
    assert.equal(r.status, 0, r.stderr);
    fs.writeFileSync(
      path.join(dir, 'logs/bad.log'),
      'x\nname=Zainab dob=03.07.1990 id=9999912345671\n',
    );
    r = runCli([dir]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /HIT \[PII-ID\] .*bad\.log:2:/);
    assert.match(r.stderr, /HIT \[PII-DATE\]/);
    assert.match(r.stderr, /HIT \[PII-NAME\]/);
    for (const value of ['Zainab', '03.07.1990', '9999912345671']) {
      assert.ok(!r.stderr.includes(value) && !r.stdout.includes(value), value);
    }
    assert.equal(runCli([]).status, 2);
    assert.equal(runCli([path.join(dir, 'missing')]).status, 2);
    assert.equal(
      runCli(['--allow-missing', path.join(dir, 'missing')]).status,
      0,
    );
    r = runCli(['--no-names', path.join(dir, 'logs/bad.log')]);
    assert.equal(r.status, 1);
    assert.doesNotMatch(r.stderr, /PII-NAME/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AC4: the Jest log-capture reporter captures console output of code under test', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd020-jest-'));
  const logs = path.join(dir, 'logs');
  try {
    const proj = path.join(dir, 'proj');
    fs.mkdirSync(proj);
    fs.writeFileSync(
      path.join(proj, 'jest.config.js'),
      "module.exports = { testEnvironment: 'node', transform: {} };\n",
    );
    // Test title holds an ID: it must NOT be captured; the console.warn must be.
    fs.writeFileSync(
      path.join(proj, 'leak.test.js'),
      [
        "test('title with 99999-1111111-1 is not captured', () => {",
        "  console.warn('leak ' + ['99999', '2222222', '2'].join('-'));",
        '});',
        '',
      ].join('\n'),
    );
    const r = spawnSync(
      process.execPath,
      [
        path.join(ROOT, 'node_modules/jest/bin/jest.js'),
        '--ci',
        '--verbose=false',
        '--rootDir',
        proj,
        '--reporters',
        path.join(ROOT, 'scripts/jest-log-capture-reporter.js'),
      ],
      {
        cwd: proj,
        encoding: 'utf8',
        env: { ...process.env, PAKDRAW_LOG_CAPTURE_DIR: logs },
      },
    );
    assert.equal(r.status, 0, r.stderr);
    const log = fs.readFileSync(path.join(logs, 'proj.log'), 'utf8');
    assert.match(log, /# pakdraw-log-capture files=1 messages=1/);
    assert.ok(!log.includes('1111111'), 'test titles must not be captured');
    const scan = runCli(['--no-names', logs]);
    assert.equal(scan.status, 1);
    assert.match(scan.stderr, /PII-ID/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
