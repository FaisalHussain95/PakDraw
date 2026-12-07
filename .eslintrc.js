/**
 * Root ESLint config for the whole monorepo (ESLint 8, eslintrc format, as
 * shipped by the React Native 0.88 template).
 *
 * Invariant guard (CLAUDE.md "Offline", PD-001 AC2): no network API in our own
 * code. `packages/domain/.eslintrc.js` adds stricter import bans (PD-002 AC2).
 */
const NETWORK_GLOBALS = [
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
  'EventSource',
].map(name => ({
  name,
  message:
    'PakDraw is offline: network APIs are forbidden (CLAUDE.md invariants).',
}));

module.exports = {
  root: true,
  extends: '@react-native',
  // ESLint parses with its own minimal Babel options (syntax only). The RN
  // Babel preset is not used here: its Flow parser plugin produces tokens
  // @babel/eslint-parser cannot convert (crashes on codegen Flow specs).
  parserOptions: {
    requireConfigFile: false,
    babelOptions: {
      babelrc: false,
      configFile: false,
      plugins: ['@babel/plugin-syntax-flow', '@babel/plugin-syntax-jsx'],
    },
  },
  rules: {
    'no-restricted-globals': ['error', ...NETWORK_GLOBALS],
    'no-restricted-properties': [
      'error',
      ...['global', 'globalThis', 'window'].flatMap(object =>
        ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource'].map(
          property => ({
            object,
            property,
            message: 'PakDraw is offline: network APIs are forbidden.',
          }),
        ),
      ),
    ],
    'no-console': ['error', { allow: ['warn', 'error'] }],
  },
  overrides: [
    {
      files: [
        '**/__tests__/**/*.{js,jsx}',
        '*.test.{js,jsx}',
        '**/jest.setup.js',
      ],
      env: { jest: true },
    },
    {
      // Node-only repo tooling (CI checks). Not shipped in the app.
      files: [
        'scripts/**/*.js',
        '*.config.js',
        '.eslintrc.js',
        '.prettierrc.js',
      ],
      env: { node: true },
      rules: { 'no-console': 'off' },
    },
  ],
};
