'use strict';

/**
 * ADR-0005 §7 (M6): the PakStore free-text guard (Kotlin FreeTextPii) and the
 * PD-020 pattern set (scripts/lib/pii-patterns.js) agree on the shared vectors
 * in scripts/lib/pii-free-text-vectors.json. The Kotlin side runs the same file
 * in FreeTextPiiTest. Fictitious values only.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { findIds, findDates, findMrz } = require('../lib/pii-patterns');

const vectors = require(path.join(
  __dirname,
  '../lib/pii-free-text-vectors.json',
));

function firstKind(text) {
  if (findIds(text).length > 0) {
    return 'ID';
  }
  if (findDates(text).length > 0) {
    return 'DATE';
  }
  if (findMrz(text).length > 0) {
    return 'MRZ';
  }
  return null;
}

test('vector file shape', () => {
  assert.equal(vectors.rule, 'pii-free-text');
  assert.ok(vectors.cases.length >= 20);
  const inputs = new Set();
  for (const c of vectors.cases) {
    assert.equal(typeof c.input, 'string');
    assert.ok([null, 'ID', 'DATE', 'MRZ'].includes(c.expected), c.note);
    assert.ok(!inputs.has(c.input), `duplicate input: ${c.note}`);
    inputs.add(c.input);
  }
  for (const kind of [null, 'ID', 'DATE', 'MRZ']) {
    assert.ok(
      vectors.cases.some(c => c.expected === kind),
      `at least one ${kind} case`,
    );
  }
});

test('the PD-020 pattern set classifies every vector as expected', () => {
  for (const c of vectors.cases) {
    assert.equal(firstKind(c.input), c.expected, c.note);
  }
});
