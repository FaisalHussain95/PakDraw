/**
 * PD-082 / PD-083 / PD-086 / PD-091 / PD-092 — every admin-shell screen
 * renders in EN and UR, one language at a time; Urdu text is RTL and
 * numbers, dates and device codes are LTR. Fictitious values only.
 */
import React from 'react';
import { defaultEventConfig } from '@pakdraw/domain';
import { ADMIN_STRINGS } from '../src/i18n/adminStrings';
import { LangProvider } from '../src/i18n/LangContext';
import { STRINGS } from '../src/i18n/strings';
import AbandonEventScreen from '../src/screens/admin/AbandonEventScreen';
import AdminHomeScreen from '../src/screens/admin/AdminHomeScreen';
import CreateEventScreen from '../src/screens/admin/CreateEventScreen';
import CreatingEventScreen from '../src/screens/admin/CreatingEventScreen';
import LaterScreen from '../src/screens/admin/LaterScreen';
import ModeChooserScreen from '../src/screens/admin/ModeChooserScreen';
import SupervisorToolsScreen from '../src/screens/admin/SupervisorToolsScreen';
import PinScreen from '../src/screens/agent/PinScreen';
import { fillTemplate } from '../src/ui/Tpl';
import { allText, has, render, textNodes } from '../test-utils/flow';

const noop = () => {};
const TODAY = { y: 2026, m: 12, d: 8 };
const FORM = { ...defaultEventConfig(TODAY), name: 'Test Event' };
const DASHBOARD = {
  name: 'Test Event',
  eventDate: '2026-12-08',
  state: 'open',
  total: 57,
  devices: [
    { code: 'A01', count: 3, lastImportAt: null, self: true },
    {
      code: 'A02',
      count: 54,
      lastImportAt: new Date(2026, 11, 8, 14, 5).getTime(),
      self: false,
    },
    { code: 'A03', count: 0, lastImportAt: null, self: false },
  ],
};

/** [name, element(lang), testID, admin keys, agent keys, LTR values] */
const CASES = [
  [
    'mode chooser',
    () => <ModeChooserScreen onCreate={noop} onJoin={noop} />,
    'mode-chooser-screen',
    ['c_title', 'c_create', 'c_join', 'c_joinSub'],
    [],
    ['A01', 'PakDraw'],
  ],
  [
    'create event',
    () => (
      <CreateEventScreen
        form={FORM}
        ack={false}
        blockReason="ack"
        onBack={noop}
      />
    ),
    'create-event-screen',
    [
      'a_new',
      'a_name',
      'a_date',
      'a_minAge',
      'a_max',
      'a_public',
      'a_ticketOnly',
      'a_showNames',
      'a_warn',
      'a_ack',
      'a_create',
      'a_needAck',
    ],
    [],
    ['08/12/2026', '18', '1', 'ADMIN'],
  ],
  [
    'create event, date sheet and names sheet',
    () => (
      <CreateEventScreen
        form={FORM}
        ack
        dateDraft={TODAY}
        askNames
        blockReason={null}
        createError="E_DEVICE_UNSUPPORTED"
      />
    ),
    'create-event-screen',
    ['a_dateSheet', 'a_namesTitle', 'a_namesBody', 'a_errOldAndroid'],
    ['day', 'month', 'year', 'useDate', 'cancel'],
    ['08', '12', '2026'],
  ],
  [
    'creating',
    () => <CreatingEventScreen />,
    'creating-event-screen',
    ['a_creating', 'a_creatingSub'],
    [],
    [],
  ],
  [
    'admin home',
    () => <AdminHomeScreen dashboard={DASHBOARD} canRegister />,
    'admin-home-screen',
    [
      'h_total',
      'h_devices',
      'h_thisPhone',
      'h_lastBatch',
      'h_noBatch',
      'h_pair',
      'h_tools',
    ],
    [],
    ['57', 'A01', 'A02', '14:05', '08/12/2026', 'A02–A11'],
  ],
  [
    'admin home, draw in progress',
    () => <AdminHomeScreen dashboard={DASHBOARD} canRegister={false} />,
    'home-reg-paused',
    ['h_regPaused'],
    [],
    [],
  ],
  [
    'pairing stub',
    () => <LaterScreen title="x" onBack={noop} />,
    'later-screen',
    ['x_later', 'back'],
    [],
    [],
  ],
  [
    'supervisor PIN, refused',
    () => (
      <PinScreen
        mode="supervisor"
        pinLength={0}
        event={{ name: null, deviceCode: 'A01' }}
        errorText="__wrongPin__"
      />
    ),
    'pin-error',
    [],
    ['supPin', 'pinSupHint'],
    ['A01'],
  ],
  [
    'supervisor tools, admin',
    () => <SupervisorToolsScreen role="admin" deviceCode="A01" />,
    'supervisor-tools-screen',
    [
      'h_tools',
      'sv_lookTitle',
      'sv_lookBody',
      'sv_lookReset',
      'sv_abTitle',
      'sv_abAdminLater',
      'sv_done',
    ],
    [],
    ['A01'],
  ],
  [
    'supervisor tools, agent, lookup reset',
    () => (
      <SupervisorToolsScreen
        role="agent"
        deviceCode="A03"
        notice="lookupDone"
      />
    ),
    'supervisor-tools-screen',
    ['sv_abBody', 'sv_lookDone'],
    [],
    ['A03'],
  ],
  [
    'abandon event',
    () => <AbandonEventScreen deviceCode="A03" typed="" error onBack={noop} />,
    'abandon-event-screen',
    ['ab_warn', 'ab_type', 'ab_needType', 'ab_confirm', 'ab_fail'],
    [],
    ['A03'],
  ],
];

describe.each(['en', 'ur'])('admin screens in %s', lang => {
  const other = lang === 'en' ? 'ur' : 'en';
  const adm = (l, key) => fillTemplate(ADMIN_STRINGS[l][key], 'A01');

  it.each(CASES)(
    '%s',
    async (name, element, testID, adminKeys, agentKeys, ltrValues) => {
      const tree = element();
      // The supervisor PIN error text comes from the admin table.
      const el =
        tree.props.errorText === '__wrongPin__'
          ? React.cloneElement(tree, {
              errorText: ADMIN_STRINGS[lang].sv_wrongPin,
            })
          : tree;
      const renderer = await render(
        <LangProvider lang={lang}>{el}</LangProvider>,
      );
      expect(has(renderer, testID)).toBe(true);
      const text = allText(renderer);
      for (const key of adminKeys) {
        expect(text).toContain(adm(lang, key));
        if (adm(other, key) !== adm(lang, key)) {
          expect(text).not.toContain(adm(other, key));
        }
      }
      for (const key of agentKeys) {
        expect(text).toContain(STRINGS[lang][key]);
        expect(text).not.toContain(STRINGS[other][key]);
      }
      // Numbers, dates and device codes: LTR text nodes.
      const nodes = textNodes(renderer);
      for (const v of ltrValues) {
        const node = nodes.find(n => n.text === v);
        expect(node).toBeDefined();
        expect(node.style.writingDirection).toBe('ltr');
      }
      // Urdu words are RTL.
      if (lang === 'ur' && adminKeys.length) {
        const first = nodes.find(n => n.text === adm('ur', adminKeys[0]));
        if (first) {
          expect(first.style.writingDirection).toBe('rtl');
        }
      }
      // No claim that a card is authenticated; no Live action (D-34).
      expect(text).not.toMatch(/verified|authentic|Live/i);
    },
  );
});

describe('details', () => {
  it('the EN and UR admin tables have the same keys', () => {
    expect(Object.keys(ADMIN_STRINGS.ur).sort()).toEqual(
      Object.keys(ADMIN_STRINGS.en).sort(),
    );
  });

  it('no expired-card string anywhere (D-36)', () => {
    for (const l of ['en', 'ur']) {
      expect(Object.keys(ADMIN_STRINGS[l])).not.toContain('a_expired');
      expect(Object.keys(STRINGS[l])).not.toContain('a_expired');
    }
  });

  it('the agent string table carries no admin text (field bundle)', () => {
    for (const l of ['en', 'ur']) {
      expect(Object.keys(STRINGS[l]).filter(k => /^a_/.test(k))).toEqual([]);
    }
  });

  it('the admin home without paired devices says so', async () => {
    const renderer = await render(
      <AdminHomeScreen
        dashboard={{ ...DASHBOARD, devices: [DASHBOARD.devices[0]] }}
        canRegister
      />,
    );
    expect(has(renderer, 'home-no-paired')).toBe(true);
  });

  it('the create form draws no QR and no expired-card control', async () => {
    const renderer = await render(
      <CreateEventScreen form={FORM} ack blockReason={null} />,
    );
    expect(allText(renderer)).not.toMatch(/expired|QR/i);
  });
});
