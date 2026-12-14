/**
 * PD-037 / PD-063 / PD-019 / PD-038 — Agent flow, end to end in JS with the
 * DEV demo scan source, the DEV fakes of the native modules (same
 * semantics as PakStore / PakAuth) and fake timers. Fictitious data only
 * (D-7): IDs 99999-…, design names, PINs 1234 (agent) / 2468 (supervisor).
 */
import React from 'react';
import { StyleSheet } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import AgentFlow from '../src/flow/AgentFlow';
import { fixedClock } from '../src/flow/clock';
import { createDemoScanSource, DEMO_TIMINGS } from '../src/flow/demoScanSource';
import { STRINGS } from '../src/i18n/strings';
import { fillTemplate } from '../src/ui/Tpl';
import {
  AGENT_EVENT_ID,
  agentSession,
  allText,
  byId,
  fakePhone,
  flush,
  has,
  press,
  pressable,
  render,
  SUPERVISOR_PIN,
  testEvent,
  textNodes,
  unlock,
} from '../test-utils/flow';

const { act } = ReactTestRenderer;
const EN = STRINGS.en;
const UR = STRINGS.ur;

function fakeLogger() {
  const records = [];
  const rec = level => (event, fields) =>
    records.push({ level, event, fields });
  return { records, info: rec('info'), warn: rec('warn'), error: rec('error') };
}

/** An agent phone (A03) whose 127 earlier registrations end at seq 427. */
const seededPhone = (extra = {}) =>
  fakePhone({
    events: [
      testEvent(AGENT_EVENT_ID, 'agent', {
        name: 'Test Event',
        seq: 427,
        perDevice: { A03: 127 },
        ...extra,
      }),
    ],
    active: AGENT_EVENT_ID,
  });

async function mountFlow({
  scenario = 'cnic',
  lang = 'en',
  phone = seededPhone(),
  wrapSession = x => x,
  ...rest
} = {}) {
  const logger = fakeLogger();
  const session = wrapSession(await agentSession(phone.services));
  const renderer = await render(
    <AgentFlow
      lang={lang}
      session={session}
      scanSource={createDemoScanSource({
        scenario,
        issueRef: session.devIssueScanRef,
      })}
      clock={fixedClock({ y: 2026, m: 12, d: 8 })}
      logger={logger}
      {...rest}
    />,
  );
  await flush();
  return { renderer, logger, phone, session };
}

async function advance(ms) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
  await flush();
}

const textOf = (renderer, testID) =>
  textNodes(renderer)
    .filter(n => n.node.props.testID === testID)
    .map(n => n.text)
    .join('');

const disabled = (renderer, testID) =>
  !!pressable(renderer, testID).props.accessibilityState?.disabled ||
  renderer.root.findAll(
    n => n.props.testID === testID && n.props.disabled === true,
  ).length > 0;

/** Start -> scanner -> wait for the demo result. */
async function scanToResult(renderer) {
  await press(renderer, 'start-scan');
  await advance(DEMO_TIMINGS.result);
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('happy path (CNIC) and queue mode', () => {
  it('PIN -> Start -> Scan -> Confirm -> presence -> Ticket -> back to Scan', async () => {
    const { renderer, logger } = await mountFlow();
    expect(has(renderer, 'pin-screen-agent')).toBe(true);
    await unlock(renderer);
    expect(textOf(renderer, 'today-count')).toBe('127');

    await press(renderer, 'start-scan');
    expect(has(renderer, 'guide-whole')).toBe(true);
    await advance(DEMO_TIMINGS.closer);
    expect(has(renderer, 'guide-closer')).toBe(true);
    await advance(DEMO_TIMINGS.found - DEMO_TIMINGS.closer);
    expect(has(renderer, 'card-found')).toBe(true);
    await advance(DEMO_TIMINGS.capture - DEMO_TIMINGS.found);
    expect(has(renderer, 'guide-got')).toBe(true);
    await advance(DEMO_TIMINGS.result - DEMO_TIMINGS.capture);

    expect(has(renderer, 'confirm-screen')).toBe(true);
    expect(has(renderer, 'field-id-chip-fixed')).toBe(true);
    expect(textOf(renderer, 'field-id-value')).toBe('99999-1234567-1');
    expect(allText(renderer)).toContain(fillTemplate(EN.adult, 18));
    expect(allText(renderer)).not.toMatch(/verified/i);

    // D-28: Confirm stays disabled until the presence box is ticked.
    expect(disabled(renderer, 'confirm-button')).toBe(true);
    expect(textOf(renderer, 'confirm-block-reason')).toBe('');
    expect(allText(renderer)).toContain(EN.blockedPresence);
    await press(renderer, 'confirm-presence');
    expect(disabled(renderer, 'confirm-button')).toBe(false);
    expect(has(renderer, 'confirm-block-reason')).toBe(false);

    await press(renderer, 'confirm-button');
    expect(has(renderer, 'ticket-screen')).toBe(true);
    expect(textOf(renderer, 'ticket-number')).toBe('#A03-0428');
    expect(textOf(renderer, 'ticket-countdown')).toBe('2');
    await advance(1000);
    expect(textOf(renderer, 'ticket-countdown')).toBe('1');
    await advance(1000);
    expect(has(renderer, 'scanner-screen')).toBe(true);
    expect(has(renderer, 'guide-whole')).toBe(true);

    expect(logger.records).toEqual([
      {
        level: 'info',
        event: 'registration_saved',
        fields: { ticketNumber: 'A03-0428' },
      },
    ]);
  });

  it('the start count follows registrations', async () => {
    const { renderer } = await mountFlow();
    await unlock(renderer);
    await scanToResult(renderer);
    await press(renderer, 'confirm-presence');
    await press(renderer, 'confirm-button');
    await press(renderer, 'ticket-next');
    await press(renderer, 'scanner-close');
    expect(textOf(renderer, 'today-count')).toBe('128');
  });

  it('the shutter captures without waiting for auto-capture', async () => {
    const { renderer } = await mountFlow();
    await unlock(renderer);
    await press(renderer, 'start-scan');
    await press(renderer, 'scanner-shutter');
    expect(has(renderer, 'guide-got')).toBe(true);
    await advance(DEMO_TIMINGS.shutter);
    expect(has(renderer, 'confirm-screen')).toBe(true);
  });
});

describe('NICOP: flip, back, blocked on DOB, edit DOB', () => {
  it('confirm is blocked on DOB until the date is set on the sheet', async () => {
    const { renderer } = await mountFlow({ scenario: 'nicop' });
    await unlock(renderer);
    await scanToResult(renderer);
    expect(has(renderer, 'flip-screen')).toBe(true);
    await press(renderer, 'flip-scan-back');
    expect(has(renderer, 'scanner-screen')).toBe(true);
    const back = byId(renderer, 'side-back').find(
      n => typeof n.type === 'string',
    );
    expect(StyleSheet.flatten(back.props.style).backgroundColor).toBe(
      '#FFFFFF',
    );
    await advance(DEMO_TIMINGS.result);
    expect(has(renderer, 'confirm-screen')).toBe(true);

    await press(renderer, 'confirm-presence');
    expect(disabled(renderer, 'confirm-button')).toBe(true);
    expect(allText(renderer)).toContain(EN.blockedDob);
    expect(has(renderer, 'field-dob-chip-check')).toBe(true);
    expect(has(renderer, 'field-relation-chip-check')).toBe(true);

    await press(renderer, 'field-relation-husband');
    expect(has(renderer, 'field-relation-chip-edited')).toBe(true);
    expect(allText(renderer)).toContain(EN.f_husband);

    await press(renderer, 'field-dob');
    expect(has(renderer, 'dob-sheet')).toBe(true);
    expect(textOf(renderer, 'dob-d-value')).toBe('14');
    expect(textOf(renderer, 'dob-m-value')).toBe('03');
    expect(textOf(renderer, 'dob-y-value')).toBe('1990');
    await press(renderer, 'dob-d-up');
    expect(textOf(renderer, 'dob-d-value')).toBe('15');
    await press(renderer, 'dob-use');
    expect(has(renderer, 'dob-sheet')).toBe(false);
    expect(has(renderer, 'field-dob-chip-edited')).toBe(true);
    expect(textOf(renderer, 'field-dob-value')).toBe('15/03/1990');
    expect(disabled(renderer, 'confirm-button')).toBe(false);
  });

  it('cancel on the DOB sheet keeps the field unchanged', async () => {
    const { renderer } = await mountFlow({ scenario: 'nicop' });
    await unlock(renderer);
    await scanToResult(renderer);
    await press(renderer, 'flip-skip-back');
    await press(renderer, 'field-dob');
    await press(renderer, 'dob-y-down');
    await press(renderer, 'dob-cancel');
    expect(has(renderer, 'field-dob-chip-check')).toBe(true);
    expect(textOf(renderer, 'field-dob-value')).toBe('14/03/1990');
  });
});

describe('duplicate alert before the form', () => {
  it('dup: ticket and device only', async () => {
    const { renderer, logger } = await mountFlow({ scenario: 'dup' });
    await unlock(renderer);
    await scanToResult(renderer);
    expect(has(renderer, 'duplicate-screen')).toBe(true);
    expect(has(renderer, 'confirm-screen')).toBe(false);
    expect(allText(renderer)).toContain(EN.dupTitle);
    expect(textOf(renderer, 'dup-ticket')).toBe('#0193');
    expect(textOf(renderer, 'dup-device')).toBe('A01');
    expect(allText(renderer)).not.toMatch(/99999|Naqli|Ayesha/);
    expect(logger.records).toEqual([
      {
        level: 'info',
        event: 'duplicate_found',
        fields: { ticketNumber: 193, deviceCode: 'A01' },
      },
    ]);
    await press(renderer, 'dup-next');
    expect(has(renderer, 'scanner-screen')).toBe(true);
  });

  it('rescan: "just now" variant', async () => {
    const { renderer } = await mountFlow({ scenario: 'rescan' });
    await unlock(renderer);
    await scanToResult(renderer);
    expect(allText(renderer)).toContain(EN.dupJust);
    expect(textOf(renderer, 'dup-ticket')).toBe('#0427');
    await press(renderer, 'dup-supervisor');
    expect(has(renderer, 'pin-screen-supervisor')).toBe(true);
  });
});

describe('refusals (nothing saved, reason code only logged)', () => {
  it.each([
    ['minor', 'under18', fillTemplate(EN.r_under18, 18), 'under_majority_age'],
    ['expired', 'expired', EN.r_expired, 'card_expired'],
  ])('%s -> refusal %s', async (scenario, reason, text, code) => {
    const { renderer, logger, phone } = await mountFlow({ scenario });
    await unlock(renderer);
    await scanToResult(renderer);
    await press(renderer, 'confirm-presence');
    await press(renderer, 'confirm-button');
    await flush();
    expect(has(renderer, `refusal-screen-${reason}`)).toBe(true);
    expect(textOf(renderer, 'refusal-text')).toBe(text);
    expect(allText(renderer)).toContain(EN.notSavedNote);
    // No registration; the refusal is recorded natively, reason code only.
    expect(
      await phone.services.pakStore.getCounts(AGENT_EVENT_ID),
    ).toMatchObject({ accepted: 127, refusedByReason: { [code]: 1 } });
    expect(logger.records).toEqual([
      {
        level: 'warn',
        event: 'eligibility_refused',
        fields: { reasonCode: code },
      },
    ]);
  });

  it('minor: the DOB row shows "Under 18"', async () => {
    const { renderer } = await mountFlow({ scenario: 'minor' });
    await unlock(renderer);
    await scanToResult(renderer);
    expect(textOf(renderer, 'field-dob-elig')).toBe('');
    expect(allText(renderer)).toContain(fillTemplate(EN.under18, 18));
  });

  it('photo mismatch (D-28): refusal "photo", no presence tick needed', async () => {
    const { renderer, logger, phone } = await mountFlow();
    await unlock(renderer);
    await scanToResult(renderer);
    await press(renderer, 'confirm-photo-mismatch');
    await flush();
    expect(has(renderer, 'refusal-screen-photo')).toBe(true);
    expect(textOf(renderer, 'refusal-text')).toBe(EN.r_photo);
    expect(
      await phone.services.pakStore.getCounts(AGENT_EVENT_ID),
    ).toMatchObject({
      accepted: 127,
      refusedByReason: { photo_mismatch: 1 },
    });
    expect(logger.records).toEqual([
      {
        level: 'warn',
        event: 'eligibility_refused',
        fields: { reasonCode: 'photo_mismatch' },
      },
    ]);
    await press(renderer, 'refusal-next');
    expect(has(renderer, 'scanner-screen')).toBe(true);
  });
});

describe('majority age comes from the event rules (D-29)', () => {
  const rules21 = {
    majorityAge: 21,
    referenceDateRule: 'event_day',
    leapDayRule: 'mar1',
  };
  // Fictitious 19-year-old: born 2007-03-14, event day 2026-12-08.
  const age19 = ({ side }) =>
    Promise.resolve({
      kind: 'fields',
      side,
      needsBack: false,
      fields: {
        identityNumber: { value: '99999-1234567-1', status: 'proposed' },
        dateOfBirth: { value: '2007-03-14', status: 'proposed' },
        dateOfExpiry: { value: '2031-06-20', status: 'proposed' },
      },
    });

  it('a 30-year-old shows "Adult 21+" (number LTR)', async () => {
    const { renderer } = await mountFlow({ rules: rules21 });
    await unlock(renderer);
    await scanToResult(renderer);
    expect(allText(renderer)).toContain('Adult 21+');
    expect(allText(renderer)).not.toMatch(/18/);
    const n = textNodes(renderer).find(
      x => x.node.props.testID === 'field-dob-elig-n',
    );
    expect(n.text).toBe('21');
    expect(n.style.writingDirection).toBe('ltr');
  });

  it.each(['en', 'ur'])(
    'a 19-year-old is refused with "Under 21" (%s)',
    async lang => {
      const { renderer, logger } = await mountFlow({
        lang,
        rules: rules21,
        scanSource: age19,
      });
      await unlock(renderer);
      await press(renderer, 'start-scan');
      await act(async () => {});
      expect(allText(renderer)).toContain(
        fillTemplate(STRINGS[lang].under18, 21),
      );
      await press(renderer, 'confirm-presence');
      await press(renderer, 'confirm-button');
      expect(has(renderer, 'refusal-screen-under18')).toBe(true);
      expect(textOf(renderer, 'refusal-text')).toBe(
        fillTemplate(STRINGS[lang].r_under18, 21),
      );
      const n = textNodes(renderer).find(
        x => x.node.props.testID === 'refusal-age',
      );
      expect(n.text).toBe('21');
      expect(n.style).toMatchObject({
        writingDirection: 'ltr',
        fontFamily: 'AtkinsonHyperlegible-Bold',
      });
      expect(logger.records).toEqual([
        {
          level: 'warn',
          event: 'eligibility_refused',
          fields: { reasonCode: 'under_majority_age' },
        },
      ]);
    },
  );

  it('the default is the domain event-creation default, 18', async () => {
    const { DEFAULT_RULES } = require('../src/flow/confirmModel');
    const { DEFAULT_MAJORITY_CONFIG } = require('@pakdraw/domain');
    expect(DEFAULT_RULES.majorityAge).toBe(DEFAULT_MAJORITY_CONFIG.majorityAge);
    expect(DEFAULT_RULES.majorityAge).toBe(18);
  });
});

describe('manual entry', () => {
  const typeDigits = async (renderer, s) => {
    for (const k of s) {
      await press(renderer, `man-key-${k}`);
    }
  };

  it('mask, counter, check enabled at 13 digits, then Confirm with missing fields', async () => {
    const { renderer } = await mountFlow();
    await unlock(renderer);
    await press(renderer, 'start-manual');
    expect(has(renderer, 'manual-screen')).toBe(true);
    expect(textOf(renderer, 'manual-left')).toBe('13');
    await typeDigits(renderer, '9999912');
    expect(textOf(renderer, 'manual-typed')).toBe('99999-12');
    expect(textOf(renderer, 'manual-left')).toBe('6');
    expect(disabled(renderer, 'manual-check')).toBe(true);
    await press(renderer, 'man-key-back');
    expect(textOf(renderer, 'manual-typed')).toBe('99999-1');
    await typeDigits(renderer, '2345671');
    expect(textOf(renderer, 'manual-typed')).toBe('99999-1234567-1');
    expect(disabled(renderer, 'manual-check')).toBe(false);
    await press(renderer, 'manual-check');
    await act(async () => {});
    expect(has(renderer, 'confirm-screen')).toBe(true);
    expect(has(renderer, 'field-id-chip-edited')).toBe(true);
    expect(has(renderer, 'field-dob-chip-missing')).toBe(true);
    expect(has(renderer, 'field-gender-chip-missing')).toBe(true);
    await press(renderer, 'confirm-presence');
    expect(allText(renderer)).toContain(EN.blockedDob);
  });

  const lookup = async renderer => {
    await press(renderer, 'start-manual');
    await flush();
    await typeDigits(renderer, '9999912345671');
    await press(renderer, 'manual-check');
    await flush();
  };

  it('3 lookups, then locked natively; only the supervisor PIN resets it (PD-038, PD-091 AC1)', async () => {
    const { renderer, phone } = await mountFlow();
    await unlock(renderer);
    for (let i = 0; i < 3; i += 1) {
      await press(renderer, 'start-manual');
      await flush();
      expect(textOf(renderer, 'manual-remaining')).toContain(String(3 - i));
      await typeDigits(renderer, '9999912345671');
      await press(renderer, 'manual-check');
      await flush();
      expect(has(renderer, 'confirm-screen')).toBe(true);
      await press(renderer, 'confirm-rescan');
      await press(renderer, 'scanner-close');
    }
    await press(renderer, 'start-manual');
    await flush();
    expect(has(renderer, 'manual-locked')).toBe(true);
    expect(allText(renderer)).toContain(EN.manLockTitle);
    expect(allText(renderer)).not.toContain('99999');
    const reset = jest.spyOn(phone.services.pakStore, 'resetManualLookup');
    await press(renderer, 'manual-supervisor');
    expect(has(renderer, 'pin-screen-supervisor')).toBe(true);
    expect(allText(renderer)).toContain(EN.pinResetLookup);
    // The agent PIN alone is refused (PD-070 AC4).
    await unlock(renderer, '1234');
    expect(has(renderer, 'pin-error')).toBe(true);
    expect(allText(renderer)).toContain(EN.pinWrong);
    expect(reset).not.toHaveBeenCalled();
    await unlock(renderer, SUPERVISOR_PIN);
    expect(reset).toHaveBeenCalledTimes(1);
    expect(has(renderer, 'manual-screen')).toBe(true);
    expect(textOf(renderer, 'manual-remaining')).toContain('3');
  });

  it('the lock survives a restart and an agent re-login', async () => {
    const phone = seededPhone();
    const first = await mountFlow({ phone });
    await unlock(first.renderer);
    for (let i = 0; i < 3; i += 1) {
      await lookup(first.renderer);
      await press(first.renderer, 'confirm-rescan');
      await press(first.renderer, 'scanner-close');
    }
    first.renderer.unmount();
    const restarted = { ...phone, services: phone.restart() };
    const { renderer } = await mountFlow({ phone: restarted });
    expect(has(renderer, 'pin-screen-agent')).toBe(true);
    await unlock(renderer);
    await press(renderer, 'start-manual');
    await flush();
    expect(has(renderer, 'manual-locked')).toBe(true);
  });

  it('an Urdu-digit duplicate typed by hand shows the alert, not the form', async () => {
    const { renderer, phone } = await mountFlow();
    await unlock(renderer);
    await scanToResult(renderer);
    await press(renderer, 'confirm-presence');
    await press(renderer, 'confirm-button');
    await flush();
    expect(has(renderer, 'ticket-screen')).toBe(true);
    await press(renderer, 'ticket-next');
    await press(renderer, 'scanner-close');
    await lookup(renderer);
    expect(has(renderer, 'duplicate-screen')).toBe(true);
    expect(textOf(renderer, 'dup-ticket')).toBe('#A03-0428');
    expect(
      (await phone.services.pakStore.getCounts(AGENT_EVENT_ID)).accepted,
    ).toBe(128);
  });

  it('an invalid number shows its own text and stays on manual entry', async () => {
    const { renderer } = await mountFlow({
      wrapSession: s => ({
        ...s,
        manualLookup: () => Promise.resolve({ kind: 'invalid' }),
      }),
    });
    await unlock(renderer);
    await lookup(renderer);
    expect(has(renderer, 'manual-screen')).toBe(true);
    expect(allText(renderer)).toContain(EN.manInvalid);
  });
});

describe('privacy', () => {
  const FIELD_VALUES =
    /99999|Ayesha|Qureshi|Fake Ahmed|14\/03\/1990|20\/06\/2031|عائشہ|قریشی/;

  it('after "Next participant" no previous field value remains in the tree', async () => {
    const { renderer } = await mountFlow();
    await unlock(renderer);
    await scanToResult(renderer);
    expect(allText(renderer)).toMatch(FIELD_VALUES);
    await press(renderer, 'confirm-presence');
    await press(renderer, 'confirm-button');
    expect(allText(renderer)).not.toMatch(FIELD_VALUES);
    await press(renderer, 'ticket-next');
    expect(has(renderer, 'scanner-screen')).toBe(true);
    expect(allText(renderer)).not.toMatch(FIELD_VALUES);
    expect(JSON.stringify(renderer.toJSON())).not.toMatch(FIELD_VALUES);
  });

  it('after a refusal and "Next participant" nothing remains', async () => {
    const { renderer } = await mountFlow({ scenario: 'minor' });
    await unlock(renderer);
    await scanToResult(renderer);
    await press(renderer, 'confirm-photo-mismatch');
    await press(renderer, 'refusal-next');
    expect(JSON.stringify(renderer.toJSON())).not.toMatch(
      /99999|Naqli|Fake Ahmed|02\/11\/2010/,
    );
  });

  it('the logger never receives a field value', async () => {
    const { renderer, logger } = await mountFlow({ scenario: 'expired' });
    await unlock(renderer);
    await scanToResult(renderer);
    await press(renderer, 'confirm-presence');
    await press(renderer, 'confirm-button');
    expect(JSON.stringify(logger.records)).not.toMatch(
      /99999|Naqli|Fake|2024|1990/,
    );
  });
});

describe('Urdu', () => {
  it('numbers, IDs, dates and tickets render inside the Ltr component', async () => {
    const { renderer } = await mountFlow({ lang: 'ur' });
    await unlock(renderer);
    const ltr = id => {
      const node = textNodes(renderer).find(n => n.node.props.testID === id);
      expect(node).toBeTruthy();
      expect(node.style.writingDirection).toBe('ltr');
      expect(node.style.fontFamily).toMatch(/^AtkinsonHyperlegible/);
      return node.text;
    };
    expect(ltr('today-count')).toBe('127');
    expect(ltr('device-badge-code')).toBe('A03');
    expect(allText(renderer)).toContain(UR.scanCard);
    expect(allText(renderer)).not.toContain(EN.scanCard);
    await scanToResult(renderer);
    expect(ltr('field-id-value')).toBe('99999-1234567-1');
    expect(ltr('field-dob-value')).toBe('14/03/1990');
    expect(ltr('field-exp-value')).toBe('20/06/2031');
    // Urdu name stays RTL in Nastaliq.
    const uname = textNodes(renderer).find(
      n => n.node.props.testID === 'field-uname-value',
    );
    expect(uname.style).toMatchObject({
      writingDirection: 'rtl',
      fontFamily: 'NotoNastaliqUrdu',
    });
    await press(renderer, 'confirm-presence');
    await press(renderer, 'confirm-button');
    expect(ltr('ticket-number')).toBe('#A03-0428');
    expect(ltr('ticket-countdown')).toBe('2');
  });

  it('Urdu text is RTL, right-aligned, with the taller line height', async () => {
    const { renderer } = await mountFlow({ lang: 'ur' });
    const title = textNodes(renderer).find(n => n.text === UR.pinTitle);
    expect(title.style).toMatchObject({
      writingDirection: 'rtl',
      fontFamily: 'NotoNastaliqUrdu',
      lineHeight: Math.round(28 * 1.75),
    });
    await unlock(renderer);
    const label = textNodes(renderer).find(n => n.text === UR.todayLabel);
    expect(label.style).toMatchObject({ textAlign: 'right' });
  });

  it('keypads stay LTR (1-2-3 on the left) in Urdu', async () => {
    const { renderer } = await mountFlow({ lang: 'ur' });
    const rows = renderer.root.findAll(
      n =>
        typeof n.type === 'string' &&
        n.props.style &&
        StyleSheet.flatten(n.props.style).columnGap === 8 &&
        n.findAll(m => m.props.testID === 'pin-key-1').length > 0 &&
        n.findAll(m => m.props.testID === 'pin-key-3').length > 0 &&
        n.findAll(m => m.props.testID === 'pin-key-4').length === 0,
    );
    expect(StyleSheet.flatten(rows[0].props.style).flexDirection).toBe('row');
  });
});

describe('security review follow-ups', () => {
  it('F8b: NICOP skip-back (front only) shows no "Matches" chip', async () => {
    const { renderer } = await mountFlow({ scenario: 'nicop' });
    await unlock(renderer);
    await scanToResult(renderer);
    await press(renderer, 'flip-skip-back');
    expect(has(renderer, 'confirm-screen')).toBe(true);
    const ids = renderer.root
      .findAll(n => typeof n.props.testID === 'string')
      .map(n => n.props.testID);
    expect(ids.filter(id => /-chip-match$/.test(id))).toEqual([]);
  });

  it('F8b: after the back pass, fields both sides agree on show "Matches"', async () => {
    const { renderer } = await mountFlow({ scenario: 'nicop' });
    await unlock(renderer);
    await scanToResult(renderer);
    await press(renderer, 'flip-scan-back');
    await advance(DEMO_TIMINGS.result);
    expect(has(renderer, 'field-id-chip-match')).toBe(true);
    expect(has(renderer, 'field-gender-chip-match')).toBe(false);
    expect(has(renderer, 'field-dob-chip-check')).toBe(true);
  });

  it('F2: a rejected manual lookup stays on manual entry, logs a reason code only', async () => {
    const { renderer, logger } = await mountFlow({
      wrapSession: x => ({
        ...x,
        manualLookup: () =>
          Promise.resolve({ kind: 'error', code: 'E_STORE_UNAVAILABLE' }),
      }),
    });
    await unlock(renderer);
    await press(renderer, 'start-manual');
    for (const k of '9999912345671') {
      await press(renderer, `man-key-${k}`);
    }
    await press(renderer, 'manual-check');
    await act(async () => {});
    expect(has(renderer, 'confirm-screen')).toBe(false);
    expect(has(renderer, 'manual-screen')).toBe(true);
    expect(has(renderer, 'manual-not-checked')).toBe(true);
    expect(allText(renderer)).toContain(EN.manNotChecked);
    expect(logger.records).toEqual([
      {
        level: 'error',
        event: 'lookup_completed',
        fields: {
          reasonCode: 'lookup_failed',
          errorCode: 'E_STORE_UNAVAILABLE',
        },
      },
    ]);
  });

  it('F3: background while the save is pending keeps the PIN screen; Start shows "saved"', async () => {
    const { AppState } = require('react-native');
    const listeners = [];
    const spy = jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((type, fn) => {
        listeners.push(fn);
        return { remove: () => {} };
      });
    let release;
    const { renderer } = await mountFlow({
      wrapSession: x => ({
        ...x,
        // The native commit runs, but its result arrives late.
        commit: (ref, birthYear) =>
          new Promise(resolve => {
            release = () => resolve(x.commit(ref, birthYear));
          }),
      }),
    });
    await unlock(renderer);
    await scanToResult(renderer);
    await press(renderer, 'confirm-presence');
    await press(renderer, 'confirm-button');
    expect(has(renderer, 'confirm-screen')).toBe(true);
    await act(async () => listeners.forEach(fn => fn('background')));
    expect(has(renderer, 'pin-screen-agent')).toBe(true);
    await act(async () => release());
    await flush();
    expect(has(renderer, 'pin-screen-agent')).toBe(true);
    expect(has(renderer, 'ticket-screen')).toBe(false);
    await unlock(renderer);
    expect(textOf(renderer, 'banner-saved-ticket')).toBe('#A03-0428');
    expect(textOf(renderer, 'today-count')).toBe('128');
    spy.mockRestore();
  });

  it('F10: the clock is read when Confirm is evaluated, not once per mount', async () => {
    const day = { y: 2026, m: 12, d: 8 };
    const clock = { today: () => ({ ...day }) };
    // Fictitious person who turns 18 on 2026-12-09.
    const scanSource = ({ side }) =>
      Promise.resolve({
        kind: 'fields',
        side,
        needsBack: false,
        fields: {
          identityNumber: { value: '99999-1234567-1', status: 'proposed' },
          dateOfBirth: { value: '2008-12-09', status: 'proposed' },
        },
      });
    const { renderer } = await mountFlow({ clock, scanSource });
    await unlock(renderer);
    day.d = 9; // the event day changes after mount
    await press(renderer, 'start-scan');
    await act(async () => {});
    expect(allText(renderer)).toContain(fillTemplate(EN.adult, 18));
    day.d = 8; // and back before Confirm is pressed
    await press(renderer, 'confirm-presence');
    await press(renderer, 'confirm-button');
    expect(has(renderer, 'refusal-screen-under18')).toBe(true);
  });
});
