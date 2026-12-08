#!/usr/bin/env node
/**
 * PD-010: deterministic generator of FICTITIOUS card fixtures (JSON only).
 *
 * Usage:
 *   node scripts/generate-synthetic-fixtures.js            # write fixtures/synthetic/
 *   node scripts/generate-synthetic-fixtures.js --check    # fail if committed files differ
 *   node scripts/generate-synthetic-fixtures.js --seed N --out DIR
 *
 * Output (schema in fixtures/README.md):
 *   names.json    invented name / locality list (also read by the PD-020 scanner)
 *   fronts.json   Smart CNIC / Smart NICOP fronts as OCR blocks with boxes
 *   backs.json    Smart CNIC / Smart NICOP backs (ID repeated, 12-digit serial, NICOP MRZ)
 *   mrz.json      TD1 MRZ triplets: valid, one-check-corrupted, OCR confusions,
 *                 structural errors, unsupported variant, absent ID
 *   index.json    seed, generator version, counts
 *
 * Every value is invented. IDs start with 99999- (D-7). No image is produced.
 * Same seed -> byte-identical output.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '..');
const DEFAULT_OUT = path.join(REPO_ROOT, 'fixtures', 'synthetic');
const DEFAULT_SEED = 20261207;
const GENERATOR_VERSION = 2;
const SCHEMA_VERSION = 1;
// Reference date used to resolve 2-digit MRZ years (PD-015 AC3).
const REFERENCE_DATE = '2026-12-07';

// ---------------------------------------------------------------------------
// Seeded PRNG (mulberry32): small, deterministic, no dependency.

/* eslint-disable no-bitwise */
function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1));
  const pick = arr => arr[int(0, arr.length - 1)];
  const digits = n => {
    let s = '';
    for (let i = 0; i < n; i += 1) {
      s += String(int(0, 9));
    }
    return s;
  };
  const shuffle = arr => {
    const out = arr.slice();
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = int(0, i);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  return { next, int, pick, digits, shuffle };
}
/* eslint-enable no-bitwise */

// ---------------------------------------------------------------------------
// Invented names. Real given names and family names are used as building
// blocks so OCR behaves realistically; every combination, ID and date is
// random and fictitious. Localities are made-up ("Farzi" = fictitious,
// "Naqli" = fake, "Misali" = sample).

const NAMES = {
  fictitious: true,
  note: 'Building blocks for fictitious holders. Combinations are random. Localities are invented.',
  givenNamesMale: [
    ['Ahmed', 'احمد'],
    ['Bilal', 'بلال'],
    ['Usman', 'عثمان'],
    ['Hamza', 'حمزہ'],
    ['Imran', 'عمران'],
    ['Kamran', 'کامران'],
    ['Faraz', 'فراز'],
    ['Zubair', 'زبیر'],
    ['Tariq', 'طارق'],
    ['Shahid', 'شاہد'],
    ['Naveed', 'نوید'],
    ['Adnan', 'عدنان'],
    ['Waqas', 'وقاص'],
    ['Junaid', 'جنید'],
    ['Sohail', 'سہیل'],
    ['Danish', 'دانش'],
  ].map(([latin, urdu]) => ({ latin, urdu })),
  givenNamesFemale: [
    ['Ayesha', 'عائشہ'],
    ['Fatima', 'فاطمہ'],
    ['Sana', 'ثنا'],
    ['Hina', 'حنا'],
    ['Mehwish', 'مہوش'],
    ['Rabia', 'رابعہ'],
    ['Saima', 'صائمہ'],
    ['Nadia', 'نادیہ'],
    ['Zainab', 'زینب'],
    ['Iqra', 'اقرا'],
    ['Kiran', 'کرن'],
    ['Sadia', 'سعدیہ'],
  ].map(([latin, urdu]) => ({ latin, urdu })),
  surnames: [
    ['Khan', 'خان'],
    ['Malik', 'ملک'],
    ['Qureshi', 'قریشی'],
    ['Siddiqui', 'صدیقی'],
    ['Chaudhry', 'چوہدری'],
    ['Abbasi', 'عباسی'],
    ['Raza', 'رضا'],
    ['Shah', 'شاہ'],
    ['Mirza', 'مرزا'],
    ['Baig', 'بیگ'],
    ['Javed', 'جاوید'],
    ['Akhtar', 'اختر'],
  ].map(([latin, urdu]) => ({ latin, urdu })),
  localities: [
    ['Farzi Nagar', 'فرضی نگر'],
    ['Naqli Pura', 'نقلی پورہ'],
    ['Misali Town', 'مثالی ٹاؤن'],
    ['Khayalabad', 'خیال آباد'],
    ['Sitara Nagar', 'ستارہ نگر'],
    ['Farzi Shehar', 'فرضی شہر'],
  ].map(([latin, urdu]) => ({ latin, urdu })),
};

const COUNTRIES_OF_STAY = [
  'United Kingdom',
  'Saudi Arabia',
  'United Arab Emirates',
  'Canada',
  'Norway',
  'Qatar',
];

// ---------------------------------------------------------------------------
// Digits, dates, IDs

const toUrduDigits = s =>
  s.replace(/[0-9]/g, c => String.fromCharCode(0x06f0 + Number(c)));
const toArabicDigits = s =>
  s.replace(/[0-9]/g, c => String.fromCharCode(0x0660 + Number(c)));
const pad2 = n => String(n).padStart(2, '0');

/** @returns {string} 'YYYY-MM-DD' */
const iso = (y, m, d) => `${y}-${pad2(m)}-${pad2(d)}`;
/** 'YYYY-MM-DD' -> 'DD.MM.YYYY' as printed on the card */
const printed = isoDate => {
  const [y, m, d] = isoDate.split('-');
  return `${d}.${m}.${y}`;
};
/** 'YYYY-MM-DD' -> 'YYMMDD' (MRZ) */
const yymmdd = isoDate => isoDate.slice(2).replace(/-/g, '');

function newIdFactory(r) {
  const used = new Set();
  return gender => {
    for (;;) {
      const mid = r.digits(7);
      // Last digit parity follows the gender convention (odd M, even F).
      const last =
        gender === 'M' ? r.pick([1, 3, 5, 7, 9]) : r.pick([0, 2, 4, 6, 8]);
      const id = `99999-${mid}-${last}`;
      if (!used.has(id)) {
        used.add(id);
        return id;
      }
    }
  };
}

// ---------------------------------------------------------------------------
// ICAO 9303 check digits and TD1 MRZ

function mrzValue(c) {
  if (c >= '0' && c <= '9') {
    return c.charCodeAt(0) - 48;
  }
  if (c >= 'A' && c <= 'Z') {
    return c.charCodeAt(0) - 55;
  }
  if (c === '<') {
    return 0;
  }
  throw new Error('not an MRZ character');
}

/** ICAO 9303 check digit, weights 7-3-1. */
function checkDigit(s) {
  let sum = 0;
  for (let i = 0; i < s.length; i += 1) {
    sum += mrzValue(s[i]) * [7, 3, 1][i % 3];
  }
  return String(sum % 10);
}

const fill = (s, n) => (s + '<'.repeat(n)).slice(0, n);

function mrzName(surname, given) {
  const clean = s =>
    s
      .toUpperCase()
      .replace(/[^A-Z ]/g, '')
      .trim()
      .replace(/ +/g, '<');
  return fill(`${clean(surname)}<<${clean(given)}`, 30);
}

/**
 * Builds a TD1 MRZ (3 x 30). `opt1` is the 15-char line-1 optional field.
 */
function buildTd1({ docNumber, opt1, dob, sex, expiry, opt2, surname, given }) {
  const doc = fill(docNumber, 9);
  const docCheck = checkDigit(doc);
  const o1 = fill(opt1, 15);
  const line1 = `I<PAK${doc}${docCheck}${o1}`;
  const dobCheck = checkDigit(dob);
  const expCheck = checkDigit(expiry);
  const o2 = fill(opt2 || '', 11);
  const composite = checkDigit(
    line1.slice(5, 30) + dob + dobCheck + expiry + expCheck + o2,
  );
  const line2 = `${dob}${dobCheck}${sex}${expiry}${expCheck}PAK${o2}${composite}`;
  const line3 = mrzName(surname, given);
  return [line1, line2, line3];
}

/** Evaluates the four TD1 checks of three lines (used to derive expectations). */
function evaluateTd1Checks(lines) {
  const [l1, l2] = lines;
  const ok = (data, c) =>
    /[0-9]/.test(c) && checkDigit(data) === c ? 'valid' : 'invalid';
  return {
    documentNumber: ok(l1.slice(5, 14), l1[14]),
    dateOfBirth: ok(l2.slice(0, 6), l2[6]),
    dateOfExpiry: ok(l2.slice(8, 14), l2[14]),
    composite: ok(
      l1.slice(5, 30) + l2.slice(0, 7) + l2.slice(8, 15) + l2.slice(18, 29),
      l2[29],
    ),
  };
}

/** DOB century rule of PD-015 AC3: latest date not after the reference. */
function resolveDob(yymmddStr, referenceIso) {
  const yy = Number(yymmddStr.slice(0, 2));
  const mmdd = `${yymmddStr.slice(2, 4)}-${yymmddStr.slice(4, 6)}`;
  const c20 = `20${pad2(yy)}-${mmdd}`;
  return c20 <= referenceIso ? c20 : `19${pad2(yy)}-${mmdd}`;
}

const replaceAt = (s, i, c) => s.slice(0, i) + c + s.slice(i + 1);

/** True when YYMMDD is a real calendar date (any century; leap years by YY). */
function isValidYymmdd(v) {
  if (!/^\d{6}$/.test(v)) {
    return false;
  }
  const yy = Number(v.slice(0, 2));
  const mm = Number(v.slice(2, 4));
  const dd = Number(v.slice(4, 6));
  if (mm < 1 || mm > 12 || dd < 1) {
    return false;
  }
  const leap = yy % 4 === 0; // 2000 is leap, 1900 is excluded by the DOB rule range
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return dd <= days[mm - 1];
}
const otherDigit = c => String((Number(c) + 5) % 10);

// ---------------------------------------------------------------------------
// People

function makePerson(r, nextId, family, opts = {}) {
  const gender = opts.gender || r.pick(['M', 'F']);
  const given = r.pick(
    gender === 'M' ? NAMES.givenNamesMale : NAMES.givenNamesFemale,
  );
  const second =
    r.next() < 0.4
      ? r.pick(gender === 'M' ? NAMES.givenNamesMale : NAMES.givenNamesFemale)
      : null;
  const surname = r.pick(NAMES.surnames);
  const relationType =
    opts.relationType ||
    (gender === 'F' && r.next() < 0.5 ? 'husband' : 'father');
  const relGiven = r.pick(NAMES.givenNamesMale);
  const relSurname =
    relationType === 'father' ? surname : r.pick(NAMES.surnames);
  const givenLatin =
    second && second.latin !== given.latin
      ? `${given.latin} ${second.latin}`
      : given.latin;
  const givenUrdu =
    second && second.latin !== given.latin
      ? `${given.urdu} ${second.urdu}`
      : given.urdu;
  const dob =
    opts.dateOfBirth || iso(r.int(1952, 2008), r.int(1, 12), r.int(1, 28));
  const issueYear = r.int(2014, 2025);
  const issue = iso(issueYear, r.int(1, 12), r.int(1, 28));
  const expiry = `${issueYear + 10}${issue.slice(4)}`;
  return {
    family,
    identityNumber: nextId(gender),
    name: `${givenLatin} ${surname.latin}`,
    nameUrdu: `${givenUrdu} ${surname.urdu}`,
    givenNames: givenLatin,
    surname: surname.latin,
    relationType,
    relationName: `${relGiven.latin} ${relSurname.latin}`,
    relationNameUrdu: `${relGiven.urdu} ${relSurname.urdu}`,
    gender,
    countryOfStay: family === 'cnic' ? 'Pakistan' : r.pick(COUNTRIES_OF_STAY),
    dateOfBirth: dob,
    dateOfIssue: issue,
    dateOfExpiry: expiry,
    documentNumber:
      family === 'nicop'
        ? `${String.fromCharCode(65 + r.int(0, 25))}${String.fromCharCode(
            65 + r.int(0, 25),
          )}${r.digits(7)}`
        : null,
    locality: r.pick(NAMES.localities),
  };
}

// ---------------------------------------------------------------------------
// Front layout (card-layouts.md). Card space: 1000 x 631 px (ID-1 ratio),
// origin top-left. Boxes are [left, top, right, bottom] integers.

const CARD = { width: 1000, height: 631 };
const COL_LEFT = 270;
const COL_RIGHT = 450;

function boxFor(text, x, y, h, charW, r, dx, dy) {
  const j = () => r.int(-3, 3);
  const w = Math.max(charW * 2, Math.round(text.length * charW));
  const left = x + dx + j();
  const top = y + dy + j();
  return [left, top, left + w + j(), top + h + j()];
}

const LABEL = {
  name: 'Name',
  father: 'Father Name',
  husband: 'Husband Name',
  gender: 'Gender',
  countryOfStay: 'Country of Stay',
  identityNumber: 'Identity Number',
  dateOfBirth: 'Date of Birth',
  dateOfIssue: 'Date of Issue',
  dateOfExpiry: 'Date of Expiry',
};

/**
 * @param {object} p person
 * @param {object} v variant options
 */
function frontBlocks(r, p, v) {
  const dx = r.int(-12, 12);
  const dy = r.int(-10, 10);
  const blocks = [];
  const add = (text, x, y, role, kind) => {
    const label = kind === 'label';
    const urdu = /[؀-ۿ]/.test(text) && !/^[۰-۹٠-٩-]+$/.test(text);
    blocks.push({
      text,
      box: boxFor(
        text,
        x,
        y,
        label ? 18 : urdu ? 32 : 26,
        label ? 9 : urdu ? 15 : 13,
        r,
        dx,
        dy,
      ),
      role,
    });
  };
  const idText = formatId(p.identityNumber, v.idFormat || 'dashes');
  const dateText = d =>
    v.dateDigits === 'urdu' ? toUrduDigits(printed(d)) : printed(d);

  add('PAKISTAN', 60, 22, 'header', 'value');
  add('National Identity Card', 60, 52, 'header', 'label');
  add('اسلامی جمہوریہ پاکستان', 620, 18, 'header', 'value');
  add('قومی شناختی کارڈ', 680, 56, 'header', 'value');

  add(v.nameLabel || LABEL.name, COL_LEFT, 104, 'label:name', 'label');
  add(p.name, COL_LEFT, 126, 'value:name', 'value');
  add(p.nameUrdu, COL_LEFT, 158, 'value:nameUrdu', 'value');

  const relLabels = v.relationLabels || [LABEL[p.relationType]];
  relLabels.forEach((lab, i) =>
    add(lab, COL_LEFT + i * 160, 204, 'label:relation', 'label'),
  );
  add(p.relationName, COL_LEFT, 226, 'value:relationName', 'value');
  add(p.relationNameUrdu, COL_LEFT, 258, 'value:relationNameUrdu', 'value');

  add(LABEL.gender, COL_LEFT, 304, 'label:gender', 'label');
  add(LABEL.countryOfStay, COL_RIGHT, 304, 'label:countryOfStay', 'label');
  add(p.gender, COL_LEFT, 326, 'value:gender', 'value');
  add(p.countryOfStay, COL_RIGHT, 326, 'value:countryOfStay', 'value');

  add(LABEL.identityNumber, COL_LEFT, 372, 'label:identityNumber', 'label');
  add(LABEL.dateOfBirth, COL_RIGHT, 372, 'label:dateOfBirth', 'label');
  if (!v.dropIdValue) {
    add(
      v.idTextOverride || idText,
      COL_LEFT,
      394,
      'value:identityNumber',
      'value',
    );
  }
  if (!v.dropDobValue) {
    add(dateText(p.dateOfBirth), COL_RIGHT, 394, 'value:dateOfBirth', 'value');
  }

  add(LABEL.dateOfIssue, COL_LEFT, 440, 'label:dateOfIssue', 'label');
  add(LABEL.dateOfExpiry, COL_RIGHT, 440, 'label:dateOfExpiry', 'label');
  add(dateText(p.dateOfIssue), COL_LEFT, 462, 'value:dateOfIssue', 'value');
  add(dateText(p.dateOfExpiry), COL_RIGHT, 462, 'value:dateOfExpiry', 'value');

  // Distractors: 5-digit ghost number bottom-left, signature label.
  add(v.ghost, 48, 586, 'distractor:ghost', 'value');
  add("Holder's Signature", 700, 560, 'distractor:signature', 'label');
  if (v.extraId) {
    add(
      formatId(v.extraId, 'dashes'),
      700,
      520,
      'distractor:secondId',
      'value',
    );
  }
  return blocks;
}

function formatId(canonical, format) {
  switch (format) {
    case 'dashes':
      return canonical;
    case 'no-dashes':
      return canonical.replace(/-/g, '');
    case 'spaces':
      return canonical.replace(/-/g, ' ');
    case 'en-dash':
      return canonical.replace(/-/g, '–');
    case 'urdu-digits':
      return toUrduDigits(canonical);
    case 'arabic-digits':
      return toArabicDigits(canonical);
    default:
      throw new Error(`unknown id format ${format}`);
  }
}

function fieldExpect(value, status = 'proposed') {
  return { value: status === 'missing' ? null : value, status };
}

function frontExpected(p, v) {
  const missingDob = Boolean(v.dropDobValue);
  const missingId = Boolean(v.dropIdValue);
  const relationType = v.expectedRelationType || p.relationType;
  const relUncertain = relationType === 'unknown';
  let idCandidates;
  if (missingId) {
    idCandidates = { result: 'none', candidates: [] };
  } else if (v.extraId) {
    idCandidates = {
      result: 'ambiguous',
      candidates: [p.identityNumber, v.extraId].sort(),
    };
  } else {
    idCandidates = { result: 'one', candidates: [p.identityNumber] };
  }
  return {
    family: p.family,
    overall:
      missingDob || missingId || v.extraId
        ? 'blocked_essential_uncertain'
        : 'ok',
    idCandidates,
    fields: {
      identityNumber: v.extraId
        ? { value: null, status: 'uncertain' }
        : fieldExpect(p.identityNumber, missingId ? 'missing' : 'proposed'),
      name: fieldExpect(p.name),
      nameUrdu: fieldExpect(p.nameUrdu),
      relationType: {
        value: relationType,
        status: relUncertain ? 'uncertain' : 'proposed',
      },
      relationName: fieldExpect(
        p.relationName,
        relUncertain ? 'uncertain' : 'proposed',
      ),
      gender: fieldExpect(p.gender),
      countryOfStay: fieldExpect(p.countryOfStay),
      dateOfBirth: fieldExpect(
        p.dateOfBirth,
        missingDob ? 'missing' : 'proposed',
      ),
      dateOfIssue: fieldExpect(p.dateOfIssue),
      dateOfExpiry: fieldExpect(p.dateOfExpiry),
    },
    neverAssigned: [v.ghost],
  };
}

function personTruth(p) {
  const { locality, ...truth } = p;
  return truth;
}

function makeFront(r, id, p, v) {
  const blocks = frontBlocks(r, p, v);
  return {
    id,
    fictitious: true,
    kind: 'front',
    family: p.family,
    variants: v.tags,
    image: CARD,
    blocks: v.shuffle ? r.shuffle(blocks) : blocks,
    truth: personTruth(p),
    expected: frontExpected(p, v),
    ...(v.corruption ? { corruption: v.corruption } : {}),
  };
}

// ---------------------------------------------------------------------------
// OCR confusions (corrupted variants)

function confuseDigits(s, r, map) {
  const positions = [];
  for (let i = 0; i < s.length; i += 1) {
    if (map[s[i]]) {
      positions.push(i);
    }
  }
  if (positions.length === 0) {
    return null;
  }
  const i = positions[r.int(0, positions.length - 1)];
  return replaceAt(s, i, map[s[i]]);
}

// ---------------------------------------------------------------------------
// Backs

function backBlocks(r, p, v) {
  const dx = r.int(-10, 10);
  const dy = r.int(-8, 8);
  const blocks = [];
  const add = (text, x, y, h, cw, role) =>
    blocks.push({ text, box: boxFor(text, x, y, h, cw, r, dx, dy), role });

  add(
    formatId(p.identityNumber, v.idFormat || 'dashes'),
    720,
    24,
    26,
    13,
    'value:identityNumber',
  );
  add(v.serial, 640, 300, 22, 12, 'distractor:serial');
  if (v.serialAdjacentDigit != null) {
    add(
      String(v.serialAdjacentDigit),
      800,
      300,
      22,
      12,
      'distractor:serialNeighbour',
    );
  }
  if (p.family === 'cnic') {
    add('موجودہ پتہ', 520, 70, 30, 15, 'label:presentAddressUrdu');
    add(
      `مکان نمبر ${toUrduDigits(String(r.int(1, 400)))} گلی ${toUrduDigits(
        String(r.int(1, 40)),
      )} ${p.locality.urdu}`,
      120,
      104,
      32,
      15,
      'address:urdu',
    );
    add('مستقل پتہ', 520, 150, 30, 15, 'label:permanentAddressUrdu');
    add(
      `مکان نمبر ${toUrduDigits(String(r.int(1, 400)))} ${p.locality.urdu}`,
      120,
      184,
      32,
      15,
      'address:urdu',
    );
    add(
      'یہ کارڈ اگر کہیں ملے تو قریبی لیٹر بکس میں ڈال دیں',
      60,
      520,
      30,
      14,
      'notice:lostCardUrdu',
    );
  } else {
    add('Present Address', 40, 70, 18, 9, 'label:presentAddress');
    add(
      `House No. ${r.int(1, 400)}, Street ${r.int(1, 40)}, ${p.locality.latin}`,
      40,
      92,
      24,
      12,
      'address:latin',
    );
    add('Permanent Address', 40, 140, 18, 9, 'label:permanentAddress');
    add(
      `House No. ${r.int(1, 400)}, ${p.locality.latin}`,
      40,
      162,
      24,
      12,
      'address:latin',
    );
    v.mrz.forEach((line, i) =>
      add(line, 30, 470 + i * 46, 36, 31, `mrz:line${i + 1}`),
    );
  }
  return blocks;
}

// ---------------------------------------------------------------------------
// MRZ fixtures

function mrzForPerson(p, overrides = {}) {
  const [surname, given] = [p.surname, p.givenNames];
  return buildTd1({
    docNumber: p.documentNumber,
    opt1: `${p.identityNumber.replace(/-/g, '')}`,
    dob: yymmdd(p.dateOfBirth),
    sex: p.gender,
    expiry: yymmdd(p.dateOfExpiry),
    opt2: '',
    surname,
    given,
    ...overrides,
  });
}

// PD-014 positional OCR fix (Td1MrzParser): a letter at a position ICAO 9303
// fixes as numeric (DOB, expiry, check digits) is read as its look-alike digit
// before the checks. The document number and optional data are never altered.
const MRZ_TO_DIGIT = {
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
const MRZ_NUMERIC = [
  [0, [14], 'documentNumber'],
  [1, [0, 1, 2, 3, 4, 5, 6], 'dateOfBirth'],
  [1, [8, 9, 10, 11, 12, 13, 14], 'dateOfExpiry'],
  [1, [29], 'composite'],
];

/** Lines after the positional fix, and the fields the fix touched. */
function mrzPositionalFix(lines) {
  const out = lines.map(l => l.split(''));
  const corrected = [];
  for (const [line, positions, field] of MRZ_NUMERIC) {
    for (const k of positions) {
      const d = MRZ_TO_DIGIT[out[line][k]];
      if (d !== undefined) {
        out[line][k] = d;
        if (!corrected.includes(field)) {
          corrected.push(field);
        }
      }
    }
  }
  return { lines: out.map(a => a.join('')), corrected };
}

function mrzExpected(rawLines, p, extra = {}) {
  const { lines, corrected } = mrzPositionalFix(rawLines);
  const checks = evaluateTd1Checks(lines);
  const valid = Object.values(checks).every(c => c === 'valid');
  const [l1, l2, l3] = lines;
  const optRaw = l1.slice(15, 30).replace(/<+$/, '');
  const idInOpt = /^\d{13}$/.test(optRaw)
    ? `${optRaw.slice(0, 5)}-${optRaw.slice(5, 12)}-${optRaw.slice(12)}`
    : null;
  const [sur, giv] = l3.split('<<');
  return {
    status: valid ? 'ok' : 'invalid_checks',
    valid,
    checks,
    documentCode: 'I',
    issuingState: 'PAK',
    documentNumber: l1.slice(5, 14).replace(/<+$/, ''),
    optionalData1: l1.slice(15, 30),
    identityNumber: idInOpt,
    identityNumberStatus: idInOpt
      ? 'present'
      : optRaw === ''
      ? 'absent'
      : 'unreadable',
    dateOfBirthRaw: l2.slice(0, 6),
    dateOfBirth: /^\d{6}$/.test(l2.slice(0, 6))
      ? resolveDob(l2.slice(0, 6), REFERENCE_DATE)
      : null,
    sex: l2[7],
    dateOfExpiryRaw: l2.slice(8, 14),
    dateOfExpiry: /^\d{6}$/.test(l2.slice(8, 14))
      ? `20${l2.slice(8, 10)}-${l2.slice(10, 12)}-${l2.slice(12, 14)}`
      : null,
    nationality: l2.slice(15, 18),
    optionalData2: l2.slice(18, 29),
    surname: sur.replace(/</g, ' ').trim(),
    givenNames: (giv || '').replace(/<+$/, '').split('<').filter(Boolean),
    // PD-015 AC4: nothing from an MRZ with a failed check is "confirmed".
    confirmable: valid,
    // Fields changed by the positional fix (the parser reports them as corrected).
    ...(corrected.length ? { corrected } : {}),
    ...(p ? { identityNumberMatchesTruth: idInOpt === p.identityNumber } : {}),
    ...extra,
  };
}

function mrzFixture(id, lines, p, tags, extra = {}) {
  return {
    id,
    fictitious: true,
    kind: 'mrz',
    family: 'nicop',
    variants: tags,
    referenceDate: REFERENCE_DATE,
    lines,
    ...(p ? { truth: personTruth(p) } : {}),
    expected: mrzExpected(lines, p, extra.expected),
    ...(extra.corruption ? { corruption: extra.corruption } : {}),
  };
}

function structural(id, lines, tags, status, reason) {
  return {
    id,
    fictitious: true,
    kind: 'mrz',
    family: 'nicop',
    variants: tags,
    referenceDate: REFERENCE_DATE,
    lines,
    expected: { status, valid: false, reason },
  };
}

// Recompute the composite so that exactly one check fails (PD-014 AC2).
function recomputeComposite(lines) {
  const [l1, l2, l3] = lines;
  const c = checkDigit(
    l1.slice(5, 30) + l2.slice(0, 7) + l2.slice(8, 15) + l2.slice(18, 29),
  );
  return [l1, replaceAt(l2, 29, c), l3];
}

function corruptCheck(lines, field) {
  const [l1, l2, l3] = lines;
  switch (field) {
    case 'documentNumber':
      return recomputeComposite([
        replaceAt(l1, 14, otherDigit(l1[14])),
        l2,
        l3,
      ]);
    case 'dateOfBirth':
      return recomputeComposite([l1, replaceAt(l2, 6, otherDigit(l2[6])), l3]);
    case 'dateOfExpiry':
      return recomputeComposite([
        l1,
        replaceAt(l2, 14, otherDigit(l2[14])),
        l3,
      ]);
    case 'composite':
      return [l1, replaceAt(l2, 29, otherDigit(l2[29])), l3];
    default:
      throw new Error(field);
  }
}

// ---------------------------------------------------------------------------
// Main generation

function generate(seed = DEFAULT_SEED) {
  const r = rng(seed);
  const nextId = newIdFactory(r);
  const ghost = () => r.digits(5);
  const serial = () => String(r.int(1, 9)) + r.digits(11);

  const fronts = [];
  const backs = [];
  const mrz = [];
  let n = 0;
  const fid = (family, tag) =>
    `front-${family}-${String((n += 1)).padStart(3, '0')}-${tag}`;

  // --- Clean fronts: each ID format x each relation, both families.
  const ID_FORMATS = [
    'dashes',
    'no-dashes',
    'urdu-digits',
    'arabic-digits',
    'en-dash',
    'spaces',
  ];
  const nicopPeople = [];
  for (const family of ['cnic', 'nicop']) {
    for (const idFormat of ID_FORMATS) {
      for (const rel of ['father', 'husband']) {
        const p = makePerson(r, nextId, family, {
          relationType: rel,
          gender: rel === 'husband' ? 'F' : undefined,
        });
        const tags = [
          'clean',
          `relation-${rel}`,
          `id-${idFormat}`,
          'urdu-name-below',
          'ghost-number',
        ];
        fronts.push(
          makeFront(r, fid(family, `${rel}-${idFormat}`), p, {
            tags,
            idFormat,
            ghost: ghost(),
          }),
        );
        if (family === 'nicop') {
          nicopPeople.push(p);
        } else {
          backs.push(
            makeCnicBack(r, p, serial(), fronts[fronts.length - 1].id),
          );
        }
      }
    }
  }

  // --- Clean edge fronts
  const edge = (family, tag, personOpts, v) => {
    const p = makePerson(r, nextId, family, personOpts);
    fronts.push(
      makeFront(r, fid(family, tag), p, {
        ghost: ghost(),
        ...v,
        tags: ['clean', ...v.tags],
      }),
    );
    return p;
  };
  edge(
    'cnic',
    'dob-leap-day',
    { dateOfBirth: '2000-02-29' },
    { tags: ['dob-leap-day'] },
  );
  edge(
    'nicop',
    'dates-urdu-digits',
    {},
    { tags: ['dates-urdu-digits'], dateDigits: 'urdu' },
  );
  edge(
    'cnic',
    'shuffled',
    {},
    { tags: ['shuffled-block-order'], shuffle: true },
  );
  edge(
    'nicop',
    'shuffled',
    { relationType: 'husband', gender: 'F' },
    { tags: ['shuffled-block-order'], shuffle: true },
  );
  edge(
    'cnic',
    'label-lowercase',
    { relationType: 'husband', gender: 'F' },
    {
      tags: ['label-case', 'relation-husband'],
      relationLabels: ['HUSBAND NAME'],
    },
  );
  edge(
    'cnic',
    'label-one-edit-husband',
    { relationType: 'husband', gender: 'F' },
    {
      tags: ['label-one-edit', 'relation-husband'],
      relationLabels: ['Husbnd Name'],
    },
  );
  edge(
    'nicop',
    'label-one-edit-father',
    { relationType: 'father' },
    {
      tags: ['label-one-edit', 'relation-father'],
      relationLabels: ['Fathr Name'],
    },
  );

  // --- Fronts that must block or stay uncertain (clean OCR, missing info)
  edge(
    'cnic',
    'missing-dob',
    {},
    { tags: ['missing-dob-value'], dropDobValue: true },
  );
  edge(
    'nicop',
    'missing-id',
    {},
    { tags: ['missing-id-value'], dropIdValue: true },
  );
  edge(
    'cnic',
    'two-ids',
    {},
    { tags: ['two-different-ids'], extraId: nextId('M') },
  );
  edge(
    'cnic',
    'no-relation-label',
    {},
    {
      tags: ['relation-label-absent'],
      relationLabels: [],
      expectedRelationType: 'unknown',
    },
  );
  edge(
    'nicop',
    'both-relation-labels',
    {},
    {
      tags: ['relation-label-both'],
      relationLabels: [LABEL.father, LABEL.husband],
      expectedRelationType: 'unknown',
    },
  );

  // --- Corrupted fronts (OCR confusions). Truth is the real value; the
  // required behaviour is per story (PD-011 rejects letters; fusion PD-051
  // may recover). See fixtures/README.md.
  const corrupted = [];
  const LETTER_FOR_DIGIT = [
    ['ocr-O-for-0', { 0: 'O' }],
    ['ocr-I-for-1', { 1: 'I' }],
    ['ocr-l-for-1', { 1: 'l' }],
    ['ocr-S-for-5', { 5: 'S' }],
    ['ocr-B-for-8', { 8: 'B' }],
  ];
  for (const family of ['cnic', 'nicop']) {
    for (const [tag, map] of LETTER_FOR_DIGIT) {
      let p;
      let text;
      do {
        p = makePerson(r, nextId, family);
        text = confuseDigits(p.identityNumber, r, map);
      } while (!text);
      const id = fid(family, `corrupt-id-${tag}`);
      corrupted.push(
        makeFront(r, id, p, {
          tags: ['corrupted', tag],
          ghost: ghost(),
          idTextOverride: text,
          corruption: { field: 'identityNumber', type: tag, printed: text },
        }),
      );
    }
    // Date O/0 confusion in the DOB.
    const p = makePerson(r, nextId, family, {
      dateOfBirth: iso(r.int(1960, 2005), 10, r.int(10, 28)),
    });
    const id = fid(family, 'corrupt-dob-ocr-O-for-0');
    const f = makeFront(r, id, p, {
      tags: ['corrupted', 'ocr-O-for-0'],
      ghost: ghost(),
    });
    const dobBlock = f.blocks.find(b => b.role === 'value:dateOfBirth');
    dobBlock.text = dobBlock.text.replace('.10.', '.1O.');
    f.corruption = {
      field: 'dateOfBirth',
      type: 'ocr-O-for-0',
      printed: dobBlock.text,
    };
    corrupted.push(f);
    // ID missing one dash (typing / OCR slip).
    const p2 = makePerson(r, nextId, family);
    const t2 = `${p2.identityNumber.slice(0, 5)}${p2.identityNumber.slice(6)}`;
    corrupted.push(
      makeFront(r, fid(family, 'corrupt-id-one-dash-missing'), p2, {
        tags: ['corrupted', 'id-one-dash-missing'],
        ghost: ghost(),
        idTextOverride: t2,
        corruption: {
          field: 'identityNumber',
          type: 'id-one-dash-missing',
          printed: t2,
        },
      }),
    );
  }
  fronts.push(...corrupted);

  // --- NICOP backs + valid MRZ (one per clean NICOP front)
  const frontIdOf = p =>
    fronts.find(f => f.truth.identityNumber === p.identityNumber).id;
  let m = 0;
  const mid = tag => `mrz-${String((m += 1)).padStart(3, '0')}-${tag}`;
  const validMrz = [];
  for (const p of nicopPeople) {
    const lines = mrzForPerson(p);
    const fx = mrzFixture(mid('valid'), lines, p, ['valid']);
    fx.pairsWithFront = frontIdOf(p);
    mrz.push(fx);
    validMrz.push({ p, lines, fx });
    backs.push(makeNicopBack(r, p, serial(), lines, fx.pairsWithFront, {}));
  }

  // --- DOB century edge vectors (PD-015 AC3), reference 2026-12-07.
  for (const [dob, tag] of [
    ['2026-12-07', 'dob-equals-reference'],
    ['1926-12-08', 'dob-yy-equals-reference-year-after-reference'],
    ['2000-02-29', 'dob-leap-day'],
    ['1951-01-01', 'dob-1951'],
  ]) {
    const p = makePerson(r, nextId, 'nicop', { dateOfBirth: dob });
    mrz.push(mrzFixture(mid(tag), mrzForPerson(p), p, ['valid', tag]));
  }

  // --- One corrupted check per field (PD-010 AC3 / PD-014 AC2)
  for (const { p, lines } of validMrz.slice(0, 6)) {
    for (const field of [
      'documentNumber',
      'dateOfBirth',
      'dateOfExpiry',
      'composite',
    ]) {
      const bad = corruptCheck(lines, field);
      const fx = mrzFixture(
        mid(`bad-check-${field}`),
        bad,
        p,
        ['corrupted', `bad-check-${field}`],
        {
          corruption: { type: 'bad-check-digit', field },
        },
      );
      const failing = Object.entries(fx.expected.checks)
        .filter(([, s]) => s === 'invalid')
        .map(([k]) => k);
      if (failing.length !== 1 || failing[0] !== field) {
        throw new Error(
          'generator bug: corruption must fail exactly one check',
        );
      }
      mrz.push(fx);
    }
  }

  // --- OCR confusions inside the MRZ.
  // In the DOB (a numeric field), the parser's positional fix restores the
  // look-alike digit, so the MRZ is valid with the DOB corrected
  // (`ocr-positional-fix`). A letter whose look-alike digit is NOT the printed
  // one is fixed to a wrong digit and fails the DOB check and the composite
  // (`ocr-fix-fails-check`). In the optional data (never altered) the
  // composite fails.
  for (const { p, lines } of validMrz.slice(6, 10)) {
    const [l1, l2, l3] = lines;
    let i = l2.slice(0, 6).search(/[01]/);
    if (i < 0) {
      continue;
    }
    const c = l2[i] === '0' ? 'O' : 'I';
    const bad = [l1, replaceAt(l2, i, c), l3];
    const fixed = mrzFixture(
      mid(`ocr-${c}-in-dob`),
      bad,
      p,
      ['corrupted', `ocr-${c}-for-${l2[i]}`, 'ocr-positional-fix'],
      {
        corruption: { type: `ocr-${c}-for-${l2[i]}`, field: 'dateOfBirth' },
      },
    );
    if (!fixed.expected.valid || fixed.expected.dateOfBirth !== p.dateOfBirth) {
      throw new Error('generator bug: positional fix must restore the DOB');
    }
    mrz.push(fixed);
    {
      // Day units digit read as a letter whose look-alike is another digit.
      const k = 5;
      const letter = ['S', 'B', 'G', 'Z'].find(
        L =>
          MRZ_TO_DIGIT[L] !== l2[k] &&
          isValidYymmdd(l2.slice(0, k) + MRZ_TO_DIGIT[L]),
      );
      if (!letter) {
        throw new Error('generator bug: no letter gives a valid wrong DOB');
      }
      const wrong = [l1, replaceAt(l2, k, letter), l3];
      const fx = mrzFixture(
        mid(`ocr-${letter}-in-dob-fix-fails-check`),
        wrong,
        p,
        ['corrupted', `ocr-${letter}-for-${l2[k]}`, 'ocr-fix-fails-check'],
        {
          corruption: {
            type: `ocr-${letter}-for-${l2[k]}`,
            field: 'dateOfBirth',
          },
        },
      );
      if (
        fx.expected.valid ||
        fx.expected.checks.dateOfBirth !== 'invalid' ||
        !(fx.expected.corrected || []).includes('dateOfBirth')
      ) {
        throw new Error(
          'generator bug: fix-fails-check must fail the DOB check',
        );
      }
      mrz.push(fx);
    }
    i = 15 + l1.slice(15, 28).search(/[01]/);
    if (i >= 15) {
      const c1 = l1[i] === '0' ? 'O' : 'I';
      const bad1 = [replaceAt(l1, i, c1), l2, l3];
      mrz.push(
        mrzFixture(
          mid(`ocr-${c1}-in-optional-id`),
          bad1,
          p,
          ['corrupted', `ocr-${c1}-for-${l1[i]}`],
          {
            corruption: {
              type: `ocr-${c1}-for-${l1[i]}`,
              field: 'identityNumber',
            },
          },
        ),
      );
    }
  }

  // --- Absent ID in the optional field (PD-015 AC2)
  {
    const p = makePerson(r, nextId, 'nicop');
    mrz.push(
      mrzFixture(
        mid('optional-field-without-id'),
        mrzForPerson(p, { opt1: '' }),
        p,
        ['valid', 'identity-number-absent'],
      ),
    );
  }

  // --- MRZ vs front conflict (PD-015 AC5): back of a clean NICOP front
  // whose MRZ carries a different (fictitious) ID.
  {
    const { p } = validMrz[validMrz.length - 1];
    const other = nextId(p.gender);
    const lines = mrzForPerson(p, { opt1: other.replace(/-/g, '') });
    const fx = mrzFixture(
      mid('conflict-with-front'),
      lines,
      p,
      ['valid', 'conflict-with-front'],
      {
        expected: { fusionWithFront: 'conflict' },
      },
    );
    fx.pairsWithFront = frontIdOf(p);
    mrz.push(fx);
    backs.push(
      makeNicopBack(r, p, serial(), lines, fx.pairsWithFront, {
        conflict: true,
      }),
    );
  }

  // --- Structural errors (PD-014 AC3) and unsupported variant (AC4)
  {
    const [l1, l2, l3] = validMrz[0].lines;
    mrz.push(
      structural(
        mid('line-too-short'),
        [l1.slice(0, 29), l2, l3],
        ['structure-wrong-length'],
        'invalid_structure',
        'line_length',
      ),
    );
    mrz.push(
      structural(
        mid('line-too-long'),
        [l1, `${l2}<`, l3],
        ['structure-wrong-length'],
        'invalid_structure',
        'line_length',
      ),
    );
    mrz.push(
      structural(
        mid('two-lines'),
        [l1, l2],
        ['structure-line-count'],
        'invalid_structure',
        'line_count',
      ),
    );
    mrz.push(
      structural(
        mid('four-lines'),
        [l1, l2, l3, '<'.repeat(30)],
        ['structure-line-count'],
        'invalid_structure',
        'line_count',
      ),
    );
    mrz.push(
      structural(
        mid('lowercase-char'),
        [l1, l2, l3.replace(/[A-Z]/, c => c.toLowerCase())],
        ['structure-bad-char'],
        'invalid_structure',
        'charset',
      ),
    );
    mrz.push(
      structural(
        mid('space-char'),
        [l1, l2, l3.replace('<', ' ')],
        ['structure-bad-char'],
        'invalid_structure',
        'charset',
      ),
    );
    // Long document number overflow: check position holds '<' (ICAO 9303).
    const over = `I<PAK${l1.slice(5, 14)}<${l1.slice(15, 30)}`;
    mrz.push(
      structural(
        mid('doc-number-overflow'),
        [over, l2, l3],
        ['unsupported-variant'],
        'unsupported_variant',
        'document_number_overflow',
      ),
    );
  }

  // --- Clean CNIC back with a digit next to the serial (PD-012 AC2 trap)
  {
    const p = makePerson(r, nextId, 'cnic');
    const b = makeCnicBack(r, p, serial(), null, {
      serialAdjacentDigit: r.int(0, 9),
    });
    b.variants.push('serial-adjacent-digit');
    backs.push(b);
  }

  const index = {
    fictitious: true,
    schemaVersion: SCHEMA_VERSION,
    generatorVersion: GENERATOR_VERSION,
    seed,
    referenceDate: REFERENCE_DATE,
    card: CARD,
    counts: {
      fronts: fronts.length,
      frontsClean: fronts.filter(f => f.variants.includes('clean')).length,
      frontsCorrupted: fronts.filter(f => f.variants.includes('corrupted'))
        .length,
      backs: backs.length,
      mrz: mrz.length,
      // Clean valid MRZs (the PD-027 sweep set); OCR-fixed ones counted apart.
      mrzValid: mrz.filter(
        x => x.expected.valid === true && !x.variants.includes('corrupted'),
      ).length,
      mrzOcrFixed: mrz.filter(x => x.variants.includes('ocr-positional-fix'))
        .length,
    },
    files: ['names.json', 'fronts.json', 'backs.json', 'mrz.json'],
  };
  return {
    'index.json': index,
    'names.json': NAMES,
    'fronts.json': {
      fictitious: true,
      schemaVersion: SCHEMA_VERSION,
      fixtures: fronts,
    },
    'backs.json': {
      fictitious: true,
      schemaVersion: SCHEMA_VERSION,
      fixtures: backs,
    },
    'mrz.json': {
      fictitious: true,
      schemaVersion: SCHEMA_VERSION,
      fixtures: mrz,
    },
  };

  function makeCnicBack(rr, p, ser, frontId, v = {}) {
    return {
      id: `back-cnic-${p.identityNumber.slice(6, 13)}`,
      fictitious: true,
      kind: 'back',
      family: 'cnic',
      variants: [
        'clean',
        'id-repeated',
        'serial-12-digit',
        'address-urdu-only',
        'no-mrz',
      ],
      ...(frontId ? { pairsWithFront: frontId } : {}),
      image: CARD,
      blocks: backBlocks(rr, p, { serial: ser, ...v }),
      truth: personTruth(p),
      expected: {
        idCandidates: { result: 'one', candidates: [p.identityNumber] },
        mrzPresent: false,
        neverReturned: [ser],
      },
    };
  }

  function makeNicopBack(rr, p, ser, lines, frontId, v) {
    return {
      id: `back-nicop-${p.identityNumber.slice(6, 13)}${
        v.conflict ? '-conflict' : ''
      }`,
      fictitious: true,
      kind: 'back',
      family: 'nicop',
      variants: [
        'clean',
        'id-repeated',
        'serial-12-digit',
        'address-latin',
        'mrz-td1',
        ...(v.conflict ? ['mrz-conflict-with-front'] : []),
      ],
      pairsWithFront: frontId,
      image: CARD,
      blocks: backBlocks(rr, p, { serial: ser, mrz: lines }),
      mrz: lines,
      truth: personTruth(p),
      expected: {
        // In MRZ line 1 the ID digits follow the document number and its check
        // digit without a separator (a 21-digit run), so a candidate finder on raw
        // back text sees only the top-right ID. A conflicting MRZ ID is detected by
        // the MRZ parser + fusion (fusionWithFront), not by the candidate finder.
        idCandidates: { result: 'one', candidates: [p.identityNumber] },
        mrzPresent: true,
        documentNumber: p.documentNumber,
        neverReturned: [ser, p.documentNumber],
        ...(v.conflict ? { fusionWithFront: 'conflict' } : {}),
      },
    };
  }
}

/** Pretty JSON, with arrays of numbers (boxes) kept on one line. */
function serialize(obj) {
  const json = JSON.stringify(obj, null, 2).replace(
    /\[\n\s*(-?\d+(?:,\n\s*-?\d+)*)\n\s*\]/g,
    (_, nums) => `[${nums.split(/,\s*/).join(', ')}]`,
  );
  return `${json}\n`;
}

function main(argv) {
  const args = argv.slice(2);
  const opt = name => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const seed = opt('--seed') ? Number(opt('--seed')) : DEFAULT_SEED;
  const out = opt('--out') ? path.resolve(opt('--out')) : DEFAULT_OUT;
  const files = generate(seed);
  if (args.includes('--check')) {
    const stale = Object.entries(files)
      .filter(([name, obj]) => {
        const p = path.join(out, name);
        return (
          !fs.existsSync(p) || fs.readFileSync(p, 'utf8') !== serialize(obj)
        );
      })
      .map(([name]) => name);
    if (stale.length) {
      console.error(
        `FAIL [FIXTURES-STALE] ${stale.join(
          ', ',
        )} differ from the generator output. ` +
          'Run: node scripts/generate-synthetic-fixtures.js',
      );
      return 1;
    }
    console.log('PASS synthetic fixtures are up to date');
    return 0;
  }
  fs.mkdirSync(out, { recursive: true });
  for (const [name, obj] of Object.entries(files)) {
    fs.writeFileSync(path.join(out, name), serialize(obj));
  }
  console.log(
    `wrote ${Object.keys(files).length} files to ${
      path.relative(REPO_ROOT, out) || '.'
    } (seed ${seed})`,
  );
  return 0;
}

module.exports = {
  generate,
  serialize,
  checkDigit,
  buildTd1,
  evaluateTd1Checks,
  resolveDob,
  DEFAULT_SEED,
  REFERENCE_DATE,
};

if (require.main === module) {
  process.exitCode = main(process.argv);
}
