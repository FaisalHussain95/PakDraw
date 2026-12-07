/**
 * PD-020 (review HIGH): global error paths. An uncaught exception or an
 * unhandled promise rejection may carry a value in its message or stack
 * (e.g. an ID typed into a failing parser). Both are logged ONLY as
 *
 *   app_error { errorCode: toErrorCode(e) }
 *
 * through the redacted logger. Message and stack are never read or printed.
 *
 * Dev (`__DEV__`): after logging, the previous ErrorUtils handler (RN's
 * ExceptionsManager) still runs, so RedBox/LogBox keep working. Unhandled
 * rejections are forwarded to that same handler as non-fatal, which is what
 * RN's own rejection tracker does.
 *
 * Field (`!__DEV__`): nothing is chained, so nothing but the redacted line
 * reaches logcat:
 *   - ErrorUtils handler: log only.
 *   - Rejection tracker (RN enables none in release): log only.
 *   - `RN$handleException` hook: ExceptionsManager.handleException checks it
 *     first, so React render errors (ReactFiberErrorDialog), which bypass
 *     ErrorUtils, are also reduced to app_error and not reported natively.
 *   - `silenceConsole()`: every console method becomes a no-op; only the
 *     logger sink keeps a private reference.
 *
 * Fatal errors (owner decision (a), dev and field): after logging,
 * `onFatal()` resets the app to the registration start screen (see
 * src/app/fatalReset.js, loop guard included). The ErrorUtils path calls it
 * when `isFatal`; render errors are caught by the root FatalBoundary, which
 * resets on its own, so RN$handleException only logs (no double count).
 * `onFatal` receives no argument: the error is never handed on or kept.
 *
 * Hot path: none. This runs once at startup (index.js) and adds nothing to
 * the registration path (PLAN §1 targets unchanged).
 */
import { log as defaultLogger, toErrorCode } from './index';
import { silenceConsole } from './consoleSink';

const INSTALLED = Symbol.for('pakdraw.globalErrorHandler');

function hermesTracker(host) {
  const hermes = host && host.HermesInternal;
  if (hermes && typeof hermes.enablePromiseRejectionTracker === 'function') {
    return { enable: options => hermes.enablePromiseRejectionTracker(options) };
  }
  return null;
}

/**
 * @param {object} [options] every dependency is injectable for tests
 * @param {{error: Function}} [options.logger] redacted app logger
 * @param {boolean} [options.dev] __DEV__
 * @param {object} [options.host] global object (ErrorUtils, HermesInternal,
 *        RN$handleException)
 * @param {{getGlobalHandler: Function, setGlobalHandler: Function}} [options.errorUtils]
 * @param {{enable: (options: object) => void} | null} [options.rejectionTracker]
 *        defaults to Hermes' enablePromiseRejectionTracker
 * @param {() => void} [options.silence] field only, defaults to silenceConsole
 * @param {() => void} [options.onFatal] fatal reset, called without the error
 * @returns {{ errors: boolean, rejections: boolean, exceptionsHook: boolean,
 *             consoleSilenced: boolean }}
 */
export function installGlobalErrorHandlers(options = {}) {
  const {
    logger = defaultLogger,
    dev = __DEV__,
    host = global,
    errorUtils = host.ErrorUtils,
    rejectionTracker = hermesTracker(host),
    silence = silenceConsole,
    onFatal = () => {},
  } = options;

  const report = error => {
    try {
      logger.error('app_error', { errorCode: toErrorCode(error) });
    } catch (e) {
      // Logging must never throw from a global handler.
    }
  };

  const installed = {
    errors: false,
    rejections: false,
    exceptionsHook: false,
    consoleSilenced: false,
  };

  let previous = null;
  if (errorUtils && typeof errorUtils.setGlobalHandler === 'function') {
    const current =
      typeof errorUtils.getGlobalHandler === 'function'
        ? errorUtils.getGlobalHandler()
        : null;
    if (current && current[INSTALLED]) {
      // Already installed (e.g. Fast Refresh re-ran index.js): keep the
      // original chain instead of chaining to ourselves.
      previous = current[INSTALLED].previous;
    } else {
      previous = typeof current === 'function' ? current : null;
      const handler = (error, isFatal) => {
        report(error);
        if (isFatal) {
          try {
            onFatal();
          } catch (e) {
            // A failing reset must not throw from the global handler.
          }
        }
        if (dev && previous) {
          previous(error, isFatal);
        }
      };
      handler[INSTALLED] = { previous };
      errorUtils.setGlobalHandler(handler);
    }
    installed.errors = true;
  }

  if (rejectionTracker && typeof rejectionTracker.enable === 'function') {
    rejectionTracker.enable({
      allRejections: true,
      onUnhandled: (id, rejection) => {
        report(rejection);
        if (dev && previous) {
          previous(rejection, false);
        }
      },
      onHandled: () => {},
    });
    installed.rejections = true;
  }

  if (!dev) {
    host.RN$handleException = error => {
      report(error);
      return true; // handled: ExceptionsManager reports nothing natively
    };
    installed.exceptionsHook = true;
    silence();
    installed.consoleSilenced = true;
  }

  return installed;
}
