'use strict';

const {
  createLogger,
  formatLogRecord,
  toErrorCode,
  LogSchemaError,
  LOG_EVENTS,
  LOG_FIELDS,
  DOMAIN_REASON_CODES,
  ERROR_CODES,
  toDurationMs,
  MAJORITY_REASONS,
  DEDUP_REASONS,
} = require('../src');

function setup(options = {}) {
  const records = [];
  const logger = createLogger({ sink: r => records.push(r), ...options });
  return { records, logger };
}

/** Fictitious PII-shaped values the logger must never accept (PD-020 AC1). */
const PII_SAMPLES = [
  '99999-1234567-1',
  '9999912345671',
  '\u06f9\u06f9\u06f9\u06f9\u06f9-\u06f1\u06f2\u06f3\u06f4\u06f5\u06f6\u06f7-\u06f1',
  '\u0669\u0669\u0669\u0669\u0669\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0661',
  '03.07.1990',
  '03/07/1990',
  '1990-07-03',
  'Fictitious Name',
  'FICTITIOUS',
  'ALI',
  'House 1 Street 2 Fictitious Town',
  'I<PAK999991234<5<<<<<<<<<<<<<<<',
  'E_99999123456',
];
const PII_NUMBERS = [9999912345671, 19900703, 3071990];

describe('createLogger (PD-020)', () => {
  it('requires a sink and validates extra reason codes', () => {
    expect(() => createLogger()).toThrow(TypeError);
    expect(() => createLogger({ sink: 1 })).toThrow(TypeError);
    expect(() =>
      createLogger({ sink() {}, extraReasonCodes: ['Free Text'] }),
    ).toThrow(TypeError);
    expect(() =>
      createLogger({ sink() {}, extraReasonCodes: ['code_99999'] }),
    ).toThrow(TypeError);
  });

  describe('AC1: allow-listed schema', () => {
    it('emits a frozen record with level, event, seq and fields in fixed order', () => {
      const { records, logger } = setup();
      logger.info('lookup_completed', {
        lookupMs: 12,
        hmacMs: 30,
        reasonCode: 'invalid_id',
        ticketNumber: 'A01-0042',
        deviceCode: 'A01',
        count: 3,
      });
      logger.warn('app_locked');
      expect(records).toEqual([
        {
          level: 'info',
          event: 'lookup_completed',
          seq: 1,
          reasonCode: 'invalid_id',
          ticketNumber: 'A01-0042',
          deviceCode: 'A01',
          count: 3,
          hmacMs: 30,
          lookupMs: 12,
        },
        { level: 'warn', event: 'app_locked', seq: 2 },
      ]);
      expect(Object.keys(records[0])).toEqual([
        'level',
        'event',
        'seq',
        'reasonCode',
        'ticketNumber',
        'deviceCode',
        'count',
        'hmacMs',
        'lookupMs',
      ]);
      expect(records.every(Object.isFrozen)).toBe(true);
    });

    it('adds no timestamp (the platform sink does)', () => {
      const { records, logger } = setup();
      logger.info('app_started');
      expect(Object.keys(records[0])).toEqual(['level', 'event', 'seq']);
    });

    it('accepts every field shape at its bounds', () => {
      const { records, logger } = setup();
      logger.error('scanner_error', { errorCode: 'E_KEYSTORE' });
      logger.info('registration_saved', {
        ticketNumber: 999999,
        attemptId: 0,
        count: 1000000,
        durationMs: 600000,
        detectMs: 0,
        captureMs: 1,
        ocrMs: 2,
        parseMs: 3,
      });
      logger.info('registration_saved', { ticketNumber: '0042' });
      logger.info('registration_saved', { ticketNumber: 'AB1-12345' });
      expect(records).toHaveLength(4);
    });

    it('all domain reason codes are accepted', () => {
      const { records, logger } = setup();
      for (const reasonCode of DOMAIN_REASON_CODES) {
        logger.warn('id_rejected', { reasonCode });
      }
      expect(records).toHaveLength(DOMAIN_REASON_CODES.length);
      expect(DOMAIN_REASON_CODES).toEqual(
        expect.arrayContaining([
          ...Object.values(MAJORITY_REASONS),
          ...Object.values(DEDUP_REASONS),
        ]),
      );
    });

    it('extraReasonCodes extend the closed set', () => {
      const { records, logger } = setup({ extraReasonCodes: ['pin_wrong'] });
      logger.warn('app_locked', { reasonCode: 'pin_wrong' });
      expect(records[0].reasonCode).toBe('pin_wrong');
      expect(() =>
        setup().logger.warn('app_locked', { reasonCode: 'pin_wrong' }),
      ).toThrow(LogSchemaError);
    });
  });

  describe('AC1: free text rejected at call time (strict, dev/test)', () => {
    const expectViolation = (fn, violation, field = null) => {
      let thrown;
      try {
        fn();
      } catch (e) {
        thrown = e;
      }
      expect(thrown).toBeInstanceOf(LogSchemaError);
      expect(thrown.violation).toBe(violation);
      expect(thrown.field).toBe(field);
      return thrown;
    };

    it('unknown level or event', () => {
      const { logger } = setup();
      expectViolation(() => logger.info('Fictitious Name'), 'unknown_event');
      expectViolation(() => logger.info(undefined), 'unknown_event');
      const { logger: l2 } = setup();
      expect(Object.keys(l2).sort()).toEqual(['error', 'info', 'warn']);
    });

    it('unknown field: the key is not echoed', () => {
      const { records, logger } = setup();
      for (const key of ['name', 'message', 'identityNumber', 'dob', 'ref']) {
        const e = expectViolation(
          () => logger.info('scan_result', { [key]: 'x' }),
          'unknown_field',
        );
        expect(e.message).not.toContain(key);
      }
      expect(records).toEqual([]);
    });

    it.each(LOG_FIELDS.map(f => [f]))(
      'field %s rejects every PII-shaped value and never echoes it',
      field => {
        const { records, logger } = setup();
        for (const value of [...PII_SAMPLES, ...PII_NUMBERS]) {
          const e = expectViolation(
            () => logger.info('scan_result', { [field]: value }),
            'invalid_value',
            field,
          );
          expect(e.message).not.toContain(String(value));
        }
        expect(records).toEqual([]);
      },
    );

    it.each([
      ['reasonCode', 'free text'],
      ['reasonCode', 'OF_AGE'],
      ['errorCode', 'E_'],
      ['errorCode', 'e_lower'],
      // Well-formed but unregistered: the set is closed (ADR-0001 A1).
      ['errorCode', 'E_KEYSTORE_2'],
      ['errorCode', 'E_NOT_CANONICAL'],
      ['errorCode', 'E_FICTITIOUS_NAME'],
      ['errorCode', 'E_ALI'],
      ['ticketNumber', -1],
      ['ticketNumber', 1000000],
      ['ticketNumber', 1.5],
      ['ticketNumber', '1234567'],
      ['ticketNumber', 'A01-'],
      ['ticketNumber', 'AB123-123456'],
      ['deviceCode', 'A'],
      ['deviceCode', 'a01'],
      ['deviceCode', 'A0001'],
      ['attemptId', 1000000],
      ['attemptId', '7'],
      ['count', -1],
      ['count', 1000001],
      ['durationMs', -0.1],
      ['durationMs', -1],
      ['durationMs', 12.5],
      ['lookupMs', 0.1],
      ['hmacMs', 1e-9],
      ['durationMs', 600001],
      ['durationMs', NaN],
      ['durationMs', Infinity],
      ['durationMs', '10'],
      ['lookupMs', null],
      ['hmacMs', undefined],
      ['count', { valueOf: () => 1 }],
      ['reasonCode', ['of_age']],
    ])('%s rejects %p', (field, value) => {
      expectViolation(
        () => setup().logger.info('scan_result', { [field]: value }),
        'invalid_value',
        field,
      );
    });

    it.each([
      ['a string', 'Fictitious Name'],
      ['an array', ['of_age']],
      ['an Error', new Error('99999-1234567-1')],
      ['a class instance', new (class Fields {})()],
      ['null', null],
      ['a number', 9999912345671],
    ])('fields as %s -> invalid_fields', (_l, fields) => {
      expectViolation(
        () => setup().logger.info('scan_result', fields),
        'invalid_fields',
      );
    });

    it('symbol keys are refused', () => {
      expectViolation(
        () => setup().logger.info('scan_result', { [Symbol('name')]: 'x' }),
        'unknown_field',
      );
    });

    it('a getter is read once: it cannot pass validation then leak', () => {
      const { records, logger } = setup();
      let reads = 0;
      const fields = {
        get count() {
          reads += 1;
          return reads === 1 ? 1 : '99999-1234567-1';
        },
      };
      logger.info('scan_result', fields);
      expect(records[0].count).toBe(1);
      expect(reads).toBe(1);
    });

    it('a throwing getter becomes invalid_fields, its error is not rethrown', () => {
      const fields = {
        get count() {
          throw new Error('99999-1234567-1');
        },
      };
      const e = expectViolation(
        () => setup().logger.info('scan_result', fields),
        'invalid_fields',
      );
      expect(e.message).not.toContain('99999');
    });

    it('Object.create(null) fields are accepted', () => {
      const { records, logger } = setup();
      const fields = Object.create(null);
      fields.count = 2;
      logger.info('scan_result', fields);
      expect(records[0].count).toBe(2);
    });
  });

  describe('non-strict (field build)', () => {
    it('drops the record and emits log_rejected with the violation only', () => {
      const { records, logger } = setup({ strict: false });
      logger.info('scan_result', { name: 'Fictitious Name' });
      logger.info('scan_result', { ticketNumber: '99999-1234567-1' });
      logger.info('Fictitious Name');
      logger.info('scan_result', { count: 1 });
      expect(records).toEqual([
        {
          level: 'warn',
          event: 'log_rejected',
          seq: 1,
          reasonCode: 'unknown_field',
        },
        {
          level: 'warn',
          event: 'log_rejected',
          seq: 2,
          reasonCode: 'invalid_value',
        },
        {
          level: 'warn',
          event: 'log_rejected',
          seq: 3,
          reasonCode: 'unknown_event',
        },
        { level: 'info', event: 'scan_result', seq: 4, count: 1 },
      ]);
      expect(JSON.stringify(records)).not.toMatch(/Fictitious|99999/);
    });
  });

  it('a throwing sink never breaks the caller', () => {
    const logger = createLogger({
      sink() {
        throw new Error('sink down');
      },
    });
    expect(() => logger.info('app_started')).not.toThrow();
  });

  it('declares log_rejected and app_error events', () => {
    expect(LOG_EVENTS).toEqual(
      expect.arrayContaining([
        'log_rejected',
        'app_error',
        'eligibility_refused',
      ]),
    );
  });
});

describe('formatLogRecord', () => {
  it('formats one k=v line in fixed order', () => {
    const { records, logger } = setup();
    logger.warn('duplicate_found', {
      lookupMs: 4,
      ticketNumber: 'A01-0042',
      deviceCode: 'A02',
    });
    expect(formatLogRecord(records[0])).toBe(
      'level=warn event=duplicate_found seq=1 ticketNumber=A01-0042 deviceCode=A02 lookupMs=4',
    );
  });

  it('ignores keys outside the allow-list', () => {
    expect(
      formatLogRecord({
        level: 'info',
        event: 'app_started',
        seq: 1,
        name: 'x',
      }),
    ).toBe('level=info event=app_started seq=1');
  });
});

describe('toErrorCode', () => {
  it.each([
    [{ code: 'E_KEYSTORE' }, 'E_KEYSTORE'],
    [
      Object.assign(new Error('99999-1234567-1'), { code: 'E_INVALID_ID' }),
      'E_INVALID_ID',
    ],
    // Retired by ADR-0001 A1, and any unregistered well-formed code.
    [{ code: 'E_NOT_CANONICAL' }, 'E_UNKNOWN'],
    [{ code: 'E_SOMETHING_NEW' }, 'E_UNKNOWN'],
    [new Error('99999-1234567-1'), 'E_UNKNOWN'],
    [{ code: 'E_99999123' }, 'E_UNKNOWN'],
    [{ code: 'free text' }, 'E_UNKNOWN'],
    [{ code: 42 }, 'E_UNKNOWN'],
    ['E_STRING_THROWN', 'E_UNKNOWN'],
    [null, 'E_UNKNOWN'],
    [undefined, 'E_UNKNOWN'],
  ])('%p -> %s', (err, expected) => {
    expect(toErrorCode(err)).toBe(expected);
  });

  it('a throwing code getter gives E_UNKNOWN and is not rethrown', () => {
    const err = {
      get code() {
        throw new Error('99999-1234567-1');
      },
    };
    expect(toErrorCode(err)).toBe('E_UNKNOWN');
  });

  it('every registered code passes through and is loggable', () => {
    const { records, logger } = setup();
    expect(ERROR_CODES).toEqual(
      expect.arrayContaining([
        'E_INVALID_ARGUMENT',
        'E_INVALID_ID',
        'E_NO_EVENT_KEY',
        'E_KEYSTORE',
        'E_CAMERA_PERMISSION',
        'E_CAMERA_UNAVAILABLE',
        'E_SESSION_NOT_FOUND',
        'E_SESSION_BUSY',
        'E_CAPTURE_FAILED',
        'E_OCR_FAILED',
        'E_INTERNAL',
        'E_UNKNOWN',
        'E_PIN_FORMAT',
        'E_PIN_REUSED',
        'E_PIN_LOCKED',
        'E_AUTH_REQUIRED',
        'E_PINS_PENDING',
        'E_DEVICE_NOT_SECURE',
        'E_DEVICE_LOCKED',
        'E_EVENT_NOT_FOUND',
        'E_KEY_INVALIDATED',
        'E_STORE_UNAVAILABLE',
        'E_STORE_INVALID_VALUE',
        'E_STORE_DUPLICATE',
        'E_REF_NOT_ISSUED',
        'E_LOOKUP_LOCKED',
        'E_EVENT_EXISTS',
        'E_KEYSTORE_NOT_HARDWARE',
        'E_DEVICE_UNSUPPORTED',
        'E_EVENT_FINISHING',
      ]),
    );
    expect(ERROR_CODES).toHaveLength(30);
    expect(Object.isFrozen(ERROR_CODES)).toBe(true);
    for (const code of ERROR_CODES) {
      expect(toErrorCode({ code })).toBe(code);
      logger.error('scanner_error', { errorCode: code });
    }
    expect(records).toHaveLength(ERROR_CODES.length);
  });

  it('its output is always accepted by the logger', () => {
    const { records, logger } = setup();
    logger.error('app_error', { errorCode: toErrorCode(new Error('boom')) });
    expect(records[0].errorCode).toBe('E_UNKNOWN');
  });
});

describe('toDurationMs', () => {
  it.each([
    [0, 0],
    [12.4, 12],
    [12.5, 13],
    [0.2, 0],
    [600000, 600000],
    [600000.4, 600000],
    [900000, 600000],
  ])('%p -> %p', (ms, expected) => {
    expect(toDurationMs(ms)).toBe(expected);
  });

  it.each([[-1], [-0.1], [NaN], [Infinity], ['12'], [null], [undefined]])(
    '%p -> undefined (strict logger then rejects it)',
    ms => {
      expect(toDurationMs(ms)).toBeUndefined();
      expect(() =>
        setup().logger.info('lookup_completed', { lookupMs: toDurationMs(ms) }),
      ).toThrow(LogSchemaError);
    },
  );

  it('rounded values are accepted by the logger', () => {
    const { records, logger } = setup();
    logger.info('lookup_completed', { lookupMs: toDurationMs(3.7) });
    expect(records[0].lookupMs).toBe(4);
  });
});
