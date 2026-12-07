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
  maskRefs,
  isSlug,
  DEFAULT_NAMES,
} = require('../scan-pii');
const { findIds, fold, mrzCheckDigit } = require('../lib/pii-patterns');
const {
  readWorkspaces,
  minMessagesFor,
  runWorkspace,
  exitCodeOf,
} = require('../test-pii-logs');
const { generate } = require('../generate-synthetic-fixtures');

const ROOT = path.resolve(__dirname, '../..');
const SCAN = path.join(ROOT, 'scripts/scan-pii.js');
const nameRe = loadNameMatcher(DEFAULT_NAMES);
const rulesOf = (text, opts = { nameRe }) =>
  [...new Set(scanText(text, opts).map(h => h.rule))].sort();

const urdu = s => s.replace(/\d/g, c => String.fromCharCode(0x06f0 + +c));
const arabic = s => s.replace(/\d/g, c => String.fromCharCode(0x0660 + +c));
const fullwidth = s => s.replace(/\d/g, c => String.fromCharCode(0xff10 + +c));
// JSON-style escape of every character (as ensure_ascii serializers do).
const uEscape = s =>
  [...s]
    .map(c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)
    .join('');
const LRM = '\u200E';
const RLM = '\u200F';
const ZWSP = '\u200B';
const ALM = '\u061C';
const LRI = '\u2066';
const PDI = '\u2069';
const BOM = '\uFEFF';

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
    // review fix 1: separators '.', '/', '_', tab, runs of up to 3
    'id=99999.1234567.1',
    'id=99999/1234567/1',
    'id=99999_1234567_1',
    'id=99999\t1234567\t1',
    'id=99999 --1234567-- 1',
    'id=99999._1234567_.1',
    'id=99999 / 1234567 / 1',
    'id=99999_12345671',
    'id=999991234567/1',
    // bidi / zero-width marks inside the number
    `id=99999${ZWSP}1234567${ZWSP}1`,
    `id=99999${LRM}-1234567-${RLM}1`,
    `id=${LRI}99999-1234567-1${PDI}`,
    `id=9999${ALM}912345671`,
    `id=${BOM}99999-1234567-1`,
    `id=${urdu('99999')}\u200F-${urdu('1234567')}\u200F-${urdu('1')}`,
    // fullwidth digits
    `id=${fullwidth('99999-1234567-1')}`,
    `id=${fullwidth('9999912345671')}`,
    // JSON \\uXXXX escapes
    `{"id":"${uEscape('99999-1234567-1')}"}`,
    `{"id":"\\u0039\\u0039999-1234567-1"}`,
    `{"id":"${uEscape(urdu('9999912345671'))}"}`,
    // split across consecutive quoted JSON values / array items
    '{"p1":"99999","p2":"1234567","p3":"1"}',
    '{"head": "99999", "body": "1234567-1"}',
    '["99999","12345671"]',
    '{"a":"99999","b":"1234567","c":"1","d":"x"}',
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
    // review fix 2: mixed and space separators
    'dob 03.07-1990',
    'dob 03/07.1990',
    'dob 1990.07-03',
    'dob 03 07 1990',
    'dob 03 - 07 - 1990',
    'dob 1990 07 03',
    'dob 03\t07\t1990',
    // 2-digit year
    'dob 03.07.90',
    'dob 03-07-90',
    'dob 03/07/90',
    // compact
    'dob=19900703',
    'dob=03071990',
    'dob 19900703T000000Z',
    '{"dob":"20100229"}',
    // month names
    'dob 3-Jul-90',
    'dob 03JUL90',
    'dob 3 july 90',
    'dob 03 Sept. 1990',
    // Urdu month names, ASCII and Urdu digits
    'تاریخ پیدائش 03 جولائی 1990',
    `تاریخ پیدائش ${urdu('3')} جنوری ${urdu('1990')}`,
    `تاریخ پیدائش ${urdu('15')} دسمبر، ${urdu('90')}`,
    'dob مئی 3، 1990',
    'dob 12 فروری 2001',
    // escapes and marks
    `{"dob":"${uEscape('03.07.1990')}"}`,
    `dob 03${LRM}.07${RLM}.1990`,
    `dob ${fullwidth('1990-07-03')}`,
  ],
  'PII-MRZ': [
    'I<PAKPQ097812089999913530160<<',
    '7402175F3011238PAK<<<<<<<<<<<8',
    'SHAH<<MEHWISH<<<<<<<<<<<<<<<<<',
    'line I<PAKPQ0978',
    'P<PAKKHAN<<AHMED<<<<<<<<<<<<<<<<<<<<<<<<<<<<',
    // review fix 3: case-insensitive
    'i<pakpq097812089999913530160<<',
    '7402175f3011238pak<<<<<<<<<<<8',
    'shah<<mehwish<<<<<<<<<<<<<<<<<',
    'line i<pakpq0978',
    'p<pakkhan<<ahmed<<<<<<<<<<<<<<<<<<<<<<<<<<<<',
    // lone line-2 DOB + check (+ sex, + expiry) fragment
    'mrz2=7402175F',
    'mrz2 7402175m3011238',
    'frag 9001011F',
    `{"l2":"${uEscape('7402175F')}"}`,
  ],
  'PII-NAME': [
    'holder Bilal',
    'name=Ayesha Qureshi',
    'name: MALIK',
    'نام: عائشہ',
    'locality Farzi Nagar',
    'ref-Khan-x',
    // review fix 4: snake_case, camelCase, slugs that look like a ref
    'holder=ayesha_qureshi',
    'user_bilal_khan_ok',
    'AYESHA_QURESHI',
    'holder=AyeshaQureshi',
    'registerBilalKhan()',
    'tag FarziNagar',
    'ayesha_qureshi_registration_ok_for_ticket12',
    'Bilal-Khan-registration-confirmed-ticket-0012',
    // marks and escapes
    `name=Bi${ZWSP}lal`,
    `name=bilal${ZWSP}khan`,
    `{"name":"${uEscape('Zainab')}"}`,
    `{"nameUrdu":"${uEscape('عائشہ')}"}`,
  ],
  'PII-ADDRESS': [
    'Present Address: x',
    'House No. 12',
    'Street 4',
    'موجودہ پتہ',
    `{"a":"${uEscape('House No. 12')}"}`,
    `موجودہ${ZWSP} پتہ`,
    `${RLM}مستقل${ZWSP}پتہ`,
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

test('no false positive on look-alikes of the widened rules', () => {
  const clean = [
    // dates: build stamps after 2012, measures, IPs, versions, logcat
    'version 0.88.2 build 20261207',
    'durationMs=19900703',
    'elapsed: 20010101',
    'bytes=03071990',
    'took 19900703 ms',
    'sent 19900703 bytes',
    'count=19900703',
    'host 10.10.10.10 port 8081',
    'react-native 0.88.2 hermes 0.12.0',
    '12-07 17:46:00.123  2000  2010 I PakDraw: REG_OK',
    'scale=1.5 ratio 0.25',
    'perf.now 12345.12345678',
    'ts=1765123456 seq=20261207',
    // IDs: floats, unrelated JSON numbers, a 12-digit split
    '{"ms":"12345","n":"1234567","k":"12"}',
    '{"a":"99999","b":"1234567"}',
    '{"a":12345,"b":"x","c":"1234567"}',
    // MRZ: generics, HTML, a 7-digit number without sex, bad check digit
    'type Array<Promise<ReadonlyArrayOfThings>>',
    'Map<String,List<Integer>> ok',
    '<div><span>some text here</span></div>',
    'count 7402175',
    'frag 7402170F',
    // names: words that only contain a name, camelCase non-names
    'Khanate Shahbaz rebalanced',
    'isEnabled hasStableQuality',
    'MAJ_UNDERAGE DUP_HIT REG_OK',
  ].join('\n');
  const hits = scanText(clean, { nameRe }).map(
    h => `${h.rule}:${JSON.stringify(clean.substr(h.index, h.length))}`,
  );
  assert.deepEqual(hits, []);
});

test('positions map back to the original text through escapes and marks', () => {
  const pre = `x ${ZWSP}${LRM} \\u0041 `;
  const id = uEscape('99999-1234567-1');
  const text = `${pre}${id} tail`;
  const hits = scanText(text, {});
  assert.equal(hits.length, 1);
  assert.equal(hits[0].rule, 'PII-ID');
  assert.equal(hits[0].index, pre.length);
  assert.equal(hits[0].length, id.length);
  const marked = `id=99999${ZWSP}-1234567-1 ok`;
  const [h] = findIds(marked);
  assert.equal(
    marked.slice(h.index, h.index + h.length),
    `99999${ZWSP}-1234567-1`,
  );
  assert.equal(h.digits, '9999912345671');
  assert.equal(fold(`${fullwidth('99999')}${ZWSP}－1`), '99999-1');
});

test('MRZ check digit oracle (ICAO 9303 weights 7,3,1)', () => {
  assert.equal(mrzCheckDigit('740217'), 5);
  assert.equal(mrzCheckDigit('900101'), 1);
});

test('maskRefs blanks random refs but keeps slug-like tokens', () => {
  const ref = crypto
    .createHmac('sha256', Buffer.alloc(32, 1))
    .update('PDv1|99999-0000001-1')
    .digest('base64url');
  assert.equal(maskRefs(`r=${ref}`), `r=${' '.repeat(43)}`);
  const slug = 'ayesha_qureshi_registration_ok_for_ticket12';
  assert.equal(slug.length, 43);
  assert.ok(isSlug(slug));
  assert.equal(maskRefs(slug), slug);
  let slugLike = 0;
  for (let i = 0; i < 20000; i += 1) {
    slugLike += isSlug(crypto.randomBytes(32).toString('base64url')) ? 1 : 0;
  }
  assert.ok(slugLike < 20, `random refs read as slugs: ${slugLike}`);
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
  assert.deepEqual(rulesOf('ref=ab9999912345678cd'), ['PII-ID']);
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

test('gate: workspaces come from the root package.json', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json')));
  const ws = readWorkspaces(ROOT);
  assert.deepEqual(ws, pkg.workspaces);
  assert.ok(ws.includes('mobile'));
});

test('gate: a child killed by a signal (status null) fails the run', () => {
  assert.equal(exitCodeOf({ status: null, signal: 'SIGKILL' }), 1);
  assert.equal(exitCodeOf({ status: 0, signal: null }), 0);
  assert.equal(exitCodeOf({ status: 1, signal: null }), 1);
});

test('gate: minimum captured messages applies to mobile, default 1, configurable', () => {
  assert.equal(minMessagesFor('mobile', {}), 1);
  assert.equal(minMessagesFor('mobile', { PAKDRAW_PII_MIN_MESSAGES: '0' }), 0);
  assert.equal(minMessagesFor('mobile', { PAKDRAW_PII_MIN_MESSAGES: '3' }), 3);
  assert.equal(minMessagesFor('packages/domain', {}), 0);
  assert.throws(() =>
    minMessagesFor('mobile', { PAKDRAW_PII_MIN_MESSAGES: 'x' }),
  );
});

function makeJestProject(root, ws, files) {
  const proj = path.join(root, ws);
  fs.mkdirSync(proj, { recursive: true });
  fs.writeFileSync(
    path.join(proj, 'jest.config.js'),
    "module.exports = { testEnvironment: 'node', transform: {} };\n",
  );
  for (const [name, body] of Object.entries(files)) {
    fs.writeFileSync(path.join(proj, name), body);
  }
}

test('gate: stdout/stderr writes of code under test are captured, Jest output is not', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pd020-gate-'));
  const logDir = path.join(root, 'logs');
  const workDir = path.join(root, 'work');
  fs.mkdirSync(logDir);
  fs.mkdirSync(workDir);
  try {
    // One file: Jest runs in band, the riskiest case for stream patching.
    makeJestProject(root, 'mobile', {
      'leak.test.js': [
        "test('title with 99999-1111111-1 is not captured', () => {",
        "  process.stdout.write('out ' + ['99999', '2222222', '2'].join('-') + '\\n');",
        "  process.stderr.write(Buffer.from('err ' + ['03', '07', '1990'].join('.')));",
        "  console.log('plain line');",
        '});',
        '',
      ].join('\n'),
    });
    const quiet = { ...process.env, PAKDRAW_PII_MIN_MESSAGES: '' };
    const err = runWorkspace('mobile', { root, logDir, workDir, env: quiet });
    assert.equal(err, null);
    const log = fs.readFileSync(path.join(logDir, 'mobile.log'), 'utf8');
    assert.match(log, /# pakdraw-log-capture files=1 messages=1 stdio=2/);
    assert.ok(log.includes('2222222'), 'stdout write captured');
    assert.ok(!log.includes('1111111'), 'test titles must not be captured');
    assert.ok(!/Tests:|PASS /.test(log), 'Jest reporter output not captured');
    const scan = runCli(['--no-names', logDir]);
    assert.equal(scan.status, 1);
    assert.match(scan.stderr, /PII-ID/);
    assert.match(scan.stderr, /PII-DATE/);

    // Two files (workers) and a threshold that is not met.
    makeJestProject(root, 'mobile2', {
      'a.test.js': "test('a', () => { process.stdout.write('a\\n'); });\n",
      'b.test.js': "test('b', () => { expect(1).toBe(1); });\n",
    });
    assert.equal(
      runWorkspace('mobile2', { root, logDir, workDir, env: quiet }),
      null,
    );
    assert.match(
      fs.readFileSync(path.join(logDir, 'mobile2.log'), 'utf8'),
      /files=2 messages=0 stdio=1/,
    );
    makeJestProject(root, 'apps/mobile', {
      'q.test.js': "test('q', () => { expect(1).toBe(1); });\n",
    });
    assert.match(
      runWorkspace('apps/mobile', { root, logDir, workDir, env: quiet }),
      /captured 0 message\(s\), at least 1 required/,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
