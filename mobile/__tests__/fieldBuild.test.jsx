/**
 * PD-037 — Field build (`__DEV__` false): the default scan source never
 * yields fields or a duplicate, the scanner draws no simulated card and
 * no fictitious event or device code is shown. The manual path still
 * reaches Confirm, with every field but the ID "Missing".
 */
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import App from '../App';
import { defaultScanSource, noneScanSource } from '../src/flow/scanSources';
import { allText, has, press, render, unlock } from '../test-utils/flow';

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

  it('the scanner never shows fake data, even after the shutter', async () => {
    const renderer = await render(<App />);
    expect(allText(renderer)).not.toMatch(/Iqbal Park|A03/);
    await unlock(renderer);
    expect(has(renderer, 'device-badge')).toBe(false);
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
    const renderer = await render(<App />);
    await unlock(renderer);
    await press(renderer, 'start-manual');
    for (const k of '9999912345671') {
      await press(renderer, `man-key-${k}`);
    }
    await press(renderer, 'manual-check');
    await act(async () => {});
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
        initialScreen="start"
        scanSource={createDemoScanSource({ scenario: 'cnic' })}
        simulatedCard
        event={{ name: 'Community Raffle — Iqbal Park', deviceCode: 'A03' }}
      />,
    );
    expect(has(renderer, 'pin-screen-agent')).toBe(true);
    expect(allText(renderer)).not.toMatch(/Iqbal Park|A03/);
    await unlock(renderer);
    await press(renderer, 'start-scan');
    expect(has(renderer, 'simulated-card')).toBe(false);
    await act(async () => {});
    expect(has(renderer, 'scanner-screen')).toBe(true);
    expect(has(renderer, 'confirm-screen')).toBe(false);
  });
});
