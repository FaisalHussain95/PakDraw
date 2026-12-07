'use strict';

const {
  normalizeCardDate,
  isLeapYear,
  daysInMonth,
  isValidDate,
  compareDates,
  formatIsoDate,
  parseIsoDate,
  toDate,
} = require('../src');

describe('normalizeCardDate (PD-013)', () => {
  it.each([[undefined], [null], [19900703], [new Date(0)]])(
    'rejects non-string %p',
    input => {
      expect(normalizeCardDate(input)).toEqual({
        ok: false,
        reason: 'not_a_string',
      });
    },
  );

  it('returns frozen results and a plain {y,m,d} only (AC4)', () => {
    const r = normalizeCardDate('03.07.1990');
    expect(Object.isFrozen(r)).toBe(true);
    expect(Object.isFrozen(r.value)).toBe(true);
    expect(Object.keys(r.value).sort()).toEqual(['d', 'm', 'y']);
  });

  it('failure results carry a reason code only', () => {
    const r = normalizeCardDate('31.02.1990');
    expect(Object.keys(r).sort()).toEqual(['ok', 'reason']);
  });
});

describe('calendar helpers', () => {
  it('isLeapYear follows the Gregorian rules', () => {
    expect([1900, 2000, 2001, 2004, 2100, 2400].map(isLeapYear)).toEqual([
      false,
      true,
      false,
      true,
      false,
      true,
    ]);
  });

  it('daysInMonth', () => {
    expect(daysInMonth(2000, 2)).toBe(29);
    expect(daysInMonth(2001, 2)).toBe(28);
    expect(daysInMonth(2001, 4)).toBe(30);
    expect(daysInMonth(2001, 12)).toBe(31);
  });

  it('isValidDate rejects non-integers and bad shapes', () => {
    expect(isValidDate({ y: 2000, m: 2, d: 29 })).toBe(true);
    expect(isValidDate({ y: 2000, m: 2, d: 30 })).toBe(false);
    expect(isValidDate({ y: 2000, m: 1.5, d: 1 })).toBe(false);
    expect(isValidDate({ y: '2000', m: 1, d: 1 })).toBe(false);
    expect(isValidDate({ y: 0, m: 1, d: 1 })).toBe(false);
    expect(isValidDate(null)).toBe(false);
    expect(isValidDate('2000-01-01')).toBe(false);
  });

  it('compareDates orders by y, m, d', () => {
    const a = { y: 2000, m: 1, d: 31 };
    const b = { y: 2000, m: 2, d: 1 };
    expect(compareDates(a, b)).toBeLessThan(0);
    expect(compareDates(b, a)).toBeGreaterThan(0);
    expect(compareDates(a, { ...a })).toBe(0);
  });

  it('ISO round-trip (bridge format)', () => {
    expect(formatIsoDate({ y: 1990, m: 7, d: 3 })).toBe('1990-07-03');
    expect(parseIsoDate('1990-07-03')).toEqual({ y: 1990, m: 7, d: 3 });
    expect(parseIsoDate('1990-02-30')).toBeNull();
    expect(parseIsoDate('03.07.1990')).toBeNull();
    expect(parseIsoDate(19900703)).toBeNull();
  });

  it('toDate accepts {y,m,d} or ISO, else null', () => {
    expect(toDate({ y: 1990, m: 7, d: 3, extra: 1 })).toEqual({
      y: 1990,
      m: 7,
      d: 3,
    });
    expect(toDate('1990-07-03')).toEqual({ y: 1990, m: 7, d: 3 });
    expect(toDate({ y: 1990, m: 2, d: 31 })).toBeNull();
    expect(toDate(undefined)).toBeNull();
  });
});
