'use strict';

/**
 * PD-083 — event creation defaults and validation, in the PakEvent
 * createEvent config shape (ADR-0001 A4 §11.2). Fictitious names only.
 */
const {
  defaultEventConfig,
  validateEventConfig,
  EVENT_CONFIG_ERRORS: E,
  EVENT_NAME_MAX_LENGTH,
  SUPERVISOR_CONTACT_MAX_LENGTH,
  EVENT_CAP,
  EVENT_DISPLAY,
  MIN_MAJORITY_AGE,
  MAX_MAJORITY_AGE,
  DEFAULT_MAJORITY_CONFIG,
} = require('../src');

const TODAY = { y: 2026, m: 12, d: 8 };
const ch = code => String.fromCharCode(code);
const valid = (overrides = {}) => ({
  name: 'Test Event',
  eventDate: '2026-12-08',
  minAge: 18,
  cap: 1,
  display: EVENT_DISPLAY.TICKET,
  supervisorContact: null,
  ...overrides,
});
const errorsOf = overrides => validateEventConfig(valid(overrides)).errors;

describe('defaultEventConfig', () => {
  it('A4 shape: empty name, today, 18 (D-29), cap 1 (D-28), ticket only, no contact', () => {
    const d = defaultEventConfig(TODAY);
    expect(d).toEqual({
      name: '',
      eventDate: '2026-12-08',
      minAge: 18,
      cap: 1,
      display: 'ticket',
      supervisorContact: null,
    });
    expect(d.minAge).toBe(DEFAULT_MAJORITY_CONFIG.majorityAge);
    expect(Object.isFrozen(d)).toBe(true);
  });

  it('has no expired-card setting (D-36)', () => {
    expect(Object.keys(defaultEventConfig(TODAY))).not.toContain(
      'acceptExpired',
    );
  });
});

describe('validateEventConfig', () => {
  it('accepts a valid config and returns exactly the createEvent shape', () => {
    const r = validateEventConfig(
      valid({ name: '  Test Event  ', supervisorContact: '  Desk 2 ' }),
    );
    expect(r.ok).toBe(true);
    expect(r.errors).toEqual([]);
    expect(r.config).toEqual({
      name: 'Test Event',
      eventDate: '2026-12-08',
      minAge: 18,
      cap: 1,
      display: 'ticket',
      supervisorContact: 'Desk 2',
    });
    expect(Object.isFrozen(r.config)).toBe(true);
  });

  it('the defaults plus a name are valid', () => {
    const r = validateEventConfig({ ...defaultEventConfig(TODAY), name: 'X' });
    expect(r.ok).toBe(true);
  });

  describe('name', () => {
    it.each([[''], ['   '], ['\t \n'], [undefined], [null], [42]])(
      'required: %p',
      name => {
        expect(errorsOf({ name })).toEqual([E.NAME_REQUIRED]);
      },
    );

    it(`max ${EVENT_NAME_MAX_LENGTH} characters after trimming`, () => {
      const max = 'a'.repeat(EVENT_NAME_MAX_LENGTH);
      expect(validateEventConfig(valid({ name: ` ${max} ` })).ok).toBe(true);
      expect(errorsOf({ name: `${max}b` })).toEqual([E.NAME_TOO_LONG]);
    });

    it('counts Urdu letters once each (code points)', () => {
      const urdu = 'ق'.repeat(EVENT_NAME_MAX_LENGTH);
      expect(validateEventConfig(valid({ name: urdu })).ok).toBe(true);
      expect(errorsOf({ name: `${urdu}ق` })).toEqual([E.NAME_TOO_LONG]);
    });

    it.each([
      ['newline', 0x0a],
      ['tab', 0x09],
      ['NUL', 0x00],
      ['C1 control', 0x85],
      ['ZWSP', 0x200b],
      ['LRM', 0x200e],
      ['RLM', 0x200f],
      ['Arabic letter mark', 0x061c],
      ['line separator', 0x2028],
      ['RLO', 0x202e],
      ['LRI', 0x2066],
      ['PDI', 0x2069],
      ['BOM / ZWNBSP', 0xfeff],
      ['interlinear anchor', 0xfff9],
      ['interlinear separator', 0xfffa],
      ['interlinear terminator', 0xfffb],
    ])('rejects %s', (_, code) => {
      expect(errorsOf({ name: `ab${ch(code)}cd` })).toEqual([E.NAME_INVALID]);
    });

    it('keeps ZWNJ and ZWJ (Urdu shaping)', () => {
      for (const code of [0x200c, 0x200d]) {
        expect(validateEventConfig(valid({ name: `ab${ch(code)}cd` })).ok).toBe(
          true,
        );
      }
    });
  });

  describe('eventDate', () => {
    it.each([
      ['2026-02-29'],
      ['2026-13-01'],
      ['2026-02-30'],
      ['08/12/2026'],
      [null],
      [undefined],
    ])('invalid: %j', eventDate => {
      expect(errorsOf({ eventDate })).toEqual([E.DATE_INVALID]);
    });

    it("normalizes {y,m,d} to 'YYYY-MM-DD'", () => {
      expect(
        validateEventConfig(valid({ eventDate: { y: 2028, m: 2, d: 29 } }))
          .config.eventDate,
      ).toBe('2028-02-29');
    });
  });

  describe('minAge', () => {
    it('accepts the domain bounds', () => {
      expect(validateEventConfig(valid({ minAge: MIN_MAJORITY_AGE })).ok).toBe(
        true,
      );
      expect(validateEventConfig(valid({ minAge: MAX_MAJORITY_AGE })).ok).toBe(
        true,
      );
    });

    it.each([
      [MIN_MAJORITY_AGE - 1],
      [MAX_MAJORITY_AGE + 1],
      [18.5],
      ['18'],
      [NaN],
      [undefined],
    ])('rejects %p', minAge => {
      expect(errorsOf({ minAge })).toEqual([E.MIN_AGE_INVALID]);
    });
  });

  describe('cap (D-28)', () => {
    it('must be 1; absent means 1', () => {
      expect(EVENT_CAP).toBe(1);
      const { cap, ...rest } = valid();
      expect(cap).toBe(1);
      expect(validateEventConfig(rest).config.cap).toBe(1);
      for (const bad of [0, 2, '1', null]) {
        expect(errorsOf({ cap: bad })).toEqual([E.CAP_INVALID]);
      }
    });
  });

  describe('display', () => {
    it("accepts 'ticket' | 'ticket_name'; absent means ticket only (PD-083 AC2)", () => {
      expect(
        validateEventConfig(valid({ display: 'ticket_name' })).config.display,
      ).toBe('ticket_name');
      const { display, ...rest } = valid();
      expect(display).toBe('ticket');
      expect(validateEventConfig(rest).config.display).toBe('ticket');
    });

    it.each([['ticket_only'], ['names'], [''], [true], [null]])(
      'rejects %p',
      d => {
        expect(errorsOf({ display: d })).toEqual([E.DISPLAY_INVALID]);
      },
    );
  });

  describe('supervisorContact', () => {
    it('optional: absent, null or blank -> null', () => {
      const { supervisorContact, ...rest } = valid();
      expect(supervisorContact).toBeNull();
      expect(validateEventConfig(rest).config.supervisorContact).toBeNull();
      expect(
        validateEventConfig(valid({ supervisorContact: '   ' })).config
          .supervisorContact,
      ).toBeNull();
    });

    it('rejects too long, non-string and control characters', () => {
      for (const bad of [
        'x'.repeat(SUPERVISOR_CONTACT_MAX_LENGTH + 1),
        42,
        `a${ch(0x202e)}b`,
      ]) {
        expect(errorsOf({ supervisorContact: bad })).toEqual([
          E.CONTACT_INVALID,
        ]);
      }
    });
  });

  it('rejects unknown fields, e.g. an expired-card flag (D-36)', () => {
    expect(errorsOf({ acceptExpired: true })).toEqual([E.UNKNOWN_FIELD]);
  });

  it('rejects a non-object input', () => {
    for (const bad of [null, undefined, 'x', [], 3]) {
      expect(validateEventConfig(bad)).toEqual({
        ok: false,
        errors: [E.INPUT_INVALID],
        config: null,
      });
    }
  });

  it('reports every error, as codes only (never the value)', () => {
    const r = validateEventConfig({
      name: '',
      eventDate: null,
      minAge: 0,
      cap: 2,
      display: 'x',
      supervisorContact: 7,
    });
    expect(r.ok).toBe(false);
    expect(r.errors).toEqual([
      E.NAME_REQUIRED,
      E.DATE_INVALID,
      E.MIN_AGE_INVALID,
      E.CAP_INVALID,
      E.DISPLAY_INVALID,
      E.CONTACT_INVALID,
    ]);
    for (const code of r.errors) {
      expect(code).toMatch(/^[a-z_]+$/);
    }
  });
});
