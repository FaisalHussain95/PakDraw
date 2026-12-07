/**
 * Fatal-error reset controller (PD-020, owner decision (a)).
 *
 * A fatal JS error (ErrorUtils isFatal, or a render error caught by the root
 * FatalBoundary) resets the app to the registration start screen by bumping
 * `generation`, which AppRoot uses as the key of the whole app tree: every
 * component, and so every piece of in-memory identity state, is unmounted
 * and dropped. Nothing is persisted.
 *
 * Loop guard: more than MAX_FATALS fatal errors within WINDOW_MS locks the
 * app on a static error screen (`locked`) instead of resetting again.
 *
 * The controller never receives or stores the error: only timestamps.
 * Snapshot shape is fixed: { generation, notice, locked }.
 */

export const MAX_FATALS = 3;
export const WINDOW_MS = 60000;

export function createFatalResetController(options = {}) {
  const {
    now = Date.now,
    maxFatals = MAX_FATALS,
    windowMs = WINDOW_MS,
  } = options;
  let timestamps = [];
  let snapshot = Object.freeze({ generation: 0, notice: false, locked: false });
  const listeners = new Set();

  const publish = next => {
    snapshot = Object.freeze(next);
    listeners.forEach(listener => listener());
  };

  /** Takes no argument on purpose: the error is never passed in or kept. */
  function reportFatal() {
    if (snapshot.locked) {
      return;
    }
    const t = now();
    timestamps = timestamps.filter(ts => t - ts < windowMs);
    timestamps.push(t);
    if (timestamps.length > maxFatals) {
      publish({ ...snapshot, notice: false, locked: true });
      return;
    }
    publish({
      generation: snapshot.generation + 1,
      notice: true,
      locked: false,
    });
  }

  function dismissNotice() {
    if (snapshot.notice) {
      publish({ ...snapshot, notice: false });
    }
  }

  return Object.freeze({
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    reportFatal,
    dismissNotice,
  });
}

/** App-wide instance, shared by AppRoot and the global error handler. */
export const fatalReset = createFatalResetController();
