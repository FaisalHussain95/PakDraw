/**
 * PD-037 / PD-063 / PD-038 — Agent flow reducer (pure). Fictitious data
 * only (D-7).
 */
import {
  agentFlowReducer,
  createInitialState,
  entryPurpose,
  mergeSides,
} from '../src/flow/agentFlowReducer';
import { demoOutcome } from '../src/flow/demoScanSource';

const run = (state, ...actions) => actions.reduce(agentFlowReducer, state);
const keys = (type, s) => [...s].map(key => ({ type, key }));

const OK = { status: 'ok' };
const ok = { type: 'PIN_KEY', key: 'ok' };
/** Types `pin`, presses OK, then the native call is made (PIN_SENT). */
const sendPin = (state, pin) => {
  const typed = run(state, ...keys('PIN_KEY', pin), ok);
  return typed.pinCheck && typed.pinCheck.pin
    ? agentFlowReducer(typed, { type: 'PIN_SENT', id: typed.pinCheck.id })
    : typed;
};
const result = (state, outcome, extra) =>
  agentFlowReducer(state, {
    type: 'PIN_RESULT',
    id: state.pinCheck.id,
    outcome,
    ...extra,
  });

describe('PIN unlock (PD-063)', () => {
  it('OK needs 4 digits, accepts at most 6; the PIN goes to one native call', () => {
    let s = createInitialState();
    s = run(s, ...keys('PIN_KEY', '123'), ok);
    expect(s).toMatchObject({ screen: 'pin', pinCheck: null });
    s = run(s, ...keys('PIN_KEY', '45678'));
    expect(s.pin).toBe('123456');
    s = run(s, { type: 'PIN_KEY', key: 'back' }, ok);
    expect(s.pin).toBe('');
    expect(s.pinCheck).toMatchObject({ purpose: 'unlock', pin: '12345' });
    // Keys are ignored while the call runs.
    expect(agentFlowReducer(s, { type: 'PIN_KEY', key: '1' })).toBe(s);
  });

  it('PIN state is cleared right after the call (A4 §11.6)', () => {
    const s = sendPin(createInitialState(), '1234');
    expect(s.pinCheck).toEqual({ id: 1, purpose: 'unlock' });
    expect(JSON.stringify(s)).not.toContain('1234');
    expect(result(s, OK)).toMatchObject({
      screen: 'start',
      pin: '',
      pinCheck: null,
      summarySeq: 1,
    });
  });

  it('wrong, wait, permanent agent lock', () => {
    const s = sendPin(createInitialState(), '1111');
    expect(result(s, { status: 'wrong' })).toMatchObject({
      screen: 'pin',
      pinError: { kind: 'wrong' },
    });
    expect(result(s, { status: 'wait', retryAfterSec: 30 })).toMatchObject({
      screen: 'pin',
      pinWait: { sec: 30 },
      pinError: null,
    });
    expect(result(s, { status: 'agentLocked' })).toMatchObject({
      pinError: { kind: 'agentLocked' },
    });
    expect(
      result(s, { status: 'error', code: 'E_DEVICE_NOT_SECURE' }),
    ).toMatchObject({ pinError: { kind: 'notSecure' } });
  });

  it('a stale result (another call) is ignored', () => {
    const s = sendPin(createInitialState(), '1111');
    expect(
      agentFlowReducer(s, { type: 'PIN_RESULT', id: 99, outcome: OK }),
    ).toBe(s);
  });

  it('E_PINS_PENDING: the first-PIN setup for the PINs that are missing', () => {
    const s = sendPin(createInitialState(), '1111');
    const next = result(
      s,
      { status: 'error', code: 'E_PINS_PENDING' },
      { pinsSet: { agent: true, supervisor: false } },
    );
    expect(next).toMatchObject({ screen: 'pin', pinPurpose: 'setupSup' });
  });

  it('ignores non-digit keys', () => {
    const s = run(createInitialState(), { type: 'PIN_KEY', key: 'x' });
    expect(s.pin).toBe('');
  });
});

describe('PIN set and reset (PD-063, PD-091 AC2, D-37)', () => {
  it('entry purpose follows the device PIN state', () => {
    expect(entryPurpose('agent', { agent: true, supervisor: true })).toBe(
      'unlock',
    );
    expect(entryPurpose('agent', { agent: false, supervisor: false })).toBe(
      'setupAgent',
    );
    expect(entryPurpose('agent', { agent: true, supervisor: false })).toBe(
      'setupSup',
    );
    expect(entryPurpose('admin', { agent: false, supervisor: true })).toBe(
      'newAgent',
    );
  });

  it('pins_pending: agent PIN twice, supervisor PIN twice, then unlock', () => {
    let s = createInitialState({
      screen: 'start',
      pinsSet: { agent: false, supervisor: false },
    });
    expect(s).toMatchObject({ screen: 'pin', pinPurpose: 'setupAgent' });
    s = run(s, ...keys('PIN_KEY', '1234'), ok);
    expect(s).toMatchObject({ pinPurpose: 'setupAgentConfirm', pin: '' });
    s = sendPin(s, '1234');
    expect(s.pinCheck).toMatchObject({ purpose: 'setupAgentConfirm' });
    expect(s.pinCheck.pin).toBeUndefined();
    expect(s.newPin).toBeNull();
    s = result(s, OK);
    expect(s).toMatchObject({
      pinPurpose: 'setupSup',
      pinsSet: { agent: true },
    });
    s = run(s, ...keys('PIN_KEY', '1234'), ok);
    s = sendPin(s, '1234');
    s = result(s, { status: 'error', code: 'E_PIN_REUSED' });
    expect(s).toMatchObject({
      pinPurpose: 'setupSup',
      pinError: { kind: 'reused' },
      newPin: null,
    });
    s = run(s, ...keys('PIN_KEY', '2468'), ok);
    s = sendPin(s, '2468');
    s = result(s, OK);
    expect(s).toMatchObject({
      screen: 'pin',
      pinPurpose: 'unlock',
      pinNotice: 'saved',
      pinsSet: { agent: true, supervisor: true },
    });
  });

  it('the two entries must match', () => {
    const s = run(
      createInitialState({ pinsSet: { agent: false, supervisor: false } }),
      ...keys('PIN_KEY', '1234'),
      ok,
      ...keys('PIN_KEY', '1235'),
      ok,
    );
    expect(s).toMatchObject({
      pinPurpose: 'setupAgent',
      pinError: { kind: 'mismatch' },
      newPin: null,
      pinCheck: null,
    });
  });

  it('reset: new agent PIN twice, then the supervisor approves in one call', () => {
    let s = run(createInitialState(), { type: 'PIN_NEW_AGENT' });
    expect(s.pinPurpose).toBe('newAgent');
    s = run(s, ...keys('PIN_KEY', '9753'), ok, ...keys('PIN_KEY', '9753'), ok);
    expect(s).toMatchObject({ pinPurpose: 'approveAgent', newPin: '9753' });
    s = sendPin(s, '2468');
    // The supervisor PIN is gone; the new PIN waits for the result.
    expect(JSON.stringify(s)).not.toContain('2468');
    // A wrong supervisor PIN sent nothing to setPin: the new PIN stays.
    let r = result(s, { status: 'wrong' });
    expect(r).toMatchObject({
      pinPurpose: 'approveAgent',
      newPin: '9753',
      pinError: { kind: 'wrong' },
    });
    r = result(sendPin(r, '2468'), OK);
    expect(r).toMatchObject({
      pinPurpose: 'unlock',
      newPin: null,
      pinNotice: 'saved',
    });
    expect(JSON.stringify(r)).not.toMatch(/9753|2468/);
  });

  it.each([
    ['E_PIN_REUSED', 'reused'],
    ['E_PIN_LOCKED', 'paused'],
    ['E_AUTH_REQUIRED', 'expired'],
    ['E_INTERNAL', 'failed'],
  ])('reset refused by setPin (%s): start again, "%s"', (code, kind) => {
    let s = run(
      createInitialState(),
      { type: 'PIN_NEW_AGENT' },
      ...keys('PIN_KEY', '9753'),
      ok,
      ...keys('PIN_KEY', '9753'),
      ok,
    );
    s = result(sendPin(s, '2468'), { status: 'error', code });
    expect(s).toMatchObject({
      pinPurpose: 'newAgent',
      pinError: { kind },
      newPin: null,
    });
  });

  it('cancel drops the new PIN; A01 without an agent PIN has no cancel', () => {
    let s = run(
      createInitialState(),
      { type: 'PIN_NEW_AGENT' },
      ...keys('PIN_KEY', '9753'),
      ok,
      { type: 'PIN_CANCEL' },
    );
    expect(s).toMatchObject({ pinPurpose: 'unlock', newPin: null });
    s = createInitialState({
      mode: 'admin',
      pinsSet: { agent: false, supervisor: true },
    });
    expect(s.pinPurpose).toBe('newAgent');
    expect(run(s, { type: 'PIN_CANCEL' })).toBe(s);
  });
});

describe('scan outcomes', () => {
  const scanning = () =>
    run(createInitialState({ screen: 'start' }), { type: 'START_SCAN' });

  it('front of a NICOP goes to Flip, the back merges and opens Confirm', () => {
    let s = run(scanning(), {
      type: 'SCAN_RESULT',
      outcome: demoOutcome('nicop', 'front'),
    });
    expect(s.screen).toBe('flip');
    expect(s.front).toBeTruthy();
    s = run(s, { type: 'SCAN_BACK' });
    expect(s).toMatchObject({ screen: 'scan', scan: { side: 'back' } });
    expect(s.front).toBeTruthy();
    s = run(s, { type: 'SCAN_RESULT', outcome: demoOutcome('nicop', 'back') });
    expect(s.screen).toBe('confirm');
    expect(s.front).toBeNull();
    expect(s.participant.fields.name.value).toBe('Naqli Khan');
  });

  it('a duplicate opens the alert before any form, without fields', () => {
    const s = run(scanning(), {
      type: 'SCAN_RESULT',
      outcome: demoOutcome('dup', 'front'),
    });
    expect(s).toMatchObject({
      screen: 'dup',
      participant: null,
      dup: { ticket: 193, device: 'A01', justNow: false },
    });
  });

  it("'none' keeps searching", () => {
    const s = run(scanning(), {
      type: 'SCAN_RESULT',
      outcome: { kind: 'none' },
    });
    expect(s).toMatchObject({
      screen: 'scan',
      scan: { phase: 'search', guide: 'whole' },
    });
  });

  it('a late result after leaving the scanner is ignored', () => {
    const s = run(
      scanning(),
      { type: 'GO_START' },
      { type: 'SCAN_RESULT', outcome: demoOutcome('cnic', 'front') },
    );
    expect(s.screen).toBe('start');
    expect(s.participant).toBeNull();
  });
});

describe('privacy: identity state is dropped on every exit', () => {
  const confirming = () =>
    run(
      createInitialState({ screen: 'start' }),
      { type: 'START_SCAN' },
      { type: 'SCAN_RESULT', outcome: demoOutcome('cnic', 'front') },
    );

  it.each([
    [{ type: 'REFUSE', reason: 'photo' }, null],
    [
      { type: 'REGISTERED', id: 1, ticket: 1, count: 1 },
      { type: 'SAVE_START', id: 1 },
    ],
    [{ type: 'START_SCAN' }, null],
    [{ type: 'NEXT' }, null],
    [{ type: 'LOCK' }, null],
    [{ type: 'BACKGROUND' }, null],
    [{ type: 'GO_START' }, null],
    [{ type: 'REFUSE', reason: 'under18' }, null],
    [{ type: 'MANUAL_OPEN' }, null],
  ])('%j', (action, prepare) => {
    const before = prepare
      ? agentFlowReducer(confirming(), prepare)
      : confirming();
    expect(before.participant).toBeTruthy();
    const s = agentFlowReducer(before, action);
    expect(s.participant).toBeNull();
    expect(s.front).toBeNull();
    expect(s.man).toBe('');
    expect(s.manLookup).toBeNull();
    expect(JSON.stringify(s)).not.toMatch(/99999|Ayesha|1990-03-14/);
  });

  it('background locks the app', () => {
    const s = agentFlowReducer(confirming(), { type: 'BACKGROUND' });
    expect(s).toMatchObject({ screen: 'pin', pinPurpose: 'unlock', pin: '' });
  });
});

describe('manual entry', () => {
  const manual = () =>
    run(createInitialState({ screen: 'start' }), { type: 'MANUAL_OPEN' });
  const typeId = s => run(s, ...keys('MAN_KEY', '9999912345671'));

  it('keeps at most 13 digits; back and clear edit the input', () => {
    let s = run(manual(), ...keys('MAN_KEY', '99999123456712345'));
    expect(s.man).toBe('9999912345671');
    s = run(s, { type: 'MAN_KEY', key: 'back' });
    expect(s.man).toBe('999991234567');
    s = run(s, { type: 'MAN_KEY', key: 'clear' });
    expect(s.man).toBe('');
  });

  it('check needs 13 digits', () => {
    const s = run(manual(), ...keys('MAN_KEY', '99999'), {
      type: 'MAN_CHECK',
    });
    expect(s.manLookup).toBeNull();
  });

  it('the lookup opens Confirm with the canonical ID and its ref', () => {
    let s = run(typeId(manual()), { type: 'MAN_CHECK' });
    expect(s.manLookup).toBe('9999912345671');
    // Typing is frozen while the lookup runs.
    expect(run(s, { type: 'MAN_KEY', key: 'back' }).man).toBe('9999912345671');
    s = run(s, {
      type: 'MAN_RESULT',
      outcome: {
        kind: 'new',
        ref: 'R'.repeat(43),
        canonicalId: '99999-1234567-1',
      },
    });
    expect(s.screen).toBe('confirm');
    expect(s.ref).toBe('R'.repeat(43));
    expect(s.participant.fields.identityNumber).toEqual({
      value: '99999-1234567-1',
      status: 'edited',
    });
  });

  it('native E_LOOKUP_LOCKED locks the screen until the supervisor reset', () => {
    let s = run(
      typeId(manual()),
      { type: 'MAN_CHECK' },
      {
        type: 'MAN_RESULT',
        outcome: { kind: 'locked' },
      },
    );
    expect(s).toMatchObject({
      screen: 'manual',
      manLocked: true,
      man: '',
      manLookup: null,
    });
    // Locked: typing does nothing.
    expect(run(s, { type: 'MAN_KEY', key: '1' }).man).toBe('');
    s = run(s, { type: 'SUP_LOOKUP' });
    expect(s).toMatchObject({ screen: 'pin', pinPurpose: 'lookupReset' });
    s = sendPin(s, '2468');
    s = result(s, OK);
    expect(s).toMatchObject({ screen: 'manual', manLocked: false });
  });

  it('the displayed state comes from native (MAN_STATE)', () => {
    const s = run(manual(), {
      type: 'MAN_STATE',
      lookup: { locked: false, remaining: 2 },
    });
    expect(s).toMatchObject({ manLocked: false, manRemaining: 2 });
  });

  it('a manual duplicate opens the alert', () => {
    const s = run(
      typeId(manual()),
      { type: 'MAN_CHECK' },
      {
        type: 'MAN_RESULT',
        outcome: { kind: 'duplicate', ticket: 7, device: 'A02' },
      },
    );
    expect(s).toMatchObject({ screen: 'dup', participant: null, man: '' });
  });
});

describe('security review follow-ups', () => {
  it('F1: an agent re-login does not re-arm manual lookups', () => {
    let s = run(
      createInitialState({ screen: 'start' }),
      { type: 'MANUAL_OPEN' },
      { type: 'MAN_STATE', lookup: { locked: true, remaining: 0 } },
    );
    s = result(sendPin(run(s, { type: 'LOCK' }), '1234'), OK);
    expect(s).toMatchObject({ screen: 'start', manLocked: true });
    // Supervisor cancel goes back to manual entry, still locked.
    s = run(
      s,
      { type: 'MANUAL_OPEN' },
      { type: 'SUP_LOOKUP' },
      {
        type: 'PIN_CANCEL',
      },
    );
    expect(s).toMatchObject({ screen: 'manual', manLocked: true });
  });

  it('F2: a failed or malformed lookup never opens Confirm', () => {
    const typed = run(
      createInitialState({ screen: 'start' }),
      { type: 'MANUAL_OPEN' },
      ...keys('MAN_KEY', '9999912345671'),
      { type: 'MAN_CHECK' },
    );
    for (const action of [
      { type: 'MAN_FAILED' },
      { type: 'MAN_RESULT', outcome: undefined },
      { type: 'MAN_RESULT', outcome: { kind: 'error' } },
      { type: 'MAN_RESULT', outcome: { kind: 'new' } }, // no canonical ID
    ]) {
      const s = agentFlowReducer(typed, action);
      expect(s).toMatchObject({
        screen: 'manual',
        manError: 'failed',
        manLookup: null,
        participant: null,
        man: '9999912345671',
      });
    }
    // Typing again clears the "Not checked" state.
    const again = run(
      typed,
      { type: 'MAN_FAILED' },
      { type: 'MAN_KEY', key: 'back' },
    );
    expect(again.manError).toBeNull();
    // E_INVALID_ID: its own text.
    expect(
      agentFlowReducer(typed, {
        type: 'MAN_RESULT',
        outcome: { kind: 'invalid' },
      }).manError,
    ).toBe('invalid');
  });

  const saving = () =>
    run(
      createInitialState({ screen: 'start', count: 5 }),
      { type: 'START_SCAN' },
      { type: 'SCAN_RESULT', outcome: demoOutcome('cnic', 'front') },
      { type: 'SAVE_START', id: 1 },
    );

  it.each(['LOCK', 'BACKGROUND'])(
    'F3: %s while the save is pending, then REGISTERED: stays on the PIN screen',
    type => {
      const s = run(
        saving(),
        { type },
        {
          type: 'REGISTERED',
          id: 1,
          ticket: 428,
          count: 6,
        },
      );
      expect(s).toMatchObject({
        screen: 'pin',
        ticket: null,
        lastTicket: 428,
        banner: 'saved',
        count: 6,
        participant: null,
      });
    },
  );

  it('F3: a stale save does not move a newer participant to the ticket', () => {
    const s = run(
      saving(),
      { type: 'START_SCAN' },
      { type: 'SCAN_RESULT', outcome: demoOutcome('cnic', 'front') },
      { type: 'REGISTERED', id: 1, ticket: 428, count: 6 },
    );
    expect(s.screen).toBe('confirm');
    expect(s.participant).toBeTruthy();
  });

  it('F3: the matching save on Confirm opens the ticket', () => {
    const s = run(saving(), {
      type: 'REGISTERED',
      id: 1,
      ticket: 428,
      count: 6,
    });
    expect(s).toMatchObject({
      screen: 'ticket',
      ticket: 428,
      participant: null,
    });
  });
});

describe('F8a: back-over-front merge', () => {
  const f = (value, status = 'proposed') => ({ value, status });

  it('disagreement becomes uncertain, never upgraded', () => {
    const m = mergeSides(
      { dateOfBirth: f('1990-03-14'), gender: f('M') },
      {
        dateOfBirth: f('1990-03-15', 'confirmed'),
        gender: f('F', 'confirmed'),
      },
    );
    expect(m.dateOfBirth).toEqual({ value: '1990-03-15', status: 'uncertain' });
    expect(m.gender).toEqual({ value: 'F', status: 'uncertain' });
  });

  it('a side without a value never erases the other', () => {
    const m = mergeSides(
      { name: f('Naqli Khan'), nameUrdu: f(null, 'missing') },
      { name: f(null, 'missing'), nameUrdu: f('نقلی خان') },
    );
    expect(m.name).toEqual(f('Naqli Khan'));
    expect(m.nameUrdu).toEqual(f('نقلی خان'));
  });

  it('agreement keeps the back pass field (native decides confirmed, D-27)', () => {
    const m = mergeSides(
      { identityNumber: f('99999-1234567-1') },
      { identityNumber: f('99999-1234567-1', 'confirmed') },
    );
    expect(m.identityNumber.status).toBe('confirmed');
  });
});

describe('security review follow-ups (L3, M2)', () => {
  const approving = () =>
    run(
      createInitialState(),
      { type: 'PIN_NEW_AGENT' },
      ...keys('PIN_KEY', '9753'),
      ok,
      ...keys('PIN_KEY', '9753'),
      ok,
    );

  it('L3: a wait on the approving supervisor PIN drops the new PIN', () => {
    const s = result(sendPin(approving(), '2468'), {
      status: 'wait',
      retryAfterSec: 60,
    });
    expect(s).toMatchObject({
      screen: 'pin',
      pinPurpose: 'newAgent',
      newPin: null,
      pinWait: { sec: 60 },
    });
    expect(JSON.stringify(s)).not.toContain('9753');
  });

  it('M2/L3: the inactivity lock drops identity and any new PIN', () => {
    const s = run(approving(), { type: 'IDLE' });
    expect(s).toMatchObject({
      screen: 'pin',
      pinPurpose: 'unlock',
      newPin: null,
      pin: '',
    });
    expect(JSON.stringify(s)).not.toContain('9753');
    const confirm = run(
      createInitialState({ screen: 'start' }),
      { type: 'MANUAL_OPEN' },
      ...keys('MAN_KEY', '9999912345671'),
      { type: 'MAN_CHECK' },
      {
        type: 'MAN_RESULT',
        outcome: {
          kind: 'new',
          ref: 'R'.repeat(43),
          canonicalId: '99999-1234567-1',
        },
      },
    );
    expect(confirm.screen).toBe('confirm');
    const locked = run(confirm, { type: 'IDLE' });
    expect(locked).toMatchObject({
      screen: 'pin',
      participant: null,
      ref: null,
    });
    expect(JSON.stringify(locked)).not.toContain('99999');
  });
});
