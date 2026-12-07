'use strict';

const { maskIdInput, isIdInputComplete } = require('../src');

describe('maskIdInput (manual-entry display mask, not canonicalization)', () => {
  it.each([
    ['', ''],
    ['9', '9'],
    ['99999', '99999'],
    ['999991', '99999-1'],
    ['999991234567', '99999-1234567'],
    ['9999912345671', '99999-1234567-1'],
    ['99999123456712', '99999-1234567-1'],
    ['99999-1234567-1', '99999-1234567-1'],
    ['99999-', '99999'],
    ['99 999a1', '99999-1'],
  ])('%p -> %p', (input, expected) => {
    expect(maskIdInput(input)).toBe(expected);
  });

  it('drops non-Latin digits (normalization is native only)', () => {
    expect(maskIdInput('\u06f9\u06f9\u0669')).toBe('');
  });

  it('returns an empty string for non-strings', () => {
    expect(maskIdInput(undefined)).toBe('');
    expect(maskIdInput(9999912345671)).toBe('');
  });

  it('isIdInputComplete needs exactly 13 Latin digits', () => {
    expect(isIdInputComplete('99999-1234567-1')).toBe(true);
    expect(isIdInputComplete('99999-1234567')).toBe(false);
    expect(isIdInputComplete(null)).toBe(false);
  });
});
