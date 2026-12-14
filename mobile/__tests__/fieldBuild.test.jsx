/**
 * PD-037 / PD-063 — Field build (`__DEV__` false): the default scan source
 * never yields fields or a duplicate, the scanner draws no simulated card
 * and no fictitious event or device code is shown. Without an event on the
 * phone, "No event on this phone yet"; without the native modules, "cannot
 * be opened". With an event (fake native modules injected, as the native
 * ones will answer), the agent PIN comes first and the manual path reaches
 * Confirm with every field but the ID "Missing".
 */
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import App from '../App';
import { defaultScanSource, noneScanSource } from '../src/flow/scanSources';
import { STRINGS } from '../src/i18n/strings';
import {
  ADMIN_EVENT_ID,
  agentServices,
  allText,
  fakePhone,
  flush,
  has,
  press,
  render,
  testEvent,
  unlock,
} from '../test-utils/flow';

const EN = STRINGS.en;

const { act } = ReactTestRenderer;

describe('default scan source by build', () => {
  const realDev = global.__DEV__;
  afterEach(() => {
    global.__DEV__ = realDev;
  });

  it('field: always { kind: "none" }, whatever the side or trigger', async () => {
    global.__DEV__ = false;
    const source = defaultScanSource();
    expect(source).toBe(noneScanSource);
    for (const side of ['front', 'back']) {
      for (const trigger of ['auto', 'shutter']) {
        await expect(
          source({ side, trigger, onPhase: jest.fn() }),
        ).resolves.toEqual({ kind: 'none' });
      }
    }
  });

  it('dev: the demo source', () => {
    global.__DEV__ = true;
    expect(defaultScanSource()).not.toBe(noneScanSource);
  });
});

describe('App with __DEV__ false', () => {
  // AgentFlow reads __DEV__ when it mounts.
  const realDev = global.__DEV__;
  beforeEach(() => {
    global.__DEV__ = false;
    jest.useFakeTimers();
  });
  afterEach(() => {
    global.__DEV__ = realDev;
    jest.useRealTimers();
  });

  it('no native modules: "cannot be opened", no route, no fake data', async () => {
    const renderer = await render(<App />);
    await flush();
    expect(has(renderer, 'no-event-unavailable')).toBe(true);
    expect(has(renderer, 'pin-screen-agent')).toBe(false);
    expect(allText(renderer)).toContain(EN.unavailableTitle);
    expect(allText(renderer)).not.toMatch(/Iqbal Park|Community Raffle|A03/);
  });

  it('no event on the phone: "No event on this phone yet", retry re-reads', async () => {
    const { services } = fakePhone();
    const read = jest.spyOn(services.pakStore, 'getActiveEvent');
    const renderer = await render(<App {...services} />);
    await flush();
    expect(has(renderer, 'no-event-none')).toBe(true);
    expect(allText(renderer)).toContain(EN.noEventTitle);
    expect(has(renderer, 'start-scan')).toBe(false);
    await press(renderer, 'no-event-retry');
    await flush();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('no screen lock: "Set a screen lock"', async () => {
    const { services, device } = fakePhone({
      events: [testEvent('TestAgentEvent00000000', 'agent')],
      active: 'TestAgentEvent00000000',
    });
    device.secure = false;
    const renderer = await render(<App {...services} />);
    await flush();
    expect(has(renderer, 'no-event-notSecure')).toBe(true);
    expect(allText(renderer)).toContain(EN.errNotSecure);
  });

  it('the scanner never shows fake data, even after the shutter', async () => {
    const renderer = await render(<App {...agentServices()} />);
    await flush();
    expect(allText(renderer)).not.toMatch(/Iqbal Park/);
    await unlock(renderer);
    expect(allText(renderer)).toContain('0');
    await press(renderer, 'start-scan');
    expect(has(renderer, 'simulated-card')).toBe(false);
    await act(async () => {
      jest.advanceTimersByTime(10000);
    });
    expect(has(renderer, 'scanner-screen')).toBe(true);
    expect(has(renderer, 'guide-whole')).toBe(true);
    expect(has(renderer, 'card-found')).toBe(false);
    await press(renderer, 'scanner-shutter');
    await act(async () => {
      jest.advanceTimersByTime(10000);
    });
    expect(has(renderer, 'scanner-screen')).toBe(true);
    expect(has(renderer, 'confirm-screen')).toBe(false);
    expect(allText(renderer)).not.toMatch(/99999|Ayesha|Naqli/);
  });

  it('manual entry still leads to Confirm with fields Missing', async () => {
    const renderer = await render(<App {...agentServices()} />);
    await flush();
    await unlock(renderer);
    await press(renderer, 'start-manual');
    await flush();
    for (const k of '9999912345671') {
      await press(renderer, `man-key-${k}`);
    }
    await press(renderer, 'manual-check');
    await flush();
    expect(has(renderer, 'confirm-screen')).toBe(true);
    expect(has(renderer, 'field-id-chip-edited')).toBe(true);
    for (const f of ['name', 'uname', 'relation', 'gender', 'dob', 'exp']) {
      expect(has(renderer, `field-${f}-chip-missing`)).toBe(true);
    }
  });
});

describe('F9: test-only props are ignored when __DEV__ is false', () => {
  const realDev = global.__DEV__;
  beforeEach(() => {
    global.__DEV__ = false;
  });
  afterEach(() => {
    global.__DEV__ = realDev;
  });

  it('initialScreen, scanSource, simulatedCard and event have no effect', async () => {
    const { createDemoScanSource } = require('../src/flow/demoScanSource');
    const renderer = await render(
      <App
        {...agentServices()}
        initialScreen="start"
        scanSource={createDemoScanSource({ scenario: 'cnic' })}
        simulatedCard
        event={{ name: 'Community Raffle — Iqbal Park', deviceCode: 'A09' }}
      />,
    );
    await flush();
    expect(has(renderer, 'pin-screen-agent')).toBe(true);
    expect(allText(renderer)).not.toMatch(/Iqbal Park|A09/);
    await unlock(renderer);
    await press(renderer, 'start-scan');
    expect(has(renderer, 'simulated-card')).toBe(false);
    await act(async () => {});
    expect(has(renderer, 'scanner-screen')).toBe(true);
    expect(has(renderer, 'confirm-screen')).toBe(false);
  });
});

describe('PD-082: the field build has no chooser or admin screens yet', () => {
  const realDev = global.__DEV__;
  beforeEach(() => {
    global.__DEV__ = false;
  });
  afterEach(() => {
    global.__DEV__ = realDev;
  });

  const { ADMIN_STRINGS } = require('../src/i18n/adminStrings');
  // Admin-only texts (words the agent UI also uses, e.g. "registered",
  // are not evidence of an admin screen).
  const agentText = JSON.stringify(STRINGS);
  const adminWords = Object.values(ADMIN_STRINGS.en)
    .concat(Object.values(ADMIN_STRINGS.ur))
    .filter(s => s.length > 6 && !s.includes('{n}') && !agentText.includes(s));

  const noAdminText = renderer => {
    const text = allText(renderer);
    for (const w of adminWords) {
      expect(text).not.toContain(w);
    }
  };

  it('an agent event: the agent PIN, never an admin screen', async () => {
    const renderer = await render(<App {...agentServices()} />);
    await flush();
    expect(has(renderer, 'pin-screen-agent')).toBe(true);
    expect(has(renderer, 'mode-chooser-screen')).toBe(false);
    expect(has(renderer, 'admin-home-screen')).toBe(false);
    expect(has(renderer, 'pin-admin-home')).toBe(false);
    await unlock(renderer);
    expect(has(renderer, 'start-screen')).toBe(true);
    // No "Admin home" / "Supervisor tools" link on the field Start screen.
    expect(has(renderer, 'start-admin-home')).toBe(false);
    expect(has(renderer, 'start-supervisor-tools')).toBe(false);
    noAdminText(renderer);
  });

  it('an admin event fails closed (L5): "cannot be opened", no PIN pad', async () => {
    const { services } = fakePhone({
      events: [testEvent(ADMIN_EVENT_ID, 'admin')],
      active: ADMIN_EVENT_ID,
    });
    const verify = jest.spyOn(services.pakAuth, 'verifyPin');
    const renderer = await render(<App {...services} />);
    await flush();
    expect(has(renderer, 'no-event-unavailable')).toBe(true);
    expect(has(renderer, 'pin-screen-agent')).toBe(false);
    expect(has(renderer, 'start-screen')).toBe(false);
    expect(verify).not.toHaveBeenCalled();
    noAdminText(renderer);
  });

  it('a fresh install: no chooser, "No event on this phone yet"', async () => {
    const renderer = await render(<App {...fakePhone().services} />);
    await flush();
    expect(has(renderer, 'mode-chooser-screen')).toBe(false);
    expect(has(renderer, 'no-event-none')).toBe(true);
    noAdminText(renderer);
  });

  it('AgentFlow ignores extraAction and exitAction when __DEV__ is false', async () => {
    const AgentFlow = require('../src/flow/AgentFlow').default;
    const { agentSession } = require('../test-utils/flow');
    const session = await agentSession(agentServices());
    const extra = { label: 'x', onPress: () => {}, testID: 'extra' };
    const renderer = await render(
      <AgentFlow session={session} extraAction={extra} exitAction={extra} />,
    );
    expect(has(renderer, 'extra')).toBe(false);
    await unlock(renderer);
    expect(has(renderer, 'extra')).toBe(false);
  });
});
