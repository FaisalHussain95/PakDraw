import { useCallback, useEffect, useRef } from 'react';

/**
 * PD-063 — Inactivity auto-lock while the app is in the foreground.
 *
 * PD-063 states no timeout, so this is one named constant (2 minutes,
 * security review M2) until the PO or lead-dev sets one.
 */
export const IDLE_LOCK_MS = 2 * 60 * 1000;

/**
 * Calls `onIdle` once after `timeoutMs` without activity while `active`.
 * Returns `touch()`: call it on every user action (key, tap, scroll) to
 * restart the count. It only re-arms a timer: no state, no re-render.
 * The count restarts whenever `active` turns on.
 */
export function useIdleLock(active, onIdle, timeoutMs = IDLE_LOCK_MS) {
  const timer = useRef(null);
  const on = useRef(active);
  const callback = useRef(onIdle);
  on.current = active;
  callback.current = onIdle;

  const touch = useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (on.current) {
      const t = setTimeout(() => {
        timer.current = null;
        if (on.current) {
          callback.current();
        }
      }, timeoutMs);
      // Node (Jest) only: a pending auto-lock must not keep the process
      // alive. RN timer ids are numbers and have no unref.
      if (t && typeof t.unref === 'function') {
        t.unref();
      }
      timer.current = t;
    }
  }, [timeoutMs]);

  useEffect(() => {
    touch();
    return () => {
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
    };
  }, [active, touch]);

  return touch;
}
