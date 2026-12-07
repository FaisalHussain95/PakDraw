'use strict';

/**
 * PD-020 self-test: the lint rules really reject console use outside the
 * logger sink (including globalThis.console and aliases) and dynamic Error
 * messages in app and domain code.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { ESLint } = require('eslint');

const ROOT = path.resolve(__dirname, '../..');
const eslint = new ESLint({ cwd: ROOT });

async function ruleIds(code, relPath) {
  const [result] = await eslint.lintText(code, {
    filePath: path.join(ROOT, relPath),
  });
  return result.messages.map(m => m.ruleId);
}

const CONSOLE_RULES = [
  'no-console',
  'no-restricted-globals',
  'no-restricted-properties',
  'no-restricted-syntax',
];

const CONSOLE_CASES = [
  "export const f = () => console.log('x');\n",
  "export const f = () => console.error('x');\n",
  "export const f = () => console.warn('x');\n",
  "export const f = () => globalThis.console.info('x');\n",
  "export const f = () => global.console.info('x');\n",
  "export const f = () => globalThis['console'].info('x');\n",
  "const c = console;\nexport const f = () => c.info('x');\n",
  "const g = globalThis;\nexport const f = () => g.console.info('x');\n",
  "const g = globalThis;\nexport const f = () => g['console'].info('x');\n",
  "const { console: c } = globalThis;\nexport const f = () => c.info('x');\n",
];

for (const file of [
  'mobile/src/screens/Bad.jsx',
  'mobile/index.js',
  'mobile/App.jsx',
  'packages/domain/src/bad.js',
]) {
  test(`${file}: every console form fails lint`, async () => {
    for (const code of CONSOLE_CASES) {
      const ids = await ruleIds(code, file);
      assert.ok(
        ids.some(id => CONSOLE_RULES.includes(id)),
        `${file} | ${code}: ${ids.join(',')}`,
      );
    }
  });
}

test('the logger sink module is the only place console is allowed', async () => {
  const code =
    'export function w(line) {\n  console.info(line);\n  console.error(line);\n}\n';
  assert.deepEqual(await ruleIds(code, 'mobile/src/log/consoleSink.js'), []);
  const ids = await ruleIds(code, 'mobile/src/log/index.js');
  assert.ok(ids.includes('no-console'), ids.join(','));
});

test('tests may spy on console but not call it', async () => {
  const spy = "jest.spyOn(console, 'info');\n";
  assert.deepEqual(await ruleIds(spy, 'mobile/__tests__/x.test.js'), []);
  const call = "console.log('x');\n";
  const ids = await ruleIds(call, 'mobile/__tests__/x.test.js');
  assert.ok(ids.includes('no-console'), ids.join(','));
});

const DYNAMIC_ERRORS = [
  'export const f = id => new Error(id);\n',
  'export const f = id => Error(id);\n',
  'export const f = id => new TypeError(`bad ${id}`);\n',
  "export const f = id => new RangeError('bad ' + id);\n",
  'export class E extends Error {\n  constructor(v) {\n    super(v);\n  }\n}\n',
];

for (const file of [
  'mobile/src/screens/Bad.jsx',
  'packages/domain/src/bad.js',
]) {
  test(`${file}: non-literal Error messages fail lint`, async () => {
    for (const code of DYNAMIC_ERRORS) {
      const ids = await ruleIds(code, file);
      assert.ok(
        ids.includes('no-restricted-syntax'),
        `${file} | ${code}: ${ids.join(',')}`,
      );
    }
  });
}

test('literal or empty Error messages pass', async () => {
  const code =
    "export const a = () => new Error('E_INTERNAL');\n" +
    'export const b = () => new Error();\n' +
    "export const c = () => Object.assign(new TypeError('bad input'), { code: 'E_INVALID_ARGUMENT' });\n";
  assert.deepEqual(await ruleIds(code, 'mobile/src/ok.js'), []);
});
