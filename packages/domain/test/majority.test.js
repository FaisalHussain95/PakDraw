'use strict';

const {
  checkMajority,
  logMajorityRefusal,
  createLogger,
  DEFAULT_MAJORITY_CONFIG,
  MAJORITY_REASONS,
} = require('../src');

// Fictitious dates only.
const config = (overrides = {}) => ({
  majorityAge: 16,
  referenceDateRule: 'event_day',
  leapDayRule: 'mar1',
  eventDay: { y: 2026, m: 12, d: 15 },
  registrationDay: { y: 2026, m: 12, d: 10 },
  ...overrides,
});

const check = (dateOfBirth, overrides) =>
  checkMajority({ ...config(overrides), dateOfBirth });

describe('checkMajority (PD-018)', () => {
  describe('AC1: exact boundary', () => {
    it('eligible on the exact N-th birthday, underage one day later', () => {
      expect(check({ y: 2010, m: 12, d: 15 }).status).toBe('eligible');
      expect(check({ y: 2010, m: 12, d: 16 }).status).toBe('underage');
      expect(check({ y: 2010, m: 12, d: 14 }).status).toBe('eligible');
    });

    it('works across month and year ends', () => {
      const r = { eventDay: { y: 2027, m: 1, d: 1 } };
      expect(check({ y: 2011, m: 1, d: 1 }, r).status).toBe('eligible');
      expect(check({ y: 2011, m: 1, d: 2 }, r).status).toBe('underage');
      expect(check({ y: 2010, m: 12, d: 31 }, r).status).toBe('eligible');
    });

    it.each([1, 16, 18, 21, 120])('honours majorityAge = %i', n => {
      const eventDay = { y: 2130, m: 6, d: 30 };
      const exact = { y: 2130 - n, m: 6, d: 30 };
      const dayAfter = { y: 2130 - n, m: 7, d: 1 };
      expect(check(exact, { majorityAge: n, eventDay }).status).toBe(
        'eligible',
      );
      expect(check(dayAfter, { majorityAge: n, eventDay }).status).toBe(
        'underage',
      );
    });

    it('accepts ISO strings (bridge format) for DOB and reference', () => {
      expect(check('2010-12-15', { eventDay: '2026-12-15' }).reasonCode).toBe(
        'of_age',
      );
      expect(check('2010-12-16', { eventDay: '2026-12-15' }).reasonCode).toBe(
        'under_majority_age',
      );
    });
  });

  describe('AC2: 29 Feb birthdays', () => {
    const dob = { y: 2008, m: 2, d: 29 };
    const at = (leapDayRule, d, m) => ({
      majorityAge: 18,
      leapDayRule,
      eventDay: { y: 2026, m, d },
    });

    it('mar1: underage on 28 Feb, eligible on 1 Mar (backlog example)', () => {
      expect(check(dob, at('mar1', 28, 2)).status).toBe('underage');
      expect(check(dob, at('mar1', 1, 3)).status).toBe('eligible');
    });

    it('feb28: eligible on 28 Feb, underage on 27 Feb', () => {
      expect(check(dob, at('feb28', 28, 2)).status).toBe('eligible');
      expect(check(dob, at('feb28', 27, 2)).status).toBe('underage');
    });

    it('in a leap target year both rules use 29 Feb', () => {
      // N = 16 from 2008 lands on 2024, a leap year (D-6 note).
      for (const leapDayRule of ['feb28', 'mar1']) {
        const o = { majorityAge: 16, leapDayRule };
        expect(
          check(dob, { ...o, eventDay: { y: 2024, m: 2, d: 28 } }).status,
        ).toBe('underage');
        expect(
          check(dob, { ...o, eventDay: { y: 2024, m: 2, d: 29 } }).status,
        ).toBe('eligible');
      }
    });

    it('century non-leap target year (2100) applies the rule', () => {
      const old = { y: 2000, m: 2, d: 29 };
      const o = { majorityAge: 100, leapDayRule: 'mar1' };
      expect(
        check(old, { ...o, eventDay: { y: 2100, m: 2, d: 28 } }).status,
      ).toBe('underage');
      expect(
        check(old, { ...o, eventDay: { y: 2100, m: 3, d: 1 } }).status,
      ).toBe('eligible');
    });
  });

  describe('AC3: configuration, no defaults applied', () => {
    it('event-creation defaults are 18 (D-29) / event_day / mar1 (D-6)', () => {
      expect(DEFAULT_MAJORITY_CONFIG).toEqual({
        majorityAge: 18,
        referenceDateRule: 'event_day',
        leapDayRule: 'mar1',
      });
      expect(Object.isFrozen(DEFAULT_MAJORITY_CONFIG)).toBe(true);
    });

    it.each(['majorityAge', 'referenceDateRule', 'leapDayRule'])(
      'fails closed with config_missing when %s is absent',
      key => {
        for (const absent of [undefined, null, '']) {
          const r = check({ y: 1990, m: 1, d: 1 }, { [key]: absent });
          expect(r).toEqual({
            status: 'blocked',
            reasonCode: 'config_missing',
            birthYear: null,
          });
        }
      },
    );

    it('fails closed with config_missing on missing params', () => {
      expect(checkMajority().reasonCode).toBe('config_missing');
      expect(checkMajority(null).reasonCode).toBe('config_missing');
      expect(checkMajority({ dateOfBirth: '1990-01-01' }).reasonCode).toBe(
        'config_missing',
      );
    });

    it.each([
      [{ majorityAge: 0 }],
      [{ majorityAge: 121 }],
      [{ majorityAge: 16.5 }],
      [{ majorityAge: '16' }],
      [{ referenceDateRule: 'today' }],
      [{ leapDayRule: 'feb29' }],
    ])('rejects invalid config %p', overrides => {
      expect(check({ y: 1990, m: 1, d: 1 }, overrides).reasonCode).toBe(
        'config_invalid',
      );
    });

    it('registration_day uses registrationDay, not eventDay', () => {
      // Turns 16 on 2026-12-12: after registrationDay (10), before eventDay (15).
      const dob = { y: 2010, m: 12, d: 12 };
      expect(check(dob).status).toBe('eligible');
      expect(check(dob, { referenceDateRule: 'registration_day' }).status).toBe(
        'underage',
      );
    });

    it('blocks when the selected reference date is missing or invalid', () => {
      const dob = { y: 1990, m: 1, d: 1 };
      expect(check(dob, { eventDay: undefined }).reasonCode).toBe(
        'reference_date_missing',
      );
      expect(
        check(dob, { eventDay: { y: 2026, m: 2, d: 30 } }).reasonCode,
      ).toBe('reference_date_missing');
      expect(
        check(dob, {
          referenceDateRule: 'registration_day',
          registrationDay: null,
        }).reasonCode,
      ).toBe('reference_date_missing');
    });
  });

  describe('DOB validation', () => {
    it.each([
      [undefined],
      [null],
      ['03.07.1990'],
      ['1990-02-30'],
      [{ y: 1990, m: 13, d: 1 }],
    ])('blocks invalid DOB %p', dob => {
      expect(check(dob)).toEqual({
        status: 'blocked',
        reasonCode: 'dob_invalid',
        birthYear: null,
      });
    });

    it('blocks a DOB after the reference date', () => {
      expect(check({ y: 2026, m: 12, d: 16 })).toEqual({
        status: 'blocked',
        reasonCode: 'dob_after_reference',
        birthYear: 2026,
      });
    });
  });

  describe('AC4: result shape', () => {
    it('returns { status, reasonCode, birthYear } only, frozen', () => {
      const dob = { y: 2010, m: 12, d: 15 };
      const r = check(dob);
      expect(r).toEqual({
        status: 'eligible',
        reasonCode: 'of_age',
        birthYear: 2010,
      });
      expect(Object.isFrozen(r)).toBe(true);
      const json = JSON.stringify(r);
      expect(json).not.toMatch(/"(m|d|dateOfBirth)"/);
      expect(json).not.toContain('12-15');
    });

    it('every reason code is a registered constant', () => {
      const codes = Object.values(MAJORITY_REASONS);
      for (const dob of [
        { y: 2010, m: 12, d: 15 },
        { y: 2012, m: 1, d: 1 },
      ]) {
        expect(codes).toContain(check(dob).reasonCode);
      }
    });
  });

  describe('AC5: refusal produces a redacted log entry', () => {
    const setup = () => {
      const records = [];
      const logger = createLogger({ sink: r => records.push(r) });
      return { records, logger };
    };

    it('logs underage with reason code and attempt id only', () => {
      const { records, logger } = setup();
      const outcome = check({ y: 2012, m: 3, d: 4 });
      expect(logMajorityRefusal(logger, outcome, { attemptId: 7 })).toBe(true);
      expect(records).toEqual([
        {
          level: 'warn',
          event: 'eligibility_refused',
          seq: 1,
          reasonCode: 'under_majority_age',
          attemptId: 7,
        },
      ]);
    });

    it('logs blocked outcomes (config_missing) with a ticket number', () => {
      const { records, logger } = setup();
      const outcome = check({ y: 2012, m: 3, d: 4 }, { majorityAge: null });
      logMajorityRefusal(logger, outcome, { ticketNumber: 'A01-0042' });
      expect(records[0].reasonCode).toBe('config_missing');
      expect(records[0].ticketNumber).toBe('A01-0042');
    });

    it('does not log eligible outcomes', () => {
      const { records, logger } = setup();
      expect(logMajorityRefusal(logger, check({ y: 1990, m: 1, d: 1 }))).toBe(
        false,
      );
      expect(logMajorityRefusal(logger, null)).toBe(false);
      expect(records).toEqual([]);
    });

    it('never carries the DOB or birth year into the log', () => {
      const { records, logger } = setup();
      logMajorityRefusal(logger, check({ y: 2012, m: 3, d: 4 }), {
        attemptId: 1,
      });
      expect(JSON.stringify(records)).not.toContain('2012');
    });
  });
});
