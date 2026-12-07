/**
 * PD-020 review (HIGH): global error handler and unhandled-rejection tracker.
 * All dependencies are injected; data is fictitious.
 */
import { installGlobalErrorHandlers } from '../src/log/globalHandlers';
import {
  consoleWrite,
  silenceConsole,
  resetConsoleSinkForTests,
} from '../src/log/consoleSink';

const ID_ERROR = () =>
  new Error('Parse failed for 99999-1234567-1 Fictitious Name 03.07.1990');

function fakeErrorUtils(initial = null) {
  let handler = initial;
  return {
    getGlobalHandler: () => handler,
    setGlobalHandler: h => {
      handler = h;
    },
  };
}

function fakeTracker() {
  const tracker = { options: null };
  tracker.enable = options => {
    tracker.options = options;
  };
  return tracker;
}

function setup({ dev, previous = jest.fn() } = {}) {
  const logger = { error: jest.fn() };
  const errorUtils = fakeErrorUtils(previous);
  const rejectionTracker = fakeTracker();
  const host = {};
  const silence = jest.fn();
  const installed = installGlobalErrorHandlers({
    logger,
    dev,
    host,
    errorUtils,
    rejectionTracker,
    silence,
  });
  return {
    logger,
    errorUtils,
    rejectionTracker,
    host,
    silence,
    previous,
    installed,
  };
}

const appError = errorCode => ['app_error', { errorCode }];

describe('installGlobalErrorHandlers (PD-020)', () => {
  it('dev: logs the code only, then chains the previous handler (RedBox)', () => {
    const { logger, errorUtils, previous, installed } = setup({ dev: true });
    const err = ID_ERROR();
    errorUtils.getGlobalHandler()(err, true);
    expect(logger.error.mock.calls).toEqual([appError('E_UNKNOWN')]);
    expect(previous).toHaveBeenCalledWith(err, true);
    expect(installed).toEqual({
      errors: true,
      rejections: true,
      exceptionsHook: false,
      consoleSilenced: false,
    });
  });

  it('dev: an unhandled rejection is logged then forwarded as non-fatal', () => {
    const { logger, rejectionTracker, previous } = setup({ dev: true });
    expect(rejectionTracker.options.allRejections).toBe(true);
    const err = Object.assign(ID_ERROR(), { code: 'E_OCR_FAILED' });
    rejectionTracker.options.onUnhandled(1, err);
    rejectionTracker.options.onHandled(1);
    expect(logger.error.mock.calls).toEqual([appError('E_OCR_FAILED')]);
    expect(previous).toHaveBeenCalledWith(err, false);
  });

  it('field: logs the code only and chains nothing', () => {
    const { logger, errorUtils, rejectionTracker, previous } = setup({
      dev: false,
    });
    errorUtils.getGlobalHandler()(ID_ERROR(), true);
    rejectionTracker.options.onUnhandled(2, '99999-1234567-1');
    rejectionTracker.options.onUnhandled(3, undefined);
    expect(logger.error.mock.calls).toEqual([
      appError('E_UNKNOWN'),
      appError('E_UNKNOWN'),
      appError('E_UNKNOWN'),
    ]);
    expect(previous).not.toHaveBeenCalled();
  });

  it('field: RN$handleException swallows React/ExceptionsManager errors', () => {
    const { logger, host, silence, installed } = setup({ dev: false });
    expect(installed.exceptionsHook).toBe(true);
    expect(host.RN$handleException(ID_ERROR(), false)).toBe(true);
    expect(logger.error.mock.calls).toEqual([appError('E_UNKNOWN')]);
    expect(silence).toHaveBeenCalledTimes(1);
    expect(installed.consoleSilenced).toBe(true);
  });

  it.each([[true], [false]])(
    'dev=%p: a fatal error logs, then resets via onFatal() with no argument',
    dev => {
      const onFatal = jest.fn();
      const previous = jest.fn();
      const logger = { error: jest.fn() };
      const errorUtils = fakeErrorUtils(previous);
      installGlobalErrorHandlers({
        logger,
        dev,
        host: {},
        errorUtils,
        rejectionTracker: null,
        silence: () => {},
        onFatal,
      });
      const handler = errorUtils.getGlobalHandler();
      handler(ID_ERROR(), false);
      expect(onFatal).not.toHaveBeenCalled();
      handler(ID_ERROR(), true);
      expect(onFatal).toHaveBeenCalledTimes(1);
      expect(onFatal.mock.calls[0]).toEqual([]);
      expect(logger.error.mock.calls).toEqual([
        appError('E_UNKNOWN'),
        appError('E_UNKNOWN'),
      ]);
      expect(logger.error.mock.invocationCallOrder[1]).toBeLessThan(
        onFatal.mock.invocationCallOrder[0],
      );
      // RedBox chaining only in dev.
      expect(previous).toHaveBeenCalledTimes(dev ? 2 : 0);
    },
  );

  it('a throwing onFatal never escapes the handler', () => {
    const errorUtils = fakeErrorUtils(null);
    installGlobalErrorHandlers({
      logger: { error: jest.fn() },
      dev: false,
      host: {},
      errorUtils,
      rejectionTracker: null,
      silence: () => {},
      onFatal() {
        throw new Error('reset failed');
      },
    });
    expect(() => errorUtils.getGlobalHandler()(ID_ERROR(), true)).not.toThrow();
  });

  it('field: render errors via RN$handleException are logged, not reset twice', () => {
    const onFatal = jest.fn();
    const host = {};
    const logger = { error: jest.fn() };
    installGlobalErrorHandlers({
      logger,
      dev: false,
      host,
      errorUtils: fakeErrorUtils(null),
      rejectionTracker: null,
      silence: () => {},
      onFatal,
    });
    const err = Object.assign(ID_ERROR(), { isComponentError: true });
    expect(host.RN$handleException(err, false)).toBe(true);
    expect(logger.error.mock.calls).toEqual([appError('E_UNKNOWN')]);
    // FatalBoundary owns the reset for render errors.
    expect(onFatal).not.toHaveBeenCalled();
  });

  it('never reads message or stack', () => {
    const { errorUtils } = setup({ dev: false });
    const err = {};
    for (const key of ['message', 'stack', 'toString', 'name']) {
      Object.defineProperty(err, key, {
        get() {
          throw new Error('read forbidden');
        },
      });
    }
    expect(() => errorUtils.getGlobalHandler()(err, true)).not.toThrow();
  });

  it('a throwing logger never escapes the handler', () => {
    const errorUtils = fakeErrorUtils(null);
    installGlobalErrorHandlers({
      logger: {
        error() {
          throw new Error('sink down');
        },
      },
      dev: false,
      host: {},
      errorUtils,
      rejectionTracker: null,
      silence: () => {},
    });
    expect(() => errorUtils.getGlobalHandler()(ID_ERROR(), true)).not.toThrow();
  });

  it('installing twice does not chain to itself', () => {
    const previous = jest.fn();
    const logger = { error: jest.fn() };
    const errorUtils = fakeErrorUtils(previous);
    const opts = {
      logger,
      dev: true,
      host: {},
      errorUtils,
      rejectionTracker: null,
    };
    installGlobalErrorHandlers(opts);
    installGlobalErrorHandlers(opts);
    errorUtils.getGlobalHandler()(ID_ERROR(), false);
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(previous).toHaveBeenCalledTimes(1);
  });

  it('defaults to Hermes enablePromiseRejectionTracker when present', () => {
    const enablePromiseRejectionTracker = jest.fn();
    const logger = { error: jest.fn() };
    const installed = installGlobalErrorHandlers({
      logger,
      dev: true,
      host: {
        HermesInternal: { enablePromiseRejectionTracker },
        ErrorUtils: fakeErrorUtils(null),
      },
    });
    expect(installed.rejections).toBe(true);
    const options = enablePromiseRejectionTracker.mock.calls[0][0];
    options.onUnhandled(1, ID_ERROR());
    expect(logger.error.mock.calls).toEqual([appError('E_UNKNOWN')]);
  });

  it('without ErrorUtils or a tracker it installs what it can', () => {
    expect(
      installGlobalErrorHandlers({
        logger: { error: jest.fn() },
        dev: true,
        host: {},
      }),
    ).toEqual({
      errors: false,
      rejections: false,
      exceptionsHook: false,
      consoleSilenced: false,
    });
  });
});

describe('consoleSink (PD-020)', () => {
  afterEach(() => resetConsoleSinkForTests());

  function fakeConsole() {
    const calls = [];
    const c = {};
    for (const m of ['log', 'info', 'warn', 'error', 'debug', 'trace']) {
      c[m] = (...args) => calls.push([m, ...args]);
    }
    return { c, calls };
  }

  it('field: silences every console method but keeps the sink writing', () => {
    const { c, calls } = fakeConsole();
    silenceConsole(c);
    c.log('99999-1234567-1');
    c.error('Fictitious Name');
    c.warn('x');
    c.debug('x');
    consoleWrite(
      'error',
      'level=error event=app_error seq=1 errorCode=E_UNKNOWN',
    );
    consoleWrite('warn', 'level=warn event=app_locked seq=2');
    consoleWrite('info', 'level=info event=app_started seq=3');
    expect(calls).toEqual([
      ['error', 'level=error event=app_error seq=1 errorCode=E_UNKNOWN'],
      ['warn', 'level=warn event=app_locked seq=2'],
      ['info', 'level=info event=app_started seq=3'],
    ]);
    expect(c.reportErrorsAsExceptions).toBe(false);
  });

  it("field: writes errors through RN's _errorOriginal, then silences it", () => {
    const { c, calls } = fakeConsole();
    const original = jest.fn();
    c._errorOriginal = original;
    silenceConsole(c);
    silenceConsole(c); // idempotent
    c._errorOriginal('99999-1234567-1');
    consoleWrite(
      'error',
      'level=error event=app_error seq=1 errorCode=E_UNKNOWN',
    );
    expect(original.mock.calls).toEqual([
      ['level=error event=app_error seq=1 errorCode=E_UNKNOWN'],
    ]);
    expect(calls).toEqual([]);
  });
});

describe('entry point wiring', () => {
  it('mobile/index.js imports the installer before anything else', () => {
    const fs = require('fs');
    const path = require('path');
    const source = fs.readFileSync(
      path.join(__dirname, '..', 'index.js'),
      'utf8',
    );
    const imports = source.match(/^import .*$/gm);
    expect(imports[0]).toBe("import './src/log/install';");
  });
});
