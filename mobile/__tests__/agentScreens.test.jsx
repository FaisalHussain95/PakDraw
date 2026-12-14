/**
 * PD-037 — Every agent screen renders in EN and UR (one language at a
 * time), with its key testIDs and strings. Fictitious data only (D-7).
 */
import React from 'react';
import { buildConfirmModel, DEFAULT_RULES } from '../src/flow/confirmModel';
import { mergeSides } from '../src/flow/agentFlowReducer';
import { demoFields } from '../src/flow/demoScanSource';
import { LangProvider } from '../src/i18n/LangContext';
import { fillTemplate } from '../src/ui/Tpl';
import { STRINGS } from '../src/i18n/strings';
import ConfirmScreen from '../src/screens/agent/ConfirmScreen';
import DuplicateScreen from '../src/screens/agent/DuplicateScreen';
import FlipScreen from '../src/screens/agent/FlipScreen';
import ManualEntryScreen, {
  splitManualMask,
} from '../src/screens/agent/ManualEntryScreen';
import PinScreen from '../src/screens/agent/PinScreen';
import RefusalScreen from '../src/screens/agent/RefusalScreen';
import ScannerScreen from '../src/screens/agent/ScannerScreen';
import StartScreen from '../src/screens/agent/StartScreen';
import StoppedScreen from '../src/screens/agent/StoppedScreen';
import TicketScreen from '../src/screens/agent/TicketScreen';
import { allText, has, render, textNodes } from '../test-utils/flow';

const noop = () => {};
const EVENT = { name: 'Community Raffle — Iqbal Park', deviceCode: 'A03' };
const TODAY = { y: 2026, m: 12, d: 8 };
const model = (scenario, edits = {}) =>
  buildConfirmModel(demoFields(scenario), edits, DEFAULT_RULES, TODAY);
/** NICOP after the back (MRZ) pass, merged like the reducer does. */
const nicopBoth = () =>
  buildConfirmModel(
    mergeSides(demoFields('nicop'), demoFields('nicop', 'back')),
    { presence: true },
    DEFAULT_RULES,
    TODAY,
  );
const SCAN = { side: 'front', phase: 'search', guide: 'whole', torch: false };

/** [name, element, testID, string keys that must show] */
const CASES = [
  [
    'pin agent',
    <PinScreen event={EVENT} pinLength={2} onKey={noop} onSupervisor={noop} />,
    'pin-screen-agent',
    ['pinTitle', 'pinHint', 'supervisor'],
  ],
  [
    'pin supervisor',
    <PinScreen
      mode="supervisor"
      event={EVENT}
      pinLength={0}
      onKey={noop}
      onCancel={noop}
    />,
    'pin-screen-supervisor',
    ['supPin', 'pinSupHint', 'cancel'],
  ],
  [
    'start',
    <StartScreen event={EVENT} count={127} />,
    'start-screen',
    ['todayLabel', 'scanCard', 'manualLink'],
  ],
  [
    'start saved',
    <StartScreen event={EVENT} count={127} banner="saved" lastTicket={427} />,
    'banner-saved',
    ['savedBanner'],
  ],
  [
    'start not saved',
    <StartScreen event={EVENT} count={127} banner="notsaved" />,
    'banner-notsaved',
    ['notSavedBanner'],
  ],
  [
    'start reset',
    <StartScreen
      event={EVENT}
      count={127}
      fatalNotice
      onDismissFatalNotice={noop}
    />,
    'fatal-reset-notice',
    ['errTitle', 'errBody'],
  ],
  [
    'scanner',
    <ScannerScreen scan={SCAN} />,
    'scanner-screen',
    ['front', 'back', 'g_whole', 'enterManually', 'autoCap'],
  ],
  [
    'scanner found',
    <ScannerScreen
      scan={{ ...SCAN, phase: 'found', guide: 'still' }}
      simulatedCard
    />,
    'card-found',
    ['cardFound', 'g_still'],
  ],
  [
    'scanner back glare',
    <ScannerScreen
      scan={{ ...SCAN, side: 'back', guide: 'glare', torch: true }}
    />,
    'guide-glare',
    ['g_glare', 'on'],
  ],
  [
    'flip',
    <FlipScreen />,
    'flip-screen',
    ['flipTitle', 'flipBody', 'scanBack', 'skipBack'],
  ],
  [
    'duplicate',
    <DuplicateScreen dup={{ ticket: 193, device: 'A01', justNow: false }} />,
    'duplicate-screen',
    ['dupTitle', 'ticketWord', 'nextP', 'dupCallSup'],
  ],
  [
    'duplicate just now',
    <DuplicateScreen dup={{ ticket: 427, device: 'A03', justNow: true }} />,
    'duplicate-screen',
    ['dupJust'],
  ],
  [
    'confirm',
    <ConfirmScreen model={model('cnic')} presence={false} />,
    'confirm-screen',
    [
      'confTitle',
      'rescan',
      'f_id',
      'f_name',
      'f_uname',
      'f_father',
      'f_gender',
      'f_dob',
      'f_exp',
      's_fixed',
      's_read',
      'adult',
      'inDate',
      'presence',
      'blockedPresence',
      'confirm',
      'photoNoMatch',
    ],
  ],
  [
    'confirm blocked + DOB sheet',
    <ConfirmScreen
      model={nicopBoth()}
      presence
      dobDraft={{ y: 1990, m: 3, d: 14 }}
    />,
    'dob-sheet',
    [
      'f_relUnclear',
      'father',
      'husband',
      's_match',
      's_check',
      's_missing',
      'blockedDob',
      'dobSheet',
      'dobHint',
      'day',
      'month',
      'year',
      'useDate',
    ],
  ],
  [
    'refusal under18',
    <RefusalScreen reason="under18" majorityAge={18} />,
    'refusal-screen-under18',
    ['notEligible', 'r_under18', 'notSavedNote', 'nextP'],
  ],
  [
    'refusal expired',
    <RefusalScreen reason="expired" />,
    'refusal-screen-expired',
    ['r_expired'],
  ],
  [
    'refusal limit',
    <RefusalScreen reason="limit" />,
    'refusal-screen-limit',
    ['r_limit'],
  ],
  [
    'refusal photo',
    <RefusalScreen reason="photo" />,
    'refusal-screen-photo',
    ['r_photo'],
  ],
  [
    'ticket',
    <TicketScreen ticket={428} countdown={2} event={EVENT} />,
    'ticket-screen',
    ['regd', 'ticketWord', 'showNum', 'nextIn', 'print', 'next'],
  ],
  [
    'manual',
    <ManualEntryScreen digits="99999123" />,
    'manual-screen',
    ['manTitle', 'left', 'checkNum', 'clear'],
  ],
  [
    'manual locked',
    <ManualEntryScreen digits="" locked />,
    'manual-locked',
    ['manLockTitle', 'manLockBody', 'supPin', 'scanCard'],
  ],
  [
    'stopped',
    <StoppedScreen deviceCode="A03" onSupervisorPin={noop} />,
    'stopped-screen',
    ['stopTitle', 'stopBody', 'device', 'supPin'],
  ],
];

describe.each(['en', 'ur'])('agent screens (%s)', lang => {
  const other = lang === 'en' ? 'ur' : 'en';
  it.each(CASES)('%s', async (name, element, testID, keys) => {
    const renderer = await render(
      <LangProvider lang={lang}>{element}</LangProvider>,
    );
    expect(has(renderer, testID)).toBe(true);
    const text = allText(renderer);
    // Age templates are filled with the default majority age (18, D-29).
    const s = (l, key) => fillTemplate(STRINGS[l][key], 18);
    for (const key of keys) {
      expect(text).toContain(s(lang, key));
      if (s(other, key) !== s(lang, key)) {
        expect(text).not.toContain(s(other, key));
      }
    }
    // OCR never authenticates a card.
    expect(text).not.toMatch(/verified|authentic/i);
  });
});

describe('details', () => {
  it('the field build scanner has no simulated card', async () => {
    const renderer = await render(<ScannerScreen scan={SCAN} />);
    expect(has(renderer, 'simulated-card')).toBe(false);
    expect(has(renderer, 'id1-frame')).toBe(true);
  });

  it('the stopped screen shows no invented supervisor contact', async () => {
    const renderer = await render(<StoppedScreen deviceCode="A03" />);
    expect(has(renderer, 'stopped-contact')).toBe(false);
    expect(allText(renderer)).not.toContain(STRINGS.en.supName);
  });

  it('the stopped screen renders a provided contact, phone LTR', async () => {
    // Fictitious value for the test only.
    const renderer = await render(
      <StoppedScreen
        deviceCode="A03"
        supervisorContact={{ name: 'Supervisor A01', phone: '0000 0000000' }}
      />,
    );
    const phone = textNodes(renderer).find(n => n.text === '0000 0000000');
    expect(phone.style.writingDirection).toBe('ltr');
  });

  it('saved banner: the ticket number is LTR in Urdu', async () => {
    const renderer = await render(
      <LangProvider lang="ur">
        <StartScreen
          event={EVENT}
          count={127}
          banner="saved"
          lastTicket={427}
        />
      </LangProvider>,
    );
    const t = textNodes(renderer).find(
      n => n.node.props.testID === 'banner-saved-ticket',
    );
    expect(t.text).toBe('#0427');
    expect(t.style.writingDirection).toBe('ltr');
  });

  it('manual mask splits typed digits and placeholders like the design', () => {
    expect(splitManualMask('')).toEqual({
      typed: '',
      rest: '•••••-•••••••-•',
    });
    expect(splitManualMask('99999123')).toEqual({
      typed: '99999-123',
      rest: '••••-•',
    });
    expect(splitManualMask('9999912345671')).toEqual({
      typed: '99999-1234567-1',
      rest: '',
    });
  });

  it('PIN screen never receives the PIN, only its length', async () => {
    const renderer = await render(
      <PinScreen event={EVENT} pinLength={3} onKey={noop} />,
    );
    expect(
      renderer.root.findAll(
        n => n.props.testID === 'pin-dot-filled' && typeof n.type === 'string',
      ).length,
    ).toBe(3);
  });
});
