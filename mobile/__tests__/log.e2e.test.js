/**
 * PD-020 AC4 input: REAL logger output, console NOT mocked.
 *
 * Every line below goes through the real `log` singleton and the real
 * console sink to Jest's console, so a CI run that captures test output
 * (the PII gate) sees real lines. The spies are pass-through (no
 * mockImplementation): they only let this test assert on what was written.
 *
 * All data is fictitious (IDs start with 99999-, invented name).
 */
import {
  checkMajority,
  createDuplicateChecker,
  createMemoryReferenceIndex,
  logMajorityRefusal,
  HMAC_MESSAGE_PREFIX,
} from '@pakdraw/domain';
import { log, toDurationMs } from '../src/log';
import { installGlobalErrorHandlers } from '../src/log/globalHandlers';

const { createHmac } = require('crypto');
// The rejection tracker RN uses when Promise is not Hermes' (and that Hermes
// embeds): a real unhandled rejection, not a simulated callback.
const PolyPromise = require('promise/setimmediate/es6-extensions');
const rejectionTracking = require('promise/setimmediate/rejection-tracking');

const EVENT = 'event-fictitious-1';
const ADULT_ID = '99999-1234567-1';
const MINOR_ID = '99999-7654321-3';
const NAME = 'Fictitious Name';
const ADULT_DOB = '1990-07-03';
const MINOR_DOB = '2015-01-01';
const EVENT_DAY = '2026-12-07';

/** Test stand-in for native PakScanner.hmacReference(...).then(r => r.ref). */
async function fakeHmacProvider(eventId, idInput) {
  const digits = idInput.replace(/[^0-9]/g, '');
  if (digits.length !== 13) {
    throw Object.assign(new Error('E_INVALID_ID'), { code: 'E_INVALID_ID' });
  }
  return createHmac('sha256', `fictitious-test-key|${eventId}`)
    .update(HMAC_MESSAGE_PREFIX + idInput)
    .digest('base64url');
}

const checker = createDuplicateChecker({
  hmacProvider: fakeHmacProvider,
  index: createMemoryReferenceIndex(),
});

let nextTicket = 1;

/** What the registration screens do, minus the UI. */
async function register({ idInput, dateOfBirth, attemptId }) {
  const t0 = Date.now();
  const lookup = await checker.lookupById(EVENT, idInput);
  const lookupMs = toDurationMs(Date.now() - t0);
  log.info('lookup_completed', { attemptId, lookupMs });
  if (lookup.status === 'duplicate') {
    log.warn('duplicate_found', {
      attemptId,
      ticketNumber: lookup.match.ticketNumber,
      deviceCode: lookup.match.originDevice,
    });
    return 'duplicate';
  }
  const majority = checkMajority({
    dateOfBirth,
    majorityAge: 16,
    referenceDateRule: 'event_day',
    leapDayRule: 'mar1',
    eventDay: EVENT_DAY,
  });
  if (logMajorityRefusal(log, majority, { attemptId })) {
    return 'refused';
  }
  const ticketNumber = `A01-${String(nextTicket++).padStart(4, '0')}`;
  const saved = await checker.registerRef(EVENT, lookup.ref, {
    ticketNumber,
    originDevice: 'A01',
  });
  log.info('registration_saved', {
    attemptId,
    ticketNumber,
    deviceCode: 'A01',
  });
  return saved.status;
}

/** PD-020 AC2 patterns, kept local so this test stands alone. */
const PII_PATTERNS = [
  /[0-9٠-٩۰-۹]{5}\D?[0-9٠-٩۰-۹]{7}\D?[0-9٠-٩۰-۹]/,
  /\b\d{4}-\d{2}-\d{2}\b/,
  /\b\d{1,2}[./-]\d{1,2}[./-]\d{4}\b/,
  /[A-Z0-9<]{30}/,
  /Fictitious/i,
  /99999/,
];

describe('PD-020 real logger output (console unmocked)', () => {
  let spies;
  let errorUtils;
  const lines = () =>
    spies.flatMap(s => s.mock.calls.map(args => args.join(' ')));

  beforeAll(() => {
    spies = ['info', 'warn', 'error', 'log', 'debug'].map(m =>
      jest.spyOn(console, m),
    );
    let handler = null;
    errorUtils = {
      getGlobalHandler: () => handler,
      setGlobalHandler: h => {
        handler = h;
      },
    };
    // Field-build behaviour (no chaining). Console silencing is left out so
    // the lines reach Jest's real console.
    installGlobalErrorHandlers({
      dev: false,
      host: {},
      errorUtils,
      rejectionTracker: rejectionTracking,
      silence: () => {},
    });
  });

  afterAll(() => {
    rejectionTracking.disable();
    spies.forEach(s => s.mockRestore());
  });

  it('success, duplicate and under-age refusal', async () => {
    expect(
      await register({
        idInput: ADULT_ID,
        dateOfBirth: ADULT_DOB,
        attemptId: 1,
      }),
    ).toBe('registered');
    expect(
      await register({
        idInput: ADULT_ID,
        dateOfBirth: ADULT_DOB,
        attemptId: 2,
      }),
    ).toBe('duplicate');
    expect(
      await register({
        idInput: MINOR_ID,
        dateOfBirth: MINOR_DOB,
        attemptId: 3,
      }),
    ).toBe('refused');
  });

  it('an uncaught error carrying an ID and a name logs its code only', () => {
    const handler = errorUtils.getGlobalHandler();
    handler(
      new Error('Parse failed for 99999-1234567-1 Fictitious Name'),
      true,
    );
    handler(
      Object.assign(new Error('Keystore failed for 99999-1234567-1'), {
        code: 'E_KEYSTORE',
      }),
      false,
    );
  });

  it('an unhandled rejection carrying an ID logs its code only', async () => {
    // TypeError: the tracker reports it after ~100 ms (2 s for plain Error).
    PolyPromise.reject(
      new TypeError('No match for 99999-7654321-3, 03.07.1990'),
    );
    await new Promise(resolve => setTimeout(resolve, 300));
  });

  it('wrote the expected redacted lines and nothing PII-shaped', () => {
    const written = lines().map(l => l.replace(/ seq=\d+/, ''));
    expect(written).toEqual(
      expect.arrayContaining([
        expect.stringMatching(
          /^level=info event=lookup_completed attemptId=1 lookupMs=\d+$/,
        ),
        'level=info event=registration_saved ticketNumber=A01-0001 deviceCode=A01 attemptId=1',
        'level=warn event=duplicate_found ticketNumber=A01-0001 deviceCode=A01 attemptId=2',
        'level=warn event=eligibility_refused reasonCode=under_majority_age attemptId=3',
        'level=error event=app_error errorCode=E_UNKNOWN',
        'level=error event=app_error errorCode=E_KEYSTORE',
      ]),
    );
    // Uncaught error (E_UNKNOWN) + rejection (E_UNKNOWN) + keystore.
    expect(written.filter(l => l.includes('event=app_error'))).toHaveLength(3);
    // 3 lookups + saved + duplicate + refusal + 3 app_error.
    expect(written).toHaveLength(9);
    for (const line of written) {
      for (const pattern of PII_PATTERNS) {
        expect(line).not.toMatch(pattern);
      }
      expect(line).not.toContain(NAME);
      expect(line).not.toContain(ADULT_ID);
    }
  });
});
