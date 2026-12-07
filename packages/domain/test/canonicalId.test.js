'use strict';

const {
  normalizeCanonicalId,
  isCanonicalId,
  CANONICAL_ID_REASONS,
} = require('../src');
const vectors = require('../test-vectors/canonical-id.json');

describe('normalizeCanonicalId (PD-011)', () => {
  it.each([[undefined], [null], [9999912345671], [{}], [['99999']]])(
    'rejects non-string %p',
    input => {
      expect(normalizeCanonicalId(input)).toEqual({
        ok: false,
        reason: 'not_a_string',
      });
    },
  );

  it('returns frozen results', () => {
    expect(Object.isFrozen(normalizeCanonicalId('9999912345671'))).toBe(true);
    expect(Object.isFrozen(normalizeCanonicalId('x'))).toBe(true);
  });

  it('never echoes the input in a failure (AC3)', () => {
    for (const c of vectors.cases.filter(v => 'error' in v)) {
      const result = normalizeCanonicalId(c.input);
      expect(Object.keys(result).sort()).toEqual(['ok', 'reason']);
      expect(Object.values(CANONICAL_ID_REASONS)).toContain(result.reason);
      if (c.input.trim()) {
        expect(result.reason).not.toContain(c.input.trim());
      }
    }
  });

  it('is idempotent on its own output', () => {
    for (const c of vectors.cases.filter(v => 'expected' in v)) {
      expect(normalizeCanonicalId(c.expected)).toEqual({
        ok: true,
        value: c.expected,
      });
    }
  });

  it('isCanonicalId accepts only exact ASCII canonical form', () => {
    expect(isCanonicalId('99999-1234567-1')).toBe(true);
    expect(isCanonicalId('9999912345671')).toBe(false);
    expect(isCanonicalId('۹۹۹۹۹-1234567-1')).toBe(false);
    expect(isCanonicalId(' 99999-1234567-1')).toBe(false);
    expect(isCanonicalId(null)).toBe(false);
  });
});
