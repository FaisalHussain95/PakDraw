'use strict';

/**
 * PD-002 AC2 and PD-001 AC2 self-test: the lint rules really reject
 * forbidden imports in packages/domain and network globals in mobile code.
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

test('domain: importing react-native fails lint', async () => {
  const ids = await ruleIds(
    "import { View } from 'react-native';\nexport default View;\n",
    'packages/domain/src/bad.js',
  );
  assert.ok(ids.includes('no-restricted-imports'), ids.join(','));
});

test('domain: requiring fs / node:net fails lint', async () => {
  for (const mod of ['fs', 'node:net', 'http']) {
    const ids = await ruleIds(
      `'use strict';\nconst x = require('${mod}');\nmodule.exports = x;\n`,
      'packages/domain/src/bad.js',
    );
    assert.ok(
      ids.includes('no-restricted-modules'),
      `${mod}: ${ids.join(',')}`,
    );
  }
});

test('domain: localStorage fails lint', async () => {
  const ids = await ruleIds(
    "'use strict';\nmodule.exports = () => localStorage.getItem('k');\n",
    'packages/domain/src/bad.js',
  );
  assert.ok(ids.includes('no-restricted-globals'), ids.join(','));
});

test('mobile: fetch / WebSocket / global.fetch fail lint', async () => {
  const cases = [
    "export const f = () => fetch('x');\n",
    "export const w = () => new WebSocket('x');\n",
    "export const g = () => global.fetch('x');\n",
  ];
  for (const code of cases) {
    const ids = await ruleIds(code, 'mobile/src/bad.js');
    assert.ok(
      ids.includes('no-restricted-globals') ||
        ids.includes('no-restricted-properties'),
      `${code}: ${ids.join(',')}`,
    );
  }
});

test('clean domain code passes lint', async () => {
  const ids = await ruleIds(
    "'use strict';\n\nconst add = (a, b) => a + b;\n\nmodule.exports = { add };\n",
    'packages/domain/src/ok.js',
  );
  assert.deepEqual(ids, []);
});
