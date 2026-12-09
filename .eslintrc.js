/**
 * Root ESLint config for the whole monorepo (ESLint 8, eslintrc format, as
 * shipped by the React Native 0.88 template).
 *
 * Invariant guards:
 * - CLAUDE.md "Offline", PD-001 AC2: no network API in our own code.
 * - PD-020: no console anywhere (domain, mobile/index.js, App.jsx, src/),
 *   including `globalThis.console` and aliases; the single exception is the
 *   logger sink mobile/src/log/consoleSink.js. Error messages in app and
 *   domain code must be literals.
 * - PD-025: no react-native `Alert` in app code (its window is not
 *   FLAG_SECURE); use an RN Modal.
 * `packages/domain/.eslintrc.js` adds stricter import bans (PD-002 AC2).
 * Rule lists are shared from scripts/eslint-restrictions.js because ESLint
 * replaces (does not merge) options between configs.
 */
const {
  networkGlobals,
  consoleGlobals,
  networkProperties,
  consoleProperties,
  consoleSyntax,
  errorSyntax,
  alertSyntax,
  ALERT_MESSAGE,
} = require('./scripts/eslint-restrictions');

/** PD-020: code whose Error messages must be literals. */
const APP_AND_DOMAIN = [
  'mobile/src/**/*.{js,jsx}',
  'mobile/index.js',
  'mobile/App.jsx',
  'packages/domain/**/*.js',
];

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
    'no-restricted-globals': ['error', ...networkGlobals, ...consoleGlobals],
    'no-restricted-properties': [
      'error',
      ...networkProperties,
      ...consoleProperties,
    ],
    'no-restricted-syntax': ['error', ...consoleSyntax],
    'no-console': 'error',
  },
  overrides: [
    {
      // PD-025 (PD-070 review, Alert): RN `Alert` opens a separate system
      // dialog window that does not carry FLAG_SECURE, so it can be captured.
      // Use an RN `Modal` (it copies FLAG_SECURE from MainActivity's window).
      files: ['mobile/src/**/*.{js,jsx}', 'mobile/index.js', 'mobile/App.jsx'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            paths: [
              {
                name: 'react-native',
                importNames: ['Alert'],
                message: ALERT_MESSAGE,
              },
            ],
          },
        ],
      },
    },
    {
      files: APP_AND_DOMAIN,
      rules: {
        'no-restricted-syntax': ['error', ...consoleSyntax, ...errorSyntax],
      },
    },
    {
      // PD-025: Alert also through require(), a namespace import or
      // destructuring (alertSyntax). Repeats the PD-020 lists because ESLint
      // replaces rule options between overrides.
      files: ['mobile/src/**/*.{js,jsx}', 'mobile/index.js', 'mobile/App.jsx'],
      rules: {
        'no-restricted-syntax': [
          'error',
          ...consoleSyntax,
          ...errorSyntax,
          ...alertSyntax,
        ],
      },
    },
    {
      // The single sanctioned console sink (PD-020). It only ever writes
      // already-redacted logger lines.
      files: ['mobile/src/log/consoleSink.js'],
      rules: {
        'no-console': 'off',
        'no-restricted-globals': ['error', ...networkGlobals],
        'no-restricted-syntax': ['error', ...errorSyntax, ...alertSyntax],
      },
    },
    {
      // Tests may reference `console` (e.g. jest.spyOn) but never call it.
      files: [
        '**/__tests__/**/*.{js,jsx}',
        '*.test.{js,jsx}',
        '**/jest.setup.js',
      ],
      env: { jest: true },
      rules: {
        'no-restricted-globals': ['error', ...networkGlobals],
      },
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
      rules: {
        'no-console': 'off',
        'no-restricted-globals': ['error', ...networkGlobals],
        'no-restricted-properties': ['error', ...networkProperties],
        'no-restricted-syntax': 'off',
      },
    },
  ],
};
