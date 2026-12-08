'use strict';

/**
 * PD-010 acceptance tests for the synthetic fixture generator.
 * The check-digit oracle here is written independently of the generator and
 * pinned to the ICAO 9303 specimen values.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const {
  generate,
  serialize,
  DEFAULT_SEED,
} = require('../generate-synthetic-fixtures');
const { findIds, fold } = require('../lib/pii-patterns');

const DIR = path.resolve(__dirname, '../../fixtures/synthetic');
const load = name => JSON.parse(fs.readFileSync(path.join(DIR, name), 'utf8'));
const fronts = load('fronts.json').fixtures;
const backs = load('backs.json').fixtures;
const mrz = load('mrz.json').fixtures;
const names = load('names.json');
const index = load('index.json');

// Independent ICAO 9303 oracle.
function cd(s) {
  const w = [7, 3, 1];
  let sum = 0;
  [...s].forEach((c, i) => {
    let v;
    if (/[0-9]/.test(c)) {
      v = Number(c);
    } else if (/[A-Z]/.test(c)) {
      v = c.charCodeAt(0) - 'A'.charCodeAt(0) + 10;
    } else {
      v = 0;
    }
    sum += v * w[i % 3];
  });
  return String(sum % 10);
}
function checks([l1, l2]) {
  const s = (d, c) => (cd(d) === c ? 'valid' : 'invalid');
  return {
    documentNumber: s(l1.slice(5, 14), l1[14]),
    dateOfBirth: s(l2.slice(0, 6), l2[6]),
    dateOfExpiry: s(l2.slice(8, 14), l2[14]),
    composite: s(
      l1.slice(5, 30) + l2.slice(0, 7) + l2.slice(8, 15) + l2.slice(18, 29),
      l2[29],
    ),
  };
}

test('oracle matches the ICAO 9303 specimen check digits', () => {
  assert.equal(cd('L898902C3'), '6');
  assert.equal(cd('740812'), '2');
  assert.equal(cd('120415'), '9');
  // ICAO TD1 specimen (Utopia): composite check digit 6.
  assert.equal(
    checks(['I<UTOD231458907<<<<<<<<<<<<<<<', '7408122F1204159UTO<<<<<<<<<<<6'])
      .composite,
    'valid',
  );
});

test('AC1: same seed gives byte-identical output; committed files are up to date', () => {
  const a = generate(DEFAULT_SEED);
  const b = generate(DEFAULT_SEED);
  for (const name of Object.keys(a)) {
    assert.equal(serialize(a[name]), serialize(b[name]), name);
    assert.equal(
      fs.readFileSync(path.join(DIR, name), 'utf8'),
      serialize(a[name]),
      `${name} is stale: run node scripts/generate-synthetic-fixtures.js`,
    );
  }
  const other = generate(DEFAULT_SEED + 1);
  assert.notEqual(
    serialize(other['fronts.json']),
    serialize(a['fronts.json']),
    'a different seed must change the set',
  );
});

test('AC1: fronts are OCR blocks with boxes inside the card; values sit below labels', () => {
  const { card } = load('index.json');
  for (const f of fronts) {
    assert.ok(f.blocks.length > 10, f.id);
    for (const b of f.blocks) {
      assert.equal(typeof b.text, 'string');
      const [l, t, r, btm] = b.box;
      assert.ok(l < r && t < btm, `${f.id} box order`);
      assert.ok(
        l >= 0 && t >= 0 && r <= card.width && btm <= card.height,
        f.id,
      );
    }
    const byRole = role => f.blocks.find(b => b.role === role);
    for (const field of [
      'name',
      'gender',
      'countryOfStay',
      'identityNumber',
      'dateOfBirth',
      'dateOfIssue',
      'dateOfExpiry',
    ]) {
      const label = byRole(`label:${field}`);
      const value = byRole(`value:${field}`);
      if (!value) {
        continue; // missing-value variants
      }
      assert.ok(label, `${f.id} label ${field}`);
      assert.ok(
        value.box[1] > label.box[1],
        `${f.id} ${field} value below label`,
      );
      assert.ok(
        value.box[0] < label.box[2] && value.box[2] > label.box[0],
        `${f.id} ${field} value horizontally under its label`,
      );
    }
    // Paired columns: Gender|Country of Stay, Identity Number|Date of Birth, Issue|Expiry
    for (const [a, b] of [
      ['gender', 'countryOfStay'],
      ['identityNumber', 'dateOfBirth'],
      ['dateOfIssue', 'dateOfExpiry'],
    ]) {
      const la = byRole(`label:${a}`).box;
      const lb = byRole(`label:${b}`).box;
      assert.ok(
        Math.abs(la[1] - lb[1]) < 12 && la[2] < lb[0],
        `${f.id} ${a}|${b}`,
      );
    }
  }
});

test('AC1: NICOP backs carry a TD1 triplet (3 x 30) also present as OCR blocks', () => {
  const nicopBacks = backs.filter(b => b.family === 'nicop');
  assert.ok(nicopBacks.length >= 12);
  for (const b of nicopBacks) {
    assert.equal(b.mrz.length, 3, b.id);
    b.mrz.forEach(l => assert.match(l, /^[A-Z0-9<]{30}$/, b.id));
    assert.deepEqual(
      b.blocks.filter(x => x.role.startsWith('mrz:')).map(x => x.text),
      b.mrz,
    );
  }
  for (const b of backs.filter(x => x.family === 'cnic')) {
    assert.equal(b.mrz, undefined);
    assert.equal(b.expected.mrzPresent, false);
  }
});

test('AC2: front variants cover relations, ID formats, ghost number, Urdu name below Latin', () => {
  const tags = new Set(fronts.flatMap(f => f.variants));
  for (const t of [
    'relation-father',
    'relation-husband',
    'id-dashes',
    'id-no-dashes',
    'id-urdu-digits',
    'ghost-number',
    'urdu-name-below',
  ]) {
    assert.ok(tags.has(t), t);
  }
  for (const family of ['cnic', 'nicop']) {
    for (const rel of ['father', 'husband']) {
      assert.ok(
        fronts.some(
          f => f.family === family && f.variants.includes(`relation-${rel}`),
        ),
        `${family} ${rel}`,
      );
    }
  }
  for (const f of fronts) {
    const ghost = f.blocks.find(b => b.role === 'distractor:ghost');
    assert.match(ghost.text, /^\d{5}$/, f.id);
    assert.deepEqual(f.expected.neverAssigned, [ghost.text]);
    const latin = f.blocks.find(b => b.role === 'value:name');
    const urdu = f.blocks.find(b => b.role === 'value:nameUrdu');
    assert.ok(urdu.box[1] >= latin.box[3] - 6, `${f.id} Urdu name below`);
    assert.match(urdu.text, /[؀-ۿ]/);
  }
  const urduId = fronts.find(f => f.variants.includes('id-urdu-digits'));
  const text = urduId.blocks.find(b => b.role === 'value:identityNumber').text;
  assert.match(text, /^[۰-۹-]+$/);
  assert.equal(fold(text), urduId.truth.identityNumber);
  const relLabel = rel =>
    fronts
      .filter(
        f =>
          f.variants.includes('clean') &&
          f.variants.includes(`relation-${rel}`),
      )
      .every(f => f.expected.fields.relationType.value === rel);
  assert.ok(relLabel('father') && relLabel('husband'));
});

test('AC2: backs include the 12-digit serial and repeat the ID', () => {
  for (const b of backs) {
    const serial = b.blocks.find(x => x.role === 'distractor:serial');
    assert.match(serial.text, /^\d{12}$/, b.id);
    assert.ok(b.expected.neverReturned.includes(serial.text));
    const id = b.blocks.find(x => x.role === 'value:identityNumber');
    assert.equal(fold(id.text), b.truth.identityNumber);
  }
});

// Independent oracle of the PD-014 positional OCR fix: look-alike letters at
// numeric ICAO positions (line 1: 14; line 2: 0-6, 8-14, 29) read as digits.
function positionalFix([l1, l2, l3]) {
  const map = {
    O: '0',
    Q: '0',
    D: '0',
    I: '1',
    L: '1',
    Z: '2',
    S: '5',
    G: '6',
    B: '8',
  };
  const fix = (l, positions) =>
    [...l].map((c, k) => (positions.includes(k) && map[c]) || c).join('');
  const l2pos = [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14, 29];
  return [fix(l1, [14]), fix(l2, l2pos), l3];
}

test('AC3: valid MRZ fixtures pass every ICAO check (independent oracle)', () => {
  const valid = mrz.filter(
    m => m.expected.valid === true && !m.variants.includes('corrupted'),
  );
  assert.ok(valid.length >= 12);
  assert.equal(valid.length, index.counts.mrzValid);
  for (const m of valid) {
    assert.equal(m.lines.length, 3);
    m.lines.forEach(l => assert.equal(l.length, 30));
    assert.ok(m.lines[0].startsWith('I<PAK'), m.id);
    assert.deepEqual(
      Object.values(checks(m.lines)),
      Array(4).fill('valid'),
      m.id,
    );
    assert.deepEqual(m.expected.checks, checks(m.lines));
  }
});

test('MRZ OCR in the DOB: positional fix restores it (valid, corrected) or fails the check', () => {
  const fixed = mrz.filter(m => m.variants.includes('ocr-positional-fix'));
  const failing = mrz.filter(m => m.variants.includes('ocr-fix-fails-check'));
  assert.ok(fixed.length >= 1 && failing.length >= 1);
  assert.equal(fixed.length, index.counts.mrzOcrFixed);
  for (const m of fixed) {
    assert.notDeepEqual(
      checks(m.lines),
      m.expected.checks,
      `${m.id}: raw lines must fail`,
    );
    assert.deepEqual(checks(positionalFix(m.lines)), m.expected.checks, m.id);
    assert.equal(m.expected.valid, true, m.id);
    assert.deepEqual(m.expected.corrected, ['dateOfBirth'], m.id);
    assert.equal(m.expected.dateOfBirth, m.truth.dateOfBirth, m.id);
  }
  for (const m of failing) {
    const c = checks(positionalFix(m.lines));
    assert.deepEqual(m.expected.checks, c, m.id);
    assert.equal(c.dateOfBirth, 'invalid', m.id);
    assert.equal(m.expected.valid, false, m.id);
    assert.equal(m.expected.confirmable, false, m.id);
    assert.deepEqual(m.expected.corrected, ['dateOfBirth'], m.id);
    assert.notEqual(m.expected.dateOfBirth, m.truth.dateOfBirth, m.id);
  }
});

test('AC3: a second set corrupts exactly one check per field', () => {
  const fields = ['documentNumber', 'dateOfBirth', 'dateOfExpiry', 'composite'];
  for (const field of fields) {
    const set = mrz.filter(m => m.variants.includes(`bad-check-${field}`));
    assert.ok(set.length >= 1, field);
    for (const m of set) {
      const c = checks(m.lines);
      const failing = fields.filter(k => c[k] === 'invalid');
      assert.deepEqual(failing, [field], m.id);
      assert.equal(m.expected.valid, false);
      assert.deepEqual(m.expected.checks, c);
      assert.equal(m.expected.confirmable, false);
    }
  }
});

test('MRZ: document number differs from the identity number, which is in the line-1 optional field', () => {
  for (const m of mrz.filter(x => x.expected.status === 'ok')) {
    const docNumber = m.lines[0].slice(5, 14).replace(/<+$/, '');
    assert.equal(m.expected.documentNumber, docNumber);
    assert.notEqual(docNumber, m.expected.identityNumber);
    if (m.expected.identityNumberStatus === 'present') {
      assert.equal(
        m.lines[0].slice(15, 28),
        m.expected.identityNumber.replace(/-/g, ''),
      );
      if (!m.variants.includes('conflict-with-front')) {
        assert.equal(m.expected.identityNumber, m.truth.identityNumber, m.id);
      }
    }
  }
  assert.ok(mrz.some(m => m.expected.identityNumberStatus === 'absent'));
  const conflict = mrz.find(m => m.variants.includes('conflict-with-front'));
  assert.notEqual(
    conflict.expected.identityNumber,
    conflict.truth.identityNumber,
  );
  assert.ok(fronts.some(f => f.id === conflict.pairsWithFront));
});

test('MRZ: structural and unsupported variants are present', () => {
  const statuses = new Set(mrz.map(m => m.expected.status));
  for (const s of [
    'ok',
    'invalid_checks',
    'invalid_structure',
    'unsupported_variant',
  ]) {
    assert.ok(statuses.has(s), s);
  }
});

test('corrupted variants: O/0, I/1 confusions and a missing dash, with truth kept', () => {
  const tags = new Set(
    fronts
      .filter(f => f.variants.includes('corrupted'))
      .flatMap(f => f.variants),
  );
  for (const t of ['ocr-O-for-0', 'ocr-I-for-1', 'id-one-dash-missing']) {
    assert.ok(tags.has(t), t);
  }
  for (const f of fronts.filter(x => x.corruption)) {
    const block = f.blocks.find(b => b.role === `value:${f.corruption.field}`);
    assert.equal(block.text, f.corruption.printed);
    assert.match(f.truth.identityNumber, /^99999-\d{7}-\d$/);
  }
  assert.ok(mrz.some(m => m.variants.some(v => /^ocr-[OI]-for-[01]$/.test(v))));
});

test('AC4: everything is fictitious: flag, 99999- IDs, names from the in-repo list', () => {
  const given = new Set(
    [...names.givenNamesMale, ...names.givenNamesFemale].map(n => n.latin),
  );
  const surnames = new Set(names.surnames.map(n => n.latin));
  for (const file of [
    'fronts.json',
    'backs.json',
    'mrz.json',
    'names.json',
    'index.json',
  ]) {
    const raw = fs.readFileSync(path.join(DIR, file), 'utf8');
    const json = JSON.parse(raw);
    assert.equal(json.fictitious, true, file);
    for (const hit of findIds(raw)) {
      assert.ok(
        hit.digits.startsWith('99999'),
        `${file} non-fictitious ID shape`,
      );
    }
  }
  for (const f of [...fronts, ...backs, ...mrz]) {
    assert.equal(f.fictitious, true, f.id);
    if (f.truth) {
      assert.match(f.truth.identityNumber, /^99999-\d{7}-\d$/);
      const parts = f.truth.name.split(' ');
      assert.ok(surnames.has(parts.pop()), f.id);
      parts.forEach(p => assert.ok(given.has(p), `${f.id} ${p}`));
    }
  }
});

test('AC5: no image files are produced', () => {
  for (const name of fs.readdirSync(DIR)) {
    assert.match(name, /\.json$/, name);
  }
});
