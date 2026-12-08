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
  ADMIN_MARKERS,
  main,
} = require('../check-field-bundle');

/** The agent string table (ESM source), read as data without Babel. */
function loadAgentStrings() {
  const src = fs.readFileSync(
    path.join(__dirname, '../../mobile/src/i18n/strings.js'),
    'utf8',
  );
  const body = src
    .replace(/export const LANGS[^;]*;/, '')
    .replace('export const STRINGS =', 'return');
  // eslint-disable-next-line no-new-func
  const STRINGS = new Function(body)();
  return { STRINGS };
}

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

for (const marker of ADMIN_MARKERS) {
  test(`admin-shell marker "${marker}" fails (PD-082)`, () => {
    const v = checkBundleText(`${CLEAN}var d=${JSON.stringify(marker)};`);
    assert.deepEqual(v, [{ rule: 'FIELD-BUNDLE-ADMIN-UI', marker }]);
  });
}

test('the DEV admin fakes are markers (security review M2)', () => {
  for (const name of ['createFakeAdminServices', 'devAdminServices']) {
    assert.ok(ADMIN_MARKERS.includes(name), name);
  }
  const src = fs.readFileSync(
    path.join(__dirname, '../../mobile/src/flow/devAdminDemo.js'),
    'utf8',
  );
  for (const marker of [
    'createFakeAdminServices',
    'devAdminServices',
    'PakDraw DEV fake rejected the call',
  ]) {
    assert.ok(src.includes(marker), `fake no longer defines ${marker}`);
  }
});

test('RoleRouter imports no fake (security review M2)', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '../../mobile/src/flow/RoleRouter.jsx'),
    'utf8',
  );
  assert.equal(
    /devAdminDemo/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')),
    false,
  );
});

test('admin markers do not match the agent UI strings', () => {
  const { STRINGS } = loadAgentStrings();
  const agentText = JSON.stringify(STRINGS);
  for (const marker of ADMIN_MARKERS) {
    assert.equal(agentText.includes(marker), false, marker);
  }
});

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
