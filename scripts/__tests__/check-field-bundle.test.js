'use strict';

/**
 * PD-037 F6 self-tests for check-field-bundle: a clean seeded bundle passes,
 * each demo marker fails, a dev bundle and a non-app file fail. Seeded text
 * is built in memory (fictitious markers only).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  checkBundleText,
  DEMO_MARKERS,
  main,
} = require('../check-field-bundle');

const CLEAN =
  'var __DEV__=false;__d(function(){var n={name:"PakDraw",deviceCode:null}});';
const rules = text => checkBundleText(text).map(v => v.rule);

test('a clean field bundle passes', () => {
  assert.deepEqual(checkBundleText(CLEAN), []);
});

for (const marker of DEMO_MARKERS) {
  test(`demo marker "${marker}" fails`, () => {
    const v = checkBundleText(`${CLEAN}var d="${marker}";`);
    assert.deepEqual(v, [{ rule: 'FIELD-BUNDLE-DEMO-DATA', marker }]);
  });
}

test('the fictitious ID prefix inside a value fails', () => {
  assert.deepEqual(rules(`${CLEAN}var i="99999-1234567-1";`), [
    'FIELD-BUNDLE-DEMO-DATA',
  ]);
});

test('a dev bundle fails', () => {
  assert.deepEqual(rules(CLEAN.replace('__DEV__=false', '__DEV__=true')), [
    'FIELD-BUNDLE-DEV-MODE',
  ]);
});

test('a file that is not the app bundle fails', () => {
  assert.deepEqual(rules('var __DEV__=false;'), ['FIELD-BUNDLE-NOT-APP']);
  assert.deepEqual(rules(''), ['FIELD-BUNDLE-NOT-APP']);
});

test('CLI: exit code on a given bundle file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-bundle-test-'));
  try {
    const good = path.join(dir, 'good.js');
    const bad = path.join(dir, 'bad.js');
    fs.writeFileSync(good, CLEAN);
    fs.writeFileSync(bad, `${CLEAN}"Naqli Khan"`);
    const quiet = fn => {
      const { log, error } = console;
      console.log = () => {};
      console.error = () => {};
      try {
        return fn();
      } finally {
        console.log = log;
        console.error = error;
      }
    };
    assert.equal(
      quiet(() => main([good])),
      0,
    );
    assert.equal(
      quiet(() => main([bad])),
      1,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
