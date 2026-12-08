/**
 * PD-037 — Confirmation model (pure). Fictitious data only (D-7).
 */
import {
  adjustDobDraft,
  buildConfirmModel,
  chipStatus,
  DEFAULT_RULES,
  dobDraftFrom,
  formatDisplayDate,
  manualFields,
} from '../src/flow/confirmModel';
import { mergeSides } from '../src/flow/agentFlowReducer';
import { demoFields } from '../src/flow/demoScanSource';

const nicopBoth = () =>
  mergeSides(demoFields('nicop'), demoFields('nicop', 'back'));

const TODAY = { y: 2026, m: 12, d: 8 };
const build = (fields, edits = {}) =>
  buildConfirmModel(fields, edits, DEFAULT_RULES, TODAY);

describe('chipStatus (never "verified")', () => {
  it.each([
    [{ value: 'x', status: 'proposed' }, 'read'],
    [{ value: 'x', status: 'confirmed' }, 'match'],
    [{ value: 'x', status: 'uncertain' }, 'check'],
    [{ value: null, status: 'missing' }, 'missing'],
    [{ value: null, status: 'proposed' }, 'missing'],
    [{ value: 'x', status: 'proposed', corrected: true }, 'fixed'],
    [{ value: 'x', status: 'edited' }, 'edited'],
    [undefined, 'missing'],
  ])('%j -> %s', (field, chip) => {
    expect(chipStatus(field)).toBe(chip);
  });
});

describe('buildConfirmModel', () => {
  it('CNIC: corrected check digit is marked, adult, in date, blocked only by presence', () => {
    const m = build(demoFields('cnic'));
    expect(m.id).toEqual({
      value: '99999-1234567-',
      mark: '1',
      status: 'fixed',
    });
    expect(m.dob).toMatchObject({
      value: '14/03/1990',
      status: 'read',
      eligibility: 'adult',
    });
    expect(m.expiry).toMatchObject({
      value: '20/06/2031',
      eligibility: 'inDate',
    });
    expect(m.relation).toMatchObject({ kind: 'text', type: 'father' });
    expect(m.blockReason).toBe('presence');
    expect(m.verdict).toBeNull();
    const ok = build(demoFields('cnic'), { presence: true });
    expect(ok.blocked).toBe(false);
    expect(ok.verdict).toBe('ok');
  });

  it('NICOP: unknown relation needs a choice, DOB "Check" blocks before presence', () => {
    const m = build(nicopBoth(), { presence: true });
    expect(m.id.status).toBe('match');
    expect(m.relation).toEqual({
      kind: 'choice',
      picked: null,
      sub: 'Fake Ahmed',
      status: 'check',
    });
    expect(m.dob.status).toBe('check');
    expect(m.dob.eligibility).toBeNull();
    expect(m.blockReason).toBe('dob');

    const edited = build(nicopBoth(), {
      presence: true,
      relation: 'husband',
      dob: '1990-03-15',
    });
    expect(edited.relation.status).toBe('edited');
    expect(edited.dob).toMatchObject({
      value: '15/03/1990',
      status: 'edited',
      eligibility: 'adult',
    });
    expect(edited.verdict).toBe('ok');
  });

  it('block reasons in order: id, then dob, then presence', () => {
    const fields = {
      ...demoFields('cnic'),
      identityNumber: { value: null, status: 'missing' },
      dateOfBirth: { value: '1990-03-14', status: 'uncertain' },
    };
    expect(build(fields).blockReason).toBe('id');
    expect(
      build({ ...fields, identityNumber: demoFields('cnic').identityNumber })
        .blockReason,
    ).toBe('dob');
  });

  it('minor: under the majority age refuses with under18', () => {
    const m = build(demoFields('minor'), { presence: true });
    expect(m.dob.eligibility).toBe('under');
    expect(m.verdict).toBe('under18');
    expect(m.majority.birthYear).toBe(2010);
  });

  it('an expired card is always refused (D-36), whatever the rules say', () => {
    const m = build(demoFields('expired'), { presence: true });
    expect(m.expiry.eligibility).toBe('expired');
    expect(m.verdict).toBe('expired');
    expect(DEFAULT_RULES).not.toHaveProperty('acceptExpired');
    // A stray legacy flag has no effect.
    const legacy = buildConfirmModel(
      demoFields('expired'),
      { presence: true },
      { ...DEFAULT_RULES, acceptExpired: true },
      TODAY,
    );
    expect(legacy.verdict).toBe('expired');
  });

  it('expiry on the event day itself is still in date', () => {
    const fields = {
      ...demoFields('cnic'),
      dateOfExpiry: { value: '2026-12-08', status: 'proposed' },
    };
    expect(build(fields).expiry.eligibility).toBe('inDate');
  });

  it('manual entry: ID edited, everything else missing, DOB blocks', () => {
    const m = build(manualFields('99999-1234567-1'), { presence: true });
    expect(m.id).toMatchObject({ value: '99999-1234567-1', status: 'edited' });
    expect(m.name.status).toBe('missing');
    expect(m.relation).toMatchObject({ kind: 'text', status: 'missing' });
    expect(m.gender).toEqual({ value: null, status: 'missing' });
    expect(m.dob.status).toBe('missing');
    expect(m.blockReason).toBe('dob');
  });

  it('gender: a changed read value is "Edited", the same value keeps its chip', () => {
    expect(build(demoFields('cnic'), { gender: 'M' }).gender).toEqual({
      value: 'M',
      status: 'edited',
    });
    expect(build(demoFields('cnic'), { gender: 'F' }).gender).toEqual({
      value: 'F',
      status: 'read',
    });
  });
});

describe('DOB sheet helpers', () => {
  it('starts from the current DOB, else 01/01/1990', () => {
    expect(dobDraftFrom('1990-03-14')).toEqual({ y: 1990, m: 3, d: 14 });
    expect(dobDraftFrom(null)).toEqual({ y: 1990, m: 1, d: 1 });
  });

  it('clamps year, month and keeps the day inside the month', () => {
    expect(adjustDobDraft({ y: 2026, m: 1, d: 1 }, 'y', 1, 2026).y).toBe(2026);
    expect(adjustDobDraft({ y: 1920, m: 1, d: 1 }, 'y', -1, 2026).y).toBe(1920);
    expect(adjustDobDraft({ y: 1990, m: 12, d: 1 }, 'm', 1, 2026).m).toBe(12);
    expect(adjustDobDraft({ y: 1990, m: 1, d: 31 }, 'm', 1, 2026)).toEqual({
      y: 1990,
      m: 2,
      d: 28,
    });
    expect(adjustDobDraft({ y: 1990, m: 2, d: 28 }, 'd', 1, 2026).d).toBe(28);
    expect(adjustDobDraft({ y: 1992, m: 2, d: 28 }, 'd', 1, 2026).d).toBe(29);
  });

  it('formats ISO dates as DD/MM/YYYY and rejects bad input', () => {
    expect(formatDisplayDate('2031-06-20')).toBe('20/06/2031');
    expect(formatDisplayDate('2031-02-30')).toBeNull();
    expect(formatDisplayDate(null)).toBeNull();
  });
});
