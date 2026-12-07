'use strict';

/* global performance */

const {
  createDuplicateChecker,
  createMemoryReferenceIndex,
  isHmacRef,
  HMAC_REF_PATTERN,
} = require('../src');
const { createFakeHmacProvider } = require('./helpers/fakeHmacProvider');

// Fictitious IDs only (D-7).
const ID = '99999-1234567-1';
const ID_NO_DASH = '9999912345671';
const ID_URDU =
  '\u06f9\u06f9\u06f9\u06f9\u06f9-\u06f1\u06f2\u06f3\u06f4\u06f5\u06f6\u06f7-\u06f1';
const ID_ARABIC_EN_DASH =
  '\u0669\u0669\u0669\u0669\u0669\u2013\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u2013\u0661';
const RECORD = { ticketNumber: 'A01-0001', originDevice: 'A01' };

/** Records every argument the checker passes to the index. */
function spyIndex(inner = createMemoryReferenceIndex()) {
  const calls = [];
  return {
    calls,
    inner,
    get: (...args) => {
      calls.push(['get', ...args]);
      return inner.get(...args);
    },
    insertIfAbsent: (...args) => {
      calls.push(['insertIfAbsent', ...args]);
      return inner.insertIfAbsent(...args);
    },
  };
}

function setup() {
  const hmacProvider = createFakeHmacProvider();
  const index = spyIndex();
  const checker = createDuplicateChecker({ hmacProvider, index });
  return { hmacProvider, index, checker };
}

/** 13 digits in any accepted script, with or without separators. */
const ID_LIKE =
  /[0-9\u0660-\u0669\u06f0-\u06f9]{5}\D?[0-9\u0660-\u0669\u06f0-\u06f9]{7}\D?[0-9\u0660-\u0669\u06f0-\u06f9]/;

describe('createDuplicateChecker (PD-019)', () => {
  it('requires an hmacProvider and an index', () => {
    const index = createMemoryReferenceIndex();
    const hmacProvider = createFakeHmacProvider();
    expect(() => createDuplicateChecker()).toThrow(TypeError);
    expect(() => createDuplicateChecker({ index })).toThrow(TypeError);
    expect(() => createDuplicateChecker({ hmacProvider })).toThrow(TypeError);
    expect(() =>
      createDuplicateChecker({ hmacProvider, index: { get() {} } }),
    ).toThrow(TypeError);
  });

  describe('AC1: index is queried by reference only', () => {
    it('passes the raw input to the provider (native normalizes) and only the ref to the index', async () => {
      const { hmacProvider, index, checker } = setup();
      await checker.registerId('event-1', ID_URDU, RECORD);
      await checker.lookupById('event-1', ID_NO_DASH);

      expect(hmacProvider.calls).toEqual([
        ['event-1', ID_URDU],
        ['event-1', ID_NO_DASH],
      ]);
      expect(index.calls.map(c => c[0])).toEqual(['insertIfAbsent', 'get']);
      for (const [, eventId, ref, record] of index.calls) {
        expect(eventId).toBe('event-1');
        expect(ref).toMatch(HMAC_REF_PATTERN);
        expect(JSON.stringify([ref, record])).not.toMatch(ID_LIKE);
      }
    });

    it('the ref format is base64url without padding, 43 chars (ADR-0001 \u00a74.4)', async () => {
      const { hmacProvider } = setup();
      const ref = await hmacProvider('event-1', ID);
      expect(ref).toHaveLength(43);
      expect(isHmacRef(ref)).toBe(true);
      expect(isHmacRef(ID)).toBe(false);
      expect(isHmacRef(`${ref}=`)).toBe(false);
      expect(isHmacRef('a'.repeat(64))).toBe(false); // hex length
      expect(isHmacRef(ref.slice(0, 42) + '+')).toBe(false); // base64, not url
    });

    it('stores only { ticketNumber, originDevice } and strips any extra field', async () => {
      const { index, checker } = setup();
      await checker.registerId('event-1', ID, {
        ...RECORD,
        name: 'Fictitious Name',
        dateOfBirth: '1990-07-03',
        identityNumber: ID,
      });
      const [, , , stored] = index.calls[0];
      expect(stored).toEqual(RECORD);
      expect(Object.isFrozen(stored)).toBe(true);
    });
  });

  describe('AC2: duplicates across input forms', () => {
    it.each([
      ['no dashes', ID_NO_DASH],
      ['Urdu digits', ID_URDU],
      ['Arabic-Indic digits, en dash', ID_ARABIC_EN_DASH],
      ['canonical', ID],
    ])('%s is a duplicate of the registered ID', async (_label, input) => {
      const { checker } = setup();
      expect((await checker.registerId('event-1', ID, RECORD)).status).toBe(
        'registered',
      );
      const r = await checker.lookupById('event-1', input);
      expect(r.status).toBe('duplicate');
      expect(r.match).toEqual(RECORD);
      expect(Object.keys(r).sort()).toEqual(['match', 'ref', 'status']);
      expect(JSON.stringify(r)).not.toMatch(ID_LIKE);
    });

    it('scanner path: lookupByRef with the native ref finds the same record', async () => {
      const { hmacProvider, checker } = setup();
      await checker.registerId('event-1', ID_URDU, RECORD);
      const ref = await hmacProvider('event-1', ID); // what onIdStable carries
      expect(await checker.lookupByRef('event-1', ref)).toEqual({
        status: 'duplicate',
        ref,
        match: RECORD,
      });
    });

    it('registering the same person twice returns the first ticket', async () => {
      const { checker } = setup();
      await checker.registerId('event-1', ID, RECORD);
      const second = await checker.registerId('event-1', ID_NO_DASH, {
        ticketNumber: 'A02-0009',
        originDevice: 'A02',
      });
      expect(second.status).toBe('duplicate');
      expect(second.match).toEqual(RECORD);
    });

    it('concurrent registrations of one ref yield exactly one ticket', async () => {
      const { checker } = setup();
      const results = await Promise.all([
        checker.registerId('event-1', ID, RECORD),
        checker.registerId('event-1', ID_URDU, {
          ticketNumber: 'A01-0002',
          originDevice: 'A01',
        }),
      ]);
      expect(results.map(r => r.status).sort()).toEqual([
        'duplicate',
        'registered',
      ]);
    });

    it('a different ID in the same event is new', async () => {
      const { checker } = setup();
      await checker.registerId('event-1', ID, RECORD);
      const r = await checker.lookupById('event-1', '99999-1234567-2');
      expect(r.status).toBe('new');
      expect(isHmacRef(r.ref)).toBe(true);
    });
  });

  describe('AC3: per-event references', () => {
    it('the same ID in another event is new', async () => {
      const { hmacProvider, checker } = setup();
      await checker.registerId('event-1', ID, RECORD);
      expect((await checker.lookupById('event-2', ID)).status).toBe('new');
      expect(await hmacProvider('event-1', ID)).not.toBe(
        await hmacProvider('event-2', ID),
      );
    });

    it('the index scopes by event even for an identical ref', async () => {
      const { hmacProvider, checker } = setup();
      const ref = await hmacProvider('event-1', ID);
      await checker.registerRef('event-1', ref, RECORD);
      expect((await checker.lookupByRef('event-2', ref)).status).toBe('new');
    });
  });

  describe('errors fail closed with a code, never a value', () => {
    it.each([
      ['not a string', 9999912345671],
      ['empty', ''],
      ['over 64 UTF-16 units', `${ID}${' '.repeat(50)}`],
    ])(
      'input refused before the provider (%s) -> invalid_id',
      async (_l, input) => {
        const { hmacProvider, index, checker } = setup();
        expect(await checker.lookupById('event-1', input)).toEqual({
          status: 'error',
          reasonCode: 'invalid_id',
        });
        expect(await checker.registerId('event-1', input, RECORD)).toEqual({
          status: 'error',
          reasonCode: 'invalid_id',
        });
        expect(hmacProvider.calls).toEqual([]);
        expect(index.calls).toEqual([]);
      },
    );

    it.each([['E_INVALID_ID']])(
      'native rejection %s -> invalid_id, index untouched',
      async code => {
        const index = spyIndex();
        const checker = createDuplicateChecker({
          hmacProvider: async () => {
            throw Object.assign(new Error('native rejection'), { code });
          },
          index,
        });
        expect(await checker.lookupById('event-1', '999991234567')).toEqual({
          status: 'error',
          reasonCode: 'invalid_id',
        });
        expect(index.calls).toEqual([]);
      },
    );

    it('retired E_NOT_CANONICAL (ADR-0001 A1) is no longer invalid_id', async () => {
      const checker = createDuplicateChecker({
        hmacProvider: async () => {
          throw Object.assign(new Error('E_NOT_CANONICAL'), {
            code: 'E_NOT_CANONICAL',
          });
        },
        index: spyIndex(),
      });
      expect(await checker.lookupById('event-1', '999991234567')).toEqual({
        status: 'error',
        reasonCode: 'hmac_failed',
      });
    });

    it('the fake provider rejects 12 digits and letters like native', async () => {
      const { index, checker } = setup();
      for (const input of ['999991234567', '99999-1234567-A']) {
        expect((await checker.lookupById('event-1', input)).reasonCode).toBe(
          'invalid_id',
        );
      }
      expect(index.calls).toEqual([]);
    });

    it.each([[''], [undefined], [42]])('invalid event id %p', async eventId => {
      const { hmacProvider, checker } = setup();
      const ref = await hmacProvider('event-1', ID);
      for (const r of [
        await checker.lookupById(eventId, ID),
        await checker.lookupByRef(eventId, ref),
        await checker.registerRef(eventId, ref, RECORD),
        await checker.registerId(eventId, ID, RECORD),
      ]) {
        expect(r).toEqual({ status: 'error', reasonCode: 'invalid_event' });
      }
    });

    it.each([[ID], ['abc'], [null], ['A'.repeat(44)]])(
      'invalid ref %p is refused before the index',
      async ref => {
        const { index, checker } = setup();
        expect(await checker.lookupByRef('event-1', ref)).toEqual({
          status: 'error',
          reasonCode: 'invalid_ref',
        });
        expect(await checker.registerRef('event-1', ref, RECORD)).toEqual({
          status: 'error',
          reasonCode: 'invalid_ref',
        });
        expect(index.calls).toEqual([]);
      },
    );

    it('a throwing provider gives hmac_failed', async () => {
      const index = spyIndex();
      const checker = createDuplicateChecker({
        hmacProvider: async () => {
          throw new Error('E_KEYSTORE');
        },
        index,
      });
      expect(await checker.lookupById('event-1', ID)).toEqual({
        status: 'error',
        reasonCode: 'hmac_failed',
      });
      expect(index.calls).toEqual([]);
    });

    it.each([
      ['the canonical ID itself', () => ID],
      ['hex digest', () => 'ab'.repeat(32)],
      ['padded base64', () => `${'A'.repeat(43)}=`],
      ['undefined', () => undefined],
    ])('a provider returning %s gives hmac_failed', async (_l, provider) => {
      const index = spyIndex();
      const checker = createDuplicateChecker({ hmacProvider: provider, index });
      expect((await checker.lookupById('event-1', ID)).reasonCode).toBe(
        'hmac_failed',
      );
      expect(index.calls).toEqual([]);
    });

    it('a throwing index gives index_failed', async () => {
      const failing = {
        get: async () => {
          throw new Error('SQLITE_BUSY');
        },
        insertIfAbsent: async () => {
          throw new Error('SQLITE_BUSY');
        },
      };
      const checker = createDuplicateChecker({
        hmacProvider: createFakeHmacProvider(),
        index: failing,
      });
      expect(await checker.lookupById('event-1', ID)).toEqual({
        status: 'error',
        reasonCode: 'index_failed',
      });
      expect(await checker.registerId('event-1', ID, RECORD)).toEqual({
        status: 'error',
        reasonCode: 'index_failed',
      });
    });

    it.each([
      [null],
      [{}],
      [{ ticketNumber: '', originDevice: 'A01' }],
      [{ ticketNumber: 1.5, originDevice: 'A01' }],
      [{ ticketNumber: 'A01-0001' }],
      [{ ticketNumber: 'A01-0001', originDevice: '' }],
    ])('invalid record %p is refused', async record => {
      const { index, checker } = setup();
      expect(await checker.registerId('event-1', ID, record)).toEqual({
        status: 'error',
        reasonCode: 'invalid_record',
      });
      expect(index.calls.filter(c => c[0] === 'insertIfAbsent')).toEqual([]);
    });

    it('accepts an integer ticket number', async () => {
      const { checker } = setup();
      await checker.registerId('event-1', ID, {
        ticketNumber: 42,
        originDevice: 'A01',
      });
      expect((await checker.lookupById('event-1', ID)).match).toEqual({
        ticketNumber: 42,
        originDevice: 'A01',
      });
    });
  });

  describe('AC4: lookup budget (CI proxy, excluding HMAC)', () => {
    it('10,000 refs: lookupByRef p95 <= 20 ms', async () => {
      const hmacProvider = createFakeHmacProvider();
      const index = createMemoryReferenceIndex();
      const checker = createDuplicateChecker({ hmacProvider, index });
      const refs = [];
      for (let i = 0; i < 10000; i++) {
        const id = `99999-${String(i).padStart(7, '0')}-${i % 10}`;
        const ref = await hmacProvider('event-1', id);
        refs.push(ref);
        index.insertIfAbsent('event-1', ref, {
          ticketNumber: i,
          originDevice: 'A01',
        });
      }
      expect(index.size).toBe(10000);
      const misses = [];
      for (let i = 0; i < 500; i++) {
        misses.push(await hmacProvider('event-2', ID.slice(0, 14) + (i % 10)));
      }

      const samples = [];
      const probes = [...refs.filter((_, i) => i % 20 === 0), ...misses];
      for (const ref of probes) {
        const t0 = performance.now();
        await checker.lookupByRef('event-1', ref);
        samples.push(performance.now() - t0);
      }
      samples.sort((a, b) => a - b);
      const p95 = samples[Math.floor(samples.length * 0.95)];
      expect(p95).toBeLessThanOrEqual(20);
    });
  });
});

describe('createMemoryReferenceIndex', () => {
  it('get returns null when absent and the record when present', () => {
    const index = createMemoryReferenceIndex();
    const ref = 'A'.repeat(43);
    expect(index.get('e', ref)).toBeNull();
    expect(index.insertIfAbsent('e', ref, RECORD)).toEqual({ inserted: true });
    expect(index.get('e', ref)).toBe(RECORD);
    expect(index.insertIfAbsent('e', ref, {})).toEqual({
      inserted: false,
      existing: RECORD,
    });
    expect(index.size).toBe(1);
  });
});
