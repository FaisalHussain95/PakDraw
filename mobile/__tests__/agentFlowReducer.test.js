/**
 * PD-037 — Agent flow reducer (pure). Fictitious data only (D-7).
 */
import {
  agentFlowReducer,
  createInitialState,
  MANUAL_LOOKUP_LIMIT,
  mergeSides,
} from '../src/flow/agentFlowReducer';
import { demoOutcome } from '../src/flow/demoScanSource';

const run = (state, ...actions) => actions.reduce(agentFlowReducer, state);
const keys = (type, s) => [...s].map(key => ({ type, key }));

describe('PIN', () => {
  it('OK needs 4 digits, accepts at most 6, then opens Start', () => {
    let s = createInitialState();
    s = run(s, ...keys('PIN_KEY', '123'), { type: 'PIN_KEY', key: 'ok' });
    expect(s.screen).toBe('pin');
    s = run(s, ...keys('PIN_KEY', '45678'));
    expect(s.pin).toBe('123456');
    s = run(
      s,
      { type: 'PIN_KEY', key: 'back' },
      { type: 'PIN_KEY', key: 'ok' },
    );
    expect(s).toMatchObject({ screen: 'start', pin: '', pinMode: 'agent' });
  });

  it('ignores non-digit keys', () => {
    const s = run(createInitialState(), { type: 'PIN_KEY', key: 'x' });
    expect(s.pin).toBe('');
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
    [{ type: 'PIN_SUPERVISOR' }, null],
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
    expect(s).toMatchObject({ screen: 'pin', pinMode: 'agent' });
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
    expect(s.manCount).toBe(0);
  });

  it(`the lookup opens Confirm with the masked ID; the ${MANUAL_LOOKUP_LIMIT}rd lookup locks`, () => {
    let s = run(typeId(manual()), { type: 'MAN_CHECK' });
    expect(s.manLookup).toBe('9999912345671');
    s = run(s, { type: 'MAN_RESULT', outcome: { kind: 'new' } });
    expect(s.screen).toBe('confirm');
    expect(s.participant.fields.identityNumber).toEqual({
      value: '99999-1234567-1',
      status: 'edited',
    });
    s = run(
      s,
      { type: 'MANUAL_OPEN' },
      ...keys('MAN_KEY', '9999912345671'),
      { type: 'MAN_CHECK' },
      { type: 'MAN_RESULT', outcome: { kind: 'new' } },
      { type: 'MANUAL_OPEN' },
      ...keys('MAN_KEY', '9999912345671'),
      { type: 'MAN_CHECK' },
    );
    expect(s).toMatchObject({
      screen: 'manual',
      manLocked: true,
      manCount: 3,
      man: '',
      manLookup: null,
    });
    // Locked: typing does nothing until a PIN unlock.
    s = run(s, { type: 'MAN_KEY', key: '1' });
    expect(s.man).toBe('');
    s = run(s, { type: 'PIN_SUPERVISOR' }, ...keys('PIN_KEY', '1234'), {
      type: 'PIN_KEY',
      key: 'ok',
    });
    expect(s).toMatchObject({ screen: 'start', manLocked: false, manCount: 0 });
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
  const manualLocked = () => {
    let s = run(createInitialState({ screen: 'start' }));
    for (let i = 0; i < MANUAL_LOOKUP_LIMIT; i += 1) {
      s = run(
        s,
        { type: 'MANUAL_OPEN' },
        ...keys('MAN_KEY', '9999912345671'),
        { type: 'MAN_CHECK' },
        { type: 'MAN_RESULT', outcome: { kind: 'new' } },
      );
    }
    return s;
  };

  it('F1: the agent PIN does not re-arm manual lookups; the supervisor PIN does', () => {
    let s = manualLocked();
    expect(s.manLocked).toBe(true);
    s = run(s, { type: 'LOCK' }, ...keys('PIN_KEY', '1234'), {
      type: 'PIN_KEY',
      key: 'ok',
    });
    expect(s).toMatchObject({ screen: 'start', manLocked: true, manCount: 3 });
    s = run(s, { type: 'PIN_SUPERVISOR' }, ...keys('PIN_KEY', '1234'), {
      type: 'PIN_KEY',
      key: 'ok',
    });
    expect(s).toMatchObject({ manLocked: false, manCount: 0 });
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
    ]) {
      const s = agentFlowReducer(typed, action);
      expect(s).toMatchObject({
        screen: 'manual',
        manError: true,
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
    expect(again.manError).toBe(false);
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
