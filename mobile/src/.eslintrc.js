/**
 * PD-020 / security review: app code never calls `console.*` directly (not
 * even warn/error, which the root config allows). Log through `src/log`,
 * whose console sink is the single, commented exception.
 * TODO(lead-dev): move this rule to the root config so App.jsx, index.js and
 * any future code outside src/ are covered too.
 */
module.exports = {
  rules: {
    // Explicit (empty) options: a severity-only override would inherit the
    // root `allow: ['warn', 'error']`.
    'no-console': ['error', {}],
  },
};
