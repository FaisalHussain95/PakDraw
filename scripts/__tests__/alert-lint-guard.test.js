'use strict';

/**
 * PD-025 self-test (PD-070 review): app code cannot import react-native's
 * Alert, whose dialog window does not carry FLAG_SECURE. Modal stays allowed.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { ESLint } = require('eslint');

const ROOT = path.resolve(__dirname, '../..');
const eslint = new ESLint({ cwd: ROOT });

async function messages(code, relPath) {
  const [result] = await eslint.lintText(code, {
    filePath: path.join(ROOT, relPath),
  });
  return result.messages;
}

for (const file of [
  'mobile/src/screens/admin/Bad.jsx',
  'mobile/src/flow/bad.js',
  'mobile/App.jsx',
]) {
  test(`${file}: importing Alert from react-native fails with the Modal hint`, async () => {
    for (const code of [
      "import { Alert } from 'react-native';\nexport const f = () => Alert;\n",
      "import { View, Alert as A } from 'react-native';\nexport const f = () => [View, A];\n",
    ]) {
      const m = (await messages(code, file)).filter(
        x => x.ruleId === 'no-restricted-imports',
      );
      assert.equal(m.length, 1, code);
      assert.match(m[0].message, /FLAG_SECURE/);
      assert.match(m[0].message, /Modal/);
    }
  });
}

for (const file of ['mobile/src/screens/admin/Bad.jsx', 'mobile/App.jsx']) {
  test(`${file}: Alert through require() or a namespace import fails`, async () => {
    for (const code of [
      "const rn = require('react-native');\nexport const f = () => rn.Alert.alert('x');\n",
      "export const f = () => require('react-native').Alert.alert('x');\n",
      "const { Alert } = require('react-native');\nexport const f = () => Alert;\n",
      "import * as RN from 'react-native';\nexport const f = () => RN.Alert.alert('x');\n",
      "import * as RN from 'react-native';\nexport const f = () => RN['Alert'];\n",
    ]) {
      const m = (await messages(code, file)).filter(
        x => x.ruleId === 'no-restricted-syntax',
      );
      assert.ok(m.length >= 1, code);
      assert.match(m[0].message, /FLAG_SECURE/);
      assert.match(m[0].message, /Modal/);
    }
  });
}

test('the console sink module refuses Alert too', async () => {
  const m = await messages(
    "import * as RN from 'react-native';\nexport const f = () => RN.Alert;\n",
    'mobile/src/log/consoleSink.js',
  );
  assert.ok(m.some(x => x.ruleId === 'no-restricted-syntax'));
});

test('PD-020 console rules still apply in app code', async () => {
  const m = await messages(
    'const g = globalThis;\nexport const f = () => g.console;\n',
    'mobile/src/flow/bad.js',
  );
  assert.ok(m.some(x => x.ruleId === 'no-restricted-syntax'));
});

test('Modal from react-native is allowed', async () => {
  const m = await messages(
    "import { Modal } from 'react-native';\nexport const f = () => Modal;\n",
    'mobile/src/ui/Sheet.jsx',
  );
  assert.deepEqual(
    m.filter(x => x.ruleId === 'no-restricted-imports'),
    [],
  );
});
