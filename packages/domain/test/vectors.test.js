'use strict';

/**
 * ADR-0001 §3: the JS reference must pass every shared golden vector.
 * The Kotlin port in scanner-core runs the same files.
 */

const canonicalVectors = require('../test-vectors/canonical-id.json');
const dateVectors = require('../test-vectors/card-date.json');
const { normalizeCanonicalId, normalizeCardDate } = require('../src');

function checkShape(doc, rule, allowedErrors) {
  expect(doc.rule).toBe(rule);
  expect(doc.version).toBe(1);
  expect(Array.isArray(doc.cases)).toBe(true);
  expect(doc.cases.length).toBeGreaterThan(40);
  for (const c of doc.cases) {
    expect(typeof c.input).toBe('string');
    expect('expected' in c !== 'error' in c).toBe(true);
    if ('error' in c) {
      expect(allowedErrors).toContain(c.error);
    }
  }
}

describe('canonical-id.json (PD-011)', () => {
  it('is well-formed', () => {
    checkShape(canonicalVectors, 'canonical-id', [
      'empty',
      'invalid_character',
      'wrong_length',
      'misplaced_separator',
    ]);
  });

  it('only uses fictitious 99999- IDs as expected values (D-7)', () => {
    for (const c of canonicalVectors.cases.filter(v => 'expected' in v)) {
      expect(c.expected).toMatch(/^99999-[0-9]{7}-[0-9]$/);
    }
  });

  it.each(canonicalVectors.cases.map(c => [c.note, c]))('%s', (_note, c) => {
    const result = normalizeCanonicalId(c.input);
    if ('expected' in c) {
      expect(result).toEqual({ ok: true, value: c.expected });
    } else {
      expect(result).toEqual({ ok: false, reason: c.error });
    }
  });
});

describe('card-date.json (PD-013)', () => {
  it('is well-formed', () => {
    checkShape(dateVectors, 'card-date', [
      'empty',
      'invalid_character',
      'invalid_format',
      'year_out_of_range',
      'invalid_date',
    ]);
  });

  it.each(dateVectors.cases.map(c => [c.note, c]))('%s', (_note, c) => {
    const result = normalizeCardDate(c.input);
    if ('expected' in c) {
      expect(result).toEqual({ ok: true, value: c.expected });
    } else {
      expect(result).toEqual({ ok: false, reason: c.error });
    }
  });
});
