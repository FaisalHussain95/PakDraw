'use strict';

/**
 * Shared ESLint restriction lists (root .eslintrc.js and
 * packages/domain/.eslintrc.js). ESLint replaces, not merges, rule options
 * between configs, so every config that sets one of these rules builds it
 * from here to keep the network and console bans in place.
 *
 * PD-001 AC2: no network API. PD-020: no console outside the logger sink
 * (mobile/src/log/consoleSink.js), no dynamic Error messages.
 */

const NETWORK_APIS = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource'];
const GLOBAL_OBJECTS = ['global', 'globalThis', 'window', 'self'];

const NETWORK_MESSAGE =
  'PakDraw is offline: network APIs are forbidden (CLAUDE.md invariants).';
const CONSOLE_MESSAGE =
  'PD-020: no console in app code. Log through the redacted logger (mobile/src/log); only mobile/src/log/consoleSink.js may touch console.';
const ERROR_MESSAGE =
  'PD-020: Error messages must be string literals (a dynamic message can carry an ID, name or date to logcat). Put a registered code in `err.code` instead.';

const networkGlobals = NETWORK_APIS.map(name => ({
  name,
  message: NETWORK_MESSAGE,
}));
const consoleGlobals = [{ name: 'console', message: CONSOLE_MESSAGE }];

const networkProperties = GLOBAL_OBJECTS.flatMap(object =>
  NETWORK_APIS.map(property => ({
    object,
    property,
    message: NETWORK_MESSAGE,
  })),
);
const consoleProperties = GLOBAL_OBJECTS.map(object => ({
  object,
  property: 'console',
  message: CONSOLE_MESSAGE,
}));

/**
 * Catches aliasing that no-restricted-globals/properties cannot see:
 * `const g = globalThis; g.console`, `g['console']`,
 * `const { console: c } = globalThis`.
 */
const consoleSyntax = [
  "MemberExpression[computed=false][property.name='console']",
  "MemberExpression[computed=true][property.value='console']",
  "ObjectPattern > Property[key.name='console']",
  "ObjectPattern > Property[key.value='console']",
].map(selector => ({ selector, message: CONSOLE_MESSAGE }));

const BUILTIN_ERRORS =
  'Error|TypeError|RangeError|SyntaxError|ReferenceError|EvalError|URIError';

/**
 * `new Error(x)`, `Error(x)`, `new TypeError(\`...${x}\`)` and `super(x)` in a
 * class extending *Error: the message must be a literal (or absent).
 */
const errorSyntax = [
  `:matches(NewExpression, CallExpression)[callee.type='Identifier'][callee.name=/^(${BUILTIN_ERRORS})$/][arguments.length>0]:not([arguments.0.type='Literal'])`,
  ":matches(ClassDeclaration, ClassExpression)[superClass.name=/Error$/] MethodDefinition[kind='constructor'] CallExpression[callee.type='Super'][arguments.length>0]:not([arguments.0.type='Literal'])",
].map(selector => ({ selector, message: ERROR_MESSAGE }));

const ALERT_MESSAGE =
  'Alert opens a window without FLAG_SECURE (PD-025). Use an RN Modal, which inherits FLAG_SECURE from MainActivity.';

/**
 * PD-025: react-native `Alert` reached without a named import:
 * `require('react-native').Alert`, `RN.Alert` / `RN['Alert']` on a namespace
 * import, `const { Alert } = require('react-native')`. Any `.Alert` member in
 * app code is refused (the named import is no-restricted-imports).
 */
const alertSyntax = [
  "MemberExpression[computed=false][property.name='Alert']",
  "MemberExpression[computed=true][property.value='Alert']",
  "ObjectPattern > Property[key.name='Alert']",
  "ObjectPattern > Property[key.value='Alert']",
].map(selector => ({ selector, message: ALERT_MESSAGE }));

module.exports = {
  ALERT_MESSAGE,
  alertSyntax,
  NETWORK_APIS,
  networkGlobals,
  consoleGlobals,
  networkProperties,
  consoleProperties,
  consoleSyntax,
  errorSyntax,
};
