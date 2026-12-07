/**
 * App logger (PD-020). The ONLY place in app code allowed to touch `console`
 * (see mobile/src/.eslintrc.js). Everything else logs through `log`:
 *
 *   import { log, toErrorCode } from '../log';
 *   log.warn('eligibility_refused', { reasonCode, attemptId });
 *   try { ... } catch (e) { log.error('app_error', { errorCode: toErrorCode(e) }); }
 *
 * Records are validated by the domain logger (allow-listed schema, no free
 * text). Dev/test: strict, a bad call throws at call time. Field build:
 * non-strict, a bad call is dropped and replaced by `log_rejected`, and info
 * records are not written to logcat at all.
 */
import { createLogger, formatLogRecord, toErrorCode } from '@pakdraw/domain';

const LEVEL_RANK = { info: 0, warn: 1, error: 2 };

/**
 * @param {{ write?: (level: string, line: string) => void,
 *           strict?: boolean, minLevel?: 'info'|'warn'|'error',
 *           extraReasonCodes?: string[] }} [options]
 */
export function createAppLogger(options = {}) {
  const {
    write = consoleWrite,
    strict = __DEV__,
    minLevel = __DEV__ ? 'info' : 'warn',
    extraReasonCodes,
  } = options;
  const threshold = LEVEL_RANK[minLevel];
  return createLogger({
    strict,
    extraReasonCodes,
    sink: record => {
      if (LEVEL_RANK[record.level] >= threshold) {
        write(record.level, formatLogRecord(record));
      }
    },
  });
}

/* eslint-disable no-console -- the single sanctioned console sink (PD-020) */
function consoleWrite(level, line) {
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.info(line);
  }
}
/* eslint-enable no-console */

export const log = createAppLogger();
export { toErrorCode };
