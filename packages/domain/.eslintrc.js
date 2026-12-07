/**
 * PD-002 AC2: the domain package is platform-free. Any import of React,
 * React Native, Node I/O / network modules or storage APIs fails lint.
 * Network globals are listed again here (and console, PD-020) because this
 * no-restricted-globals list replaces the root one.
 */
const { consoleGlobals } = require('../../scripts/eslint-restrictions');

const FORBIDDEN_MODULES = [
  'react',
  'react-native',
  'fs',
  'fs/promises',
  'net',
  'http',
  'https',
  'http2',
  'dgram',
  'tls',
  'dns',
  'child_process',
  'worker_threads',
  'os',
];

const message =
  'packages/domain must stay pure: no React/RN, no I/O, no network, no storage (PD-002).';

module.exports = {
  env: { node: false, browser: false, es2022: true },
  rules: {
    'no-restricted-imports': [
      'error',
      {
        paths: FORBIDDEN_MODULES.flatMap(name => [
          { name, message },
          { name: `node:${name}`, message },
        ]),
        patterns: [
          {
            group: ['react-native/*', 'react-native-*', '@react-native/*'],
            message,
          },
          { group: ['*sqlite*', '*async-storage*', '*mmkv*'], message },
        ],
      },
    ],
    'no-restricted-modules': [
      'error',
      {
        paths: FORBIDDEN_MODULES.flatMap(name => [name, `node:${name}`]),
        patterns: [
          'react-native*',
          '@react-native/*',
          '*sqlite*',
          '*async-storage*',
          '*mmkv*',
        ],
      },
    ],
    'no-restricted-globals': [
      'error',
      ...[
        'fetch',
        'XMLHttpRequest',
        'WebSocket',
        'EventSource',
        'localStorage',
        'sessionStorage',
        'indexedDB',
        'process',
      ].map(name => ({ name, message })),
      // PD-020: re-added because this list replaces the root one.
      ...consoleGlobals,
    ],
  },
  overrides: [
    {
      files: ['test/**/*.js', 'src/**/*.test.js'],
      env: { jest: true },
    },
    {
      files: ['jest.config.js', '.eslintrc.js'],
      env: { node: true },
      rules: { 'no-restricted-globals': 'off' },
    },
  ],
};
