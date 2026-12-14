/**
 * PD-082 / PD-083 / PD-086 / PD-070 / PD-092 — role routing from
 * PakStore.getActiveEvent() and the admin-shell reducer (pure).
 * Fictitious event names only.
 */
import {
  abandonConfirmed,
  adminFlowReducer,
  buildDashboard,
  canRegisterA01,
  createAdminState,
  createBlockReason,
  stepDate,
} from '../src/flow/adminFlowReducer';
import { routeFor, ROUTES } from '../src/flow/roleRoute';

const TODAY = { y: 2026, m: 12, d: 8 };
const active = (mode, extra = {}) => ({
  eventId: `Test${mode}Event`.padEnd(22, '0'),
  mode,
  deviceCode: mode === 'admin' ? 'A01' : 'A03',
  state: 'open',
  name: 'Test Event',
  eventDate: '2026-12-08',
  minAge: 18,
  ...extra,
});

describe('routeFor(getActiveEvent()) (PD-082)', () => {
  it.each([
    ['null', null],
    ['undefined', undefined],
    ['not an object', 'x'],
  ])('no active event (%s) -> chooser', (_, value) => {
    expect(routeFor(value)).toEqual({ route: ROUTES.CHOOSER, event: null });
  });

  it("mode 'admin' -> admin home", () => {
    const e = active('admin');
    expect(routeFor(e)).toEqual({ route: ROUTES.ADMIN, event: e });
  });

  it("mode 'agent' -> agent flow", () => {
    const e = active('agent');
    expect(routeFor(e)).toEqual({ route: ROUTES.AGENT, event: e });
  });

  it('unknown mode -> agent flow (least privilege, never the chooser)', () => {
    expect(routeFor(active('root')).route).toBe(ROUTES.AGENT);
    expect(routeFor({}).route).toBe(ROUTES.AGENT);
  });
});

const reduce = (state, ...actions) => actions.reduce(adminFlowReducer, state);
const routed = (route, event = null, unlocked = false) =>
  reduce(createAdminState({ today: TODAY }), {
    type: 'ROUTE',
    route,
    event,
    unlocked,
  });
const creating = () =>
  reduce(routed(ROUTES.CHOOSER), { type: 'CHOOSE_CREATE' });
const home = (state = 'open') =>
  reduce(routed(ROUTES.ADMIN, active('admin'), true), {
    type: 'DASHBOARD',
    dashboard: { state, devices: [], total: 0 },
  });
const pinKeys = pin => [...pin, 'ok'].map(key => ({ type: 'PIN_KEY', key }));
/** OK pressed: the native call is made, then PIN_SENT. */
const send = (state, pin) => {
  const s = reduce(state, ...pinKeys(pin));
  return s.pinCheck && s.pinCheck.pin
    ? reduce(s, { type: 'PIN_SENT', id: s.pinCheck.id })
    : s;
};
const answer = (state, outcome) =>
  reduce(state, { type: 'PIN_RESULT', id: state.pinCheck.id, outcome });
const OK = { status: 'ok' };

describe('loading and routing', () => {
  it('starts on loading until the active event is read', () => {
    expect(createAdminState({ today: TODAY }).screen).toBe('loading');
    expect(routed(ROUTES.CHOOSER).screen).toBe('chooser');
    // PD-086 AC5b: an admin event opens on the admin PIN lock.
    expect(routed(ROUTES.ADMIN, active('admin'))).toMatchObject({
      screen: 'adminPin',
      adminPurpose: 'unlock',
      role: 'admin',
    });
    // Right after creation only: admin home.
    expect(routed(ROUTES.ADMIN, active('admin'), true).screen).toBe('home');
    expect(routed(ROUTES.AGENT, active('agent'))).toMatchObject({
      screen: 'agent',
      role: 'agent',
    });
  });
});

describe('create event form (PD-083), A4 createEvent config shape', () => {
  it('starts with the domain defaults: today, 18, cap 1, ticket only', () => {
    const s = creating();
    expect(s.screen).toBe('create');
    expect(s.form).toEqual({
      name: '',
      eventDate: '2026-12-08',
      minAge: 18,
      cap: 1,
      display: 'ticket',
      supervisorContact: null,
    });
    expect(s.formAck).toBe(false);
  });

  it('Create is blocked: name first, then the D-18 acknowledgement', () => {
    let s = creating();
    expect(createBlockReason(s)).toBe('event_name_required');
    s = reduce(s, { type: 'FORM_NAME', value: '   ' });
    expect(createBlockReason(s)).toBe('event_name_required');
    s = reduce(s, { type: 'FORM_NAME', value: ' Test Event ' });
    expect(createBlockReason(s)).toBe('ack');
    expect(reduce(s, { type: 'CREATE_START' })).toBe(s);
    s = reduce(s, { type: 'FORM_ACK' });
    expect(createBlockReason(s)).toBeNull();
    s = reduce(s, { type: 'FORM_ACK' });
    expect(createBlockReason(s)).toBe('ack');
  });

  it('a too long or invalid name blocks even with the ack', () => {
    const acked = reduce(creating(), { type: 'FORM_ACK' });
    expect(
      createBlockReason(
        reduce(acked, { type: 'FORM_NAME', value: 'x'.repeat(61) }),
      ),
    ).toBe('event_name_too_long');
    expect(
      createBlockReason(
        reduce(acked, {
          type: 'FORM_NAME',
          value: `a${String.fromCharCode(0x200f)}b`,
        }),
      ),
    ).toBe('event_name_invalid');
  });

  it('CREATE_START hands exactly the A4 config to createEvent', () => {
    const s = reduce(
      creating(),
      { type: 'FORM_NAME', value: '  Test Event  ' },
      { type: 'FORM_ACK' },
      { type: 'CREATE_START' },
    );
    // The admin and supervisor PINs come first (PD-083 AC1).
    expect(s).toMatchObject({ screen: 'newPin', newPinFor: 'createAdmin' });
    expect(s.pendingConfig).toEqual({
      name: 'Test Event',
      eventDate: '2026-12-08',
      minAge: 18,
      cap: 1,
      display: 'ticket',
      supervisorContact: null,
    });
  });

  it('CREATE_FAILED returns to the form with the A4 code, form kept', () => {
    const s = reduce(
      creating(),
      { type: 'FORM_NAME', value: 'Test Event' },
      { type: 'FORM_ACK' },
      { type: 'CREATE_START' },
      ...pinKeys('1357'),
      ...pinKeys('1357'),
      ...pinKeys('2468'),
      ...pinKeys('2468'),
      { type: 'CREATE_FAILED', code: 'E_DEVICE_NOT_SECURE' },
    );
    expect(s.screen).toBe('create');
    expect(s.pendingPins).toBeNull();
    expect(s.createError).toBe('E_DEVICE_NOT_SECURE');
    expect(s.form.name).toBe('Test Event');
    expect(s.pendingConfig).toBeNull();
  });

  it('minimum age steps within the domain bounds (1..120)', () => {
    let s = reduce(creating(), { type: 'FORM_AGE', delta: 1 });
    expect(s.form.minAge).toBe(19);
    for (let i = 0; i < 200; i += 1) {
      s = reduce(s, { type: 'FORM_AGE', delta: -1 });
    }
    expect(s.form.minAge).toBe(1);
    for (let i = 0; i < 200; i += 1) {
      s = reduce(s, { type: 'FORM_AGE', delta: 1 });
    }
    expect(s.form.minAge).toBe(120);
  });

  it("'ticket_name' needs the second confirmation (PD-083 AC2)", () => {
    let s = reduce(creating(), { type: 'FORM_DISPLAY', value: 'ticket_name' });
    expect(s.askNames).toBe(true);
    expect(s.form.display).toBe('ticket');
    expect(reduce(s, { type: 'NAMES_CANCEL' }).form.display).toBe('ticket');
    s = reduce(s, { type: 'NAMES_CONFIRM' });
    expect(s.askNames).toBe(false);
    expect(s.form.display).toBe('ticket_name');
    s = reduce(s, { type: 'FORM_DISPLAY', value: 'ticket' });
    expect(s.form.display).toBe('ticket');
  });

  it("date picker: wrap, clamp, use or cancel; stored as 'YYYY-MM-DD'", () => {
    let s = reduce(creating(), { type: 'DATE_OPEN' });
    expect(s.dateDraft).toEqual(TODAY);
    s = reduce(s, { type: 'DATE_STEP', part: 'm', delta: 1 });
    expect(s.dateDraft).toEqual({ y: 2026, m: 1, d: 8 });
    expect(reduce(s, { type: 'DATE_CANCEL' }).form.eventDate).toBe(
      '2026-12-08',
    );
    s = reduce(s, { type: 'DATE_USE' });
    expect(s.form.eventDate).toBe('2026-01-08');
    expect(s.dateDraft).toBeNull();
  });

  it('stepDate', () => {
    expect(stepDate({ y: 2026, m: 1, d: 31 }, 'm', 1, TODAY)).toEqual({
      y: 2026,
      m: 2,
      d: 28,
    });
    expect(stepDate({ y: 2026, m: 3, d: 1 }, 'd', -1, TODAY)).toEqual({
      y: 2026,
      m: 3,
      d: 31,
    });
    expect(stepDate({ y: 2031, m: 3, d: 1 }, 'y', 1, TODAY).y).toBe(2031);
    expect(stepDate({ y: 2025, m: 3, d: 1 }, 'y', -1, TODAY).y).toBe(2025);
  });

  it('Back from the form discards it (nothing created, PD-082 AC2)', () => {
    const s = reduce(
      creating(),
      { type: 'FORM_NAME', value: 'Test Event' },
      { type: 'BACK' },
    );
    expect(s.screen).toBe('chooser');
    expect(s.form).toBeNull();
  });
});

describe('admin home (PD-086, D-33)', () => {
  it('buildDashboard joins getActiveEvent, getCounts and getPairedDevices', () => {
    const d = buildDashboard(
      active('admin'),
      {
        accepted: 60,
        refusedByReason: {},
        perDevice: [
          { deviceCode: 'A01', accepted: 3 },
          { deviceCode: 'A02', accepted: 54 },
          { deviceCode: 'A04', accepted: 3 },
        ],
      },
      [
        { deviceCode: 'A02', state: 'active', lastImportAt: 1000 },
        { deviceCode: 'A03', state: 'pending', lastImportAt: null },
        { deviceCode: 'A04', state: 'revoked', lastImportAt: 5 },
        { deviceCode: 'A05', state: 'discarded', lastImportAt: null },
      ],
    );
    expect(d).toEqual({
      name: 'Test Event',
      eventDate: '2026-12-08',
      state: 'open',
      total: 60,
      devices: [
        { code: 'A01', count: 3, lastImportAt: null, self: true },
        { code: 'A02', count: 54, lastImportAt: 1000, self: false },
        { code: 'A03', count: 0, lastImportAt: null, self: false },
      ],
    });
  });

  it('Register as A01 opens the agent flow, except during draw and hand-over', () => {
    expect(reduce(home(), { type: 'REGISTER_A01' }).screen).toBe('agent');
    for (const state of ['draw', 'handover']) {
      expect(canRegisterA01({ state })).toBe(false);
      expect(reduce(home(state), { type: 'REGISTER_A01' }).screen).toBe('home');
    }
    expect(canRegisterA01(null)).toBe(false);
    expect(canRegisterA01({ state: 'closed' })).toBe(true);
  });

  it('EXIT_A01 asks the admin PIN (AC5b); an agent device cannot', () => {
    const a01 = reduce(home(), { type: 'REGISTER_A01' });
    expect(reduce(a01, { type: 'EXIT_A01' })).toMatchObject({
      screen: 'adminPin',
      adminPurpose: 'unlock',
    });
    const agent = routed(ROUTES.AGENT, active('agent'));
    expect(reduce(agent, { type: 'EXIT_A01' }).screen).toBe('agent');
    expect(reduce(agent, { type: 'REGISTER_A01' }).screen).toBe('agent');
  });
});

describe('supervisor PIN per privileged call (PD-070 AC4, A4 §11.1)', () => {
  const tools = () => reduce(home(), { type: 'TOOLS' });

  it('the tools menu opens without a PIN; the lookup reset asks for it', () => {
    let s = tools();
    expect(s.screen).toBe('tools');
    s = reduce(s, { type: 'LOOKUP_REQUEST' });
    expect(s).toMatchObject({ screen: 'supPin', pending: 'lookup' });
    s = reduce(s, ...pinKeys('1234'));
    expect(s.pinCheck).toMatchObject({ purpose: 'supervisor', pin: '1234' });
    expect(s.pin).toBe('');
    s = reduce(s, { type: 'PIN_SENT', id: s.pinCheck.id });
    expect(JSON.stringify(s)).not.toContain('1234');
    const ok = answer(s, OK);
    expect(ok).toMatchObject({
      screen: 'tools',
      lookupBusy: true,
      pinCheck: null,
      pending: null,
    });
    // One call per PIN: the next reset asks again.
    const done = reduce(ok, { type: 'LOOKUP_RESET_DONE', ok: true });
    expect(done.toolsNotice).toBe('lookupDone');
    expect(reduce(done, { type: 'LOOKUP_REQUEST' }).screen).toBe('supPin');
  });

  it('a wrong PIN is refused; a locked verifier shows the wait', () => {
    let s = send(reduce(tools(), { type: 'LOOKUP_REQUEST' }), '1234');
    const wrong = answer(s, { status: 'wrong' });
    expect(wrong).toMatchObject({
      screen: 'supPin',
      pinCheck: null,
      pinError: { kind: 'wrong' },
      lookupBusy: false,
    });
    s = send(wrong, '1234');
    const locked = answer(s, { status: 'wait', retryAfterSec: 25 });
    expect(locked).toMatchObject({ pinWait: { sec: 25 }, pinError: null });
  });

  it('Cancel on the PIN returns to the asking screen; nothing runs', () => {
    const s = reduce(tools(), { type: 'LOOKUP_REQUEST' }, { type: 'BACK' });
    expect(s).toMatchObject({ screen: 'tools', pending: null });
    expect(s.lookupBusy).toBe(false);
  });

  it('auth expired before the call: the tools say so', () => {
    const s = reduce(tools(), {
      type: 'LOOKUP_RESET_DONE',
      ok: false,
      code: 'E_AUTH_REQUIRED',
    });
    expect(s.toolsNotice).toBe('authRequired');
  });

  it('no more than 6 digits; a result without a pending check is ignored', () => {
    const s = reduce(
      tools(),
      { type: 'LOOKUP_REQUEST' },
      ...[...'12345678'].map(key => ({ type: 'PIN_KEY', key })),
    );
    expect(s.pin).toBe('123456');
    expect(reduce(s, { type: 'PIN_RESULT', id: 1, outcome: OK }).screen).toBe(
      'supPin',
    );
  });

  it('background on the admin phone: the admin PIN lock, typed PIN dropped', () => {
    const s = reduce(
      tools(),
      { type: 'LOOKUP_REQUEST' },
      { type: 'PIN_KEY', key: '1' },
      { type: 'BACKGROUND' },
    );
    expect(s).toMatchObject({
      screen: 'adminPin',
      adminPurpose: 'unlock',
      pin: '',
      pending: null,
    });
  });

  it('background on an agent device leaves the supervisor screens', () => {
    const s = reduce(
      routed(ROUTES.AGENT, active('agent')),
      { type: 'TOOLS' },
      { type: 'LOOKUP_REQUEST' },
      { type: 'PIN_KEY', key: '1' },
      { type: 'BACKGROUND' },
    );
    expect(s).toMatchObject({ screen: 'agent', pin: '', pending: null });
  });
});

describe('abandon (PD-092)', () => {
  const agentTools = () =>
    reduce(routed(ROUTES.AGENT, active('agent')), { type: 'TOOLS' });

  it('admin: not available in V1 (OQ-34 / D-37)', () => {
    const s = reduce(home(), { type: 'TOOLS' }, { type: 'ABANDON_OPEN' });
    expect(s.screen).toBe('tools');
    expect(s.toolsNotice).toBe('abandonLater');
  });

  it('agent: typed device code, then the supervisor PIN, then the call', () => {
    let s = reduce(agentTools(), { type: 'ABANDON_OPEN' });
    expect(s.screen).toBe('abandon');
    expect(reduce(s, { type: 'ABANDON_REQUEST' }).screen).toBe('abandon');
    s = reduce(s, { type: 'ABANDON_TYPE', value: 'A0' });
    expect(reduce(s, { type: 'ABANDON_REQUEST' }).screen).toBe('abandon');
    s = reduce(s, { type: 'ABANDON_TYPE', value: ' a03 ' });
    s = reduce(s, { type: 'ABANDON_REQUEST' });
    expect(s).toMatchObject({ screen: 'supPin', pending: 'abandon' });
    expect(reduce(s, { type: 'BACK' }).screen).toBe('abandon');
    s = answer(send(s, '2468'), OK);
    expect(s).toMatchObject({ screen: 'abandon', abandonBusy: true });
    expect(reduce(s, { type: 'BACK' })).toBe(s);
    s = reduce(s, { type: 'ABANDON_FAILED', code: 'E_AUTH_REQUIRED' });
    expect(s.abandonBusy).toBe(false);
    expect(s.abandonError).toBe('E_AUTH_REQUIRED');
  });

  it('abandonConfirmed', () => {
    expect(abandonConfirmed('A03', 'A03')).toBe(true);
    expect(abandonConfirmed('a 0 3', 'A03')).toBe(true);
    expect(abandonConfirmed('A02', 'A03')).toBe(false);
    expect(abandonConfirmed('', null)).toBe(false);
  });
});

describe('admin PIN lock and PINs (PD-086 AC5b, PD-070 AC2/AC7)', () => {
  const locked = () => routed(ROUTES.ADMIN, active('admin'));

  it('unlock: wrong, wait, then admin home; the PIN leaves state at the call', () => {
    let s = send(locked(), '1234');
    expect(s.pinCheck).toEqual({ id: 1, purpose: 'unlock' });
    expect(JSON.stringify(s)).not.toContain('1234');
    s = answer(s, { status: 'wrong' });
    expect(s).toMatchObject({
      screen: 'adminPin',
      pinError: { kind: 'wrong' },
    });
    s = answer(send(s, '1234'), { status: 'wait', retryAfterSec: 60 });
    expect(s.pinWait).toEqual({ sec: 60 });
    s = answer(send(s, '1357'), OK);
    expect(s).toMatchObject({ screen: 'home', pinCheck: null, pin: '' });
  });

  it('no Back from the lock', () => {
    const s = locked();
    expect(reduce(s, { type: 'BACK' })).toBe(s);
  });

  it('create: admin PIN twice, supervisor PIN twice, then creating', () => {
    let s = reduce(
      creating(),
      { type: 'FORM_NAME', value: 'Test Event' },
      { type: 'FORM_ACK' },
      { type: 'CREATE_START' },
      ...pinKeys('1357'),
    );
    expect(s).toMatchObject({
      newPinFor: 'createAdmin',
      newPinStep: 'confirm',
    });
    s = reduce(s, ...pinKeys('1358'));
    expect(s).toMatchObject({
      newPinFor: 'createAdmin',
      newPinStep: 'enter',
      pinError: { kind: 'mismatch' },
      newPin: null,
    });
    s = reduce(s, ...pinKeys('1357'), ...pinKeys('1357'));
    expect(s).toMatchObject({ newPinFor: 'createSup', createAdminPin: '1357' });
    s = reduce(s, ...pinKeys('2468'), ...pinKeys('2468'));
    expect(s).toMatchObject({
      screen: 'creating',
      pendingPins: { admin: '1357', supervisor: '2468' },
      createAdminPin: null,
      newPin: null,
    });
    // Sent to createEvent: dropped at once.
    s = reduce(s, { type: 'CREATE_SENT' });
    expect(JSON.stringify(s)).not.toMatch(/1357|2468/);
    // Same PIN for both: native E_PIN_REUSED, start the PINs again.
    s = reduce(s, { type: 'CREATE_FAILED', code: 'E_PIN_REUSED' });
    expect(s).toMatchObject({
      screen: 'newPin',
      newPinFor: 'createAdmin',
      pinError: { kind: 'reused' },
    });
    expect(s.pendingConfig).toBeTruthy();
  });

  it('background during the create PINs drops them, back to the form', () => {
    const s = reduce(
      creating(),
      { type: 'FORM_NAME', value: 'Test Event' },
      { type: 'FORM_ACK' },
      { type: 'CREATE_START' },
      ...pinKeys('1357'),
      { type: 'BACKGROUND' },
    );
    expect(s).toMatchObject({ screen: 'create', newPin: null, pin: '' });
    expect(s.form.name).toBe('Test Event');
  });

  it('change: new PIN twice, then the current PIN; refused current keeps the new PIN', () => {
    let s = reduce(home(), { type: 'CHANGE_ADMIN_PIN' });
    expect(s).toMatchObject({ screen: 'newPin', newPinFor: 'adminChange' });
    s = reduce(s, ...pinKeys('8642'), ...pinKeys('8642'));
    expect(s).toMatchObject({
      screen: 'adminPin',
      adminPurpose: 'change',
      newPin: '8642',
    });
    s = send(s, '1111');
    expect(s.pinCheck).toEqual({ id: s.pinCheck.id, purpose: 'change' });
    s = answer(s, { status: 'wrong' });
    expect(s).toMatchObject({ screen: 'adminPin', newPin: '8642' });
    const ok = answer(send(s, '1357'), OK);
    expect(ok).toMatchObject({
      screen: 'home',
      homeNotice: 'pinChanged',
      newPin: null,
    });
    const reused = answer(send(s, '1357'), {
      status: 'error',
      code: 'E_PIN_REUSED',
    });
    expect(reused).toMatchObject({
      screen: 'newPin',
      newPinFor: 'adminChange',
      pinError: { kind: 'reused' },
      newPin: null,
    });
    const paused = answer(send(s, '1357'), {
      status: 'error',
      code: 'E_PIN_LOCKED',
    });
    expect(paused.pinError).toEqual({ kind: 'paused' });
    // Cancel from the current-PIN step: admin home, nothing kept.
    expect(reduce(s, { type: 'BACK' })).toMatchObject({
      screen: 'home',
      newPin: null,
    });
  });

  it('a read failure: the unavailable screen, no route', () => {
    const s = reduce(createAdminState({ today: TODAY }), {
      type: 'UNAVAILABLE',
      variant: 'notSecure',
    });
    expect(s).toMatchObject({
      screen: 'unavailable',
      unavailable: 'notSecure',
      role: null,
      event: null,
    });
  });
});

describe('security review follow-ups (L2, L3, L4)', () => {
  it('L2: A01 cannot open the tools from the agent flow (no way round the admin PIN)', () => {
    const a01 = reduce(home(), { type: 'REGISTER_A01' });
    expect(a01.screen).toBe('agent');
    const s = reduce(a01, { type: 'TOOLS' });
    expect(s).toBe(a01);
    // Even if it got there, Done could only lead to admin home: it cannot.
    expect(reduce(s, { type: 'BACK' }).screen).toBe('agent');
    // An agent device still opens its tools.
    expect(
      reduce(routed(ROUTES.AGENT, active('agent')), { type: 'TOOLS' }).screen,
    ).toBe('tools');
  });

  it('L3: a wait on the current admin PIN drops the new PIN', () => {
    let s = reduce(
      home(),
      { type: 'CHANGE_ADMIN_PIN' },
      ...pinKeys('8642'),
      ...pinKeys('8642'),
    );
    expect(s.newPin).toBe('8642');
    s = answer(send(s, '1111'), { status: 'wait', retryAfterSec: 30 });
    expect(s).toMatchObject({
      screen: 'newPin',
      newPinFor: 'adminChange',
      newPin: null,
      pinWait: { sec: 30 },
    });
    expect(JSON.stringify(s)).not.toContain('8642');
  });

  it('L3/M2: IDLE drops a new admin PIN (back to the lock)', () => {
    const s = reduce(
      home(),
      { type: 'CHANGE_ADMIN_PIN' },
      ...pinKeys('8642'),
      ...pinKeys('8642'),
      { type: 'IDLE' },
    );
    expect(s).toMatchObject({
      screen: 'adminPin',
      adminPurpose: 'unlock',
      newPin: null,
    });
  });

  it('L4: background while creating -> the new event opens on the admin PIN', () => {
    let s = reduce(
      creating(),
      { type: 'FORM_NAME', value: 'Test Event' },
      { type: 'FORM_ACK' },
      { type: 'CREATE_START' },
      ...pinKeys('1357'),
      ...pinKeys('1357'),
      ...pinKeys('2468'),
      ...pinKeys('2468'),
      { type: 'CREATE_SENT' },
    );
    expect(s.screen).toBe('creating');
    const uninterrupted = reduce(s, {
      type: 'ROUTE',
      route: ROUTES.ADMIN,
      event: active('admin'),
      unlocked: true,
    });
    expect(uninterrupted.screen).toBe('home');
    s = reduce(s, { type: 'BACKGROUND' });
    expect(s).toMatchObject({ screen: 'creating', createInterrupted: true });
    const routedAfter = reduce(s, {
      type: 'ROUTE',
      route: ROUTES.ADMIN,
      event: active('admin'),
      unlocked: true,
    });
    expect(routedAfter).toMatchObject({
      screen: 'adminPin',
      adminPurpose: 'unlock',
      createInterrupted: false,
    });
  });
});
