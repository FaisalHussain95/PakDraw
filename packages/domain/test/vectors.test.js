'use strict';

/**
 * Shared golden vectors (ADR-0001 §3, owner decision option A).
 *
 * ID and card-date normalization are implemented ONLY in Kotlin
 * `scanner-core`, which runs every case. JS has no implementation: this test
 * checks the data files' schema and invariants only (well-formed, fictitious,
 * no duplicates, reason codes from the documented set).
 */

const canonicalVectors = require('../test-vectors/canonical-id.json');
const dateVectors = require('../test-vectors/card-date.json');

function checkShape(doc, rule, allowedErrors, checkExpected) {
  expect(doc.rule).toBe(rule);
  expect(doc.version).toBe(1);
  expect(typeof doc.description).toBe('string');
  expect(Array.isArray(doc.cases)).toBe(true);
  expect(doc.cases.length).toBeGreaterThan(40);
  const inputs = new Set();
  for (const c of doc.cases) {
    expect(Object.keys(c).sort()).toEqual(
      ['input', 'note', 'error' in c ? 'error' : 'expected'].sort(),
    );
    expect(typeof c.input).toBe('string');
    expect(typeof c.note).toBe('string');
    expect(inputs.has(c.input)).toBe(false);
    inputs.add(c.input);
    if ('error' in c) {
      expect(allowedErrors).toContain(c.error);
    } else {
      checkExpected(c.expected);
    }
  }
  // Every documented reason code is exercised at least once.
  const used = new Set(doc.cases.map(c => c.error).filter(Boolean));
  expect([...used].sort()).toEqual([...allowedErrors].sort());
}

describe('canonical-id.json (PD-011, Kotlin-only implementation)', () => {
  it('is well-formed and uses fictitious 99999- IDs only (D-7)', () => {
    checkShape(
      canonicalVectors,
      'canonical-id',
      ['empty', 'invalid_character', 'wrong_length', 'misplaced_separator'],
      expected => expect(expected).toMatch(/^99999-[0-9]{7}-[0-9]$/),
    );
  });

  it('every 13-digit success input starts with 9 9 9 9 9 in some script', () => {
    const nine = /[9\u0669\u06f9]/;
    for (const c of canonicalVectors.cases.filter(v => 'expected' in v)) {
      const digits = [...c.input].filter(ch =>
        /[0-9\u0660-\u0669\u06f0-\u06f9]/.test(ch),
      );
      expect(digits.slice(0, 5).every(ch => nine.test(ch))).toBe(true);
    }
  });
});

describe('card-date.json (PD-013, Kotlin-only implementation)', () => {
  it('is well-formed', () => {
    checkShape(
      dateVectors,
      'card-date',
      [
        'empty',
        'invalid_character',
        'invalid_format',
        'year_out_of_range',
        'invalid_date',
      ],
      expected => {
        expect(Object.keys(expected).sort()).toEqual(['d', 'm', 'y']);
        expect(Number.isInteger(expected.y)).toBe(true);
        expect(expected.y).toBeGreaterThanOrEqual(1900);
        expect(expected.y).toBeLessThanOrEqual(2099);
      },
    );
  });
});
