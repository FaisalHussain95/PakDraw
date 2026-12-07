/**
 * PD-020: the ONLY module in app code allowed to touch `console` (root
 * .eslintrc.js override). It receives already-redacted `k=v` lines from the
 * domain logger and nothing else.
 *
 * Field build: `silenceConsole()` (called by install.js when !__DEV__) keeps
 * private references to the platform methods and replaces every `console`
 * method with a no-op, so a library or RN internal calling console.* cannot
 * write a value to logcat. Only `consoleWrite` (redacted lines) still writes.
 */

const METHODS = [
  'log',
  'info',
  'warn',
  'error',
  'debug',
  'trace',
  'table',
  'group',
  'groupCollapsed',
  'groupEnd',
  'dir',
  'dirxml',
  'assert',
  'count',
  'countReset',
  'time',
  'timeLog',
  'timeEnd',
];

/** Saved platform methods once silenced; null = write through `console`. */
let saved = null;

function noop() {}

function methodFor(level) {
  if (level === 'error') {
    return 'error';
  }
  return level === 'warn' ? 'warn' : 'info';
}

/** Writes one redacted line at the given level. */
export function consoleWrite(level, line) {
  const method = methodFor(level);
  if (saved) {
    saved[method](line);
  } else {
    console[method](line);
  }
}

/**
 * Field build only. Idempotent. `target` is injectable for tests.
 * RN's console.error reporter (ExceptionsManager) keeps the original in
 * `_errorOriginal`; that is the one we keep, so a redacted line is not also
 * re-reported as a soft exception.
 */
export function silenceConsole(target = console) {
  if (saved && saved.target === target) {
    return;
  }
  const keep = {
    target,
    info: target.info.bind(target),
    warn: target.warn.bind(target),
    error: (target._errorOriginal || target.error).bind(target),
  };
  for (const name of METHODS) {
    if (typeof target[name] === 'function') {
      target[name] = noop;
    }
  }
  if (typeof target._errorOriginal === 'function') {
    target._errorOriginal = noop;
  }
  // RN: stop console.error from being turned into an exception report.
  target.reportErrorsAsExceptions = false;
  saved = keep;
}

/** Test-only: forget saved methods (does not restore `console`). */
export function resetConsoleSinkForTests() {
  saved = null;
}
