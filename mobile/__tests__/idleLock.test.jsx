/**
 * PD-063 / security review M2 — inactivity auto-lock in the foreground,
 * with fake timers, over the DEV fakes: agent flow (Confirm included),
 * admin shell (admin PIN lock), supervisor screens on an agent device and
 * the new-PIN pads. Any key or touch restarts the count.
 * PD-063 states no timeout: IDLE_LOCK_MS (2 minutes) is the named default.
 * Fictitious data only.
 */
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import App from '../App';
import AgentFlow from '../src/flow/AgentFlow';
import { fixedClock } from '../src/flow/clock';
import { createDemoScanSource, DEMO_TIMINGS } from '../src/flow/demoScanSource';
import { IDLE_LOCK_MS } from '../src/flow/idleLock';
import {
  ADMIN_EVENT_ID,
  ADMIN_PIN,
  AGENT_EVENT_ID,
  agentSession,
  allText,
  byId,
  fakePhone,
  flush,
  has,
  press,
  render,
  testEvent,
  unlock,
} from '../test-utils/flow';

const { act } = ReactTestRenderer;
const TODAY = { y: 2026, m: 12, d: 8 };

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

async function advance(ms) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
  await flush();
}

const agentPhone = () =>
  fakePhone({
    events: [testEvent(AGENT_EVENT_ID, 'agent')],
    active: AGENT_EVENT_ID,
  });
const adminPhone = () =>
  fakePhone({
    events: [testEvent(ADMIN_EVENT_ID, 'admin')],
    active: ADMIN_EVENT_ID,
  });

async function mountAgent(phone = agentPhone()) {
  const session = await agentSession(phone.services);
  const lock = jest.spyOn(phone.services.pakAuth, 'lockSession');
  const renderer = await render(
    <AgentFlow
      session={session}
      scanSource={createDemoScanSource({
        scenario: 'cnic',
        issueRef: session.devIssueScanRef,
      })}
      clock={fixedClock(TODAY)}
    />,
  );
  await flush();
  return { renderer, lock, phone };
}

it('the default is 2 minutes (PD-063 states no value)', () => {
  expect(IDLE_LOCK_MS).toBe(120000);
});

describe('agent flow', () => {
  it('Start: locks after 2 minutes without input, lockSession called', async () => {
    const { renderer, lock } = await mountAgent();
    await unlock(renderer);
    lock.mockClear();
    await advance(IDLE_LOCK_MS - 1000);
    expect(has(renderer, 'start-screen')).toBe(true);
    expect(lock).not.toHaveBeenCalled();
    await advance(1000);
    expect(has(renderer, 'pin-screen-agent')).toBe(true);
    expect(lock).toHaveBeenCalledWith(AGENT_EVENT_ID);
  });

  it('Confirm locks too, and the identity values are gone', async () => {
    const { renderer } = await mountAgent();
    await unlock(renderer);
    await press(renderer, 'start-scan');
    await advance(DEMO_TIMINGS.result);
    expect(has(renderer, 'confirm-screen')).toBe(true);
    expect(allText(renderer)).toContain('99999');
    await advance(IDLE_LOCK_MS);
    expect(has(renderer, 'confirm-screen')).toBe(false);
    expect(has(renderer, 'pin-screen-agent')).toBe(true);
    expect(allText(renderer)).not.toContain('99999');
  });

  it('a key press restarts the count', async () => {
    const { renderer } = await mountAgent();
    await unlock(renderer);
    await press(renderer, 'start-manual');
    await advance(IDLE_LOCK_MS - 10000);
    await press(renderer, 'man-key-1');
    await advance(IDLE_LOCK_MS - 10000);
    expect(has(renderer, 'manual-screen')).toBe(true);
    await advance(10000);
    expect(has(renderer, 'pin-screen-agent')).toBe(true);
  });

  it('a touch anywhere (scroll, sheet) restarts the count', async () => {
    const { renderer } = await mountAgent();
    await unlock(renderer);
    await advance(IDLE_LOCK_MS - 10000);
    const root = byId(renderer, 'agent-flow').find(
      n => n.props.onStartShouldSetResponderCapture,
    );
    let claimed;
    await act(async () => {
      claimed = root.props.onStartShouldSetResponderCapture();
    });
    // It never takes the touch from the screen.
    expect(claimed).toBe(false);
    await advance(IDLE_LOCK_MS - 10000);
    expect(has(renderer, 'start-screen')).toBe(true);
    await advance(10000);
    expect(has(renderer, 'pin-screen-agent')).toBe(true);
  });

  it('the idle PIN lock itself does not re-lock', async () => {
    const { renderer, lock } = await mountAgent();
    await advance(IDLE_LOCK_MS * 3);
    expect(has(renderer, 'pin-screen-agent')).toBe(true);
    expect(lock).not.toHaveBeenCalled();
  });

  it('a PIN reset in progress is dropped (L3)', async () => {
    const { renderer, phone } = await mountAgent();
    const setPin = jest.spyOn(phone.services.pakAuth, 'setPin');
    await press(renderer, 'pin-supervisor');
    await unlock(renderer, '9753');
    await unlock(renderer, '9753');
    expect(has(renderer, 'pin-screen-supervisor')).toBe(true);
    await advance(IDLE_LOCK_MS);
    expect(has(renderer, 'pin-screen-agent')).toBe(true);
    // Back on the unlock pad: the supervisor PIN now unlocks nothing new.
    expect(has(renderer, 'pin-supervisor')).toBe(true);
    expect(setPin).not.toHaveBeenCalled();
  });
});

describe('admin shell (debug build)', () => {
  async function mountApp(phone) {
    const lock = jest.spyOn(phone.services.pakAuth, 'lockSession');
    const renderer = await render(
      <App {...phone.services} clock={fixedClock(TODAY)} />,
    );
    await flush();
    return { renderer, lock };
  }

  it('admin home locks to the admin PIN after 2 minutes', async () => {
    const { renderer, lock } = await mountApp(adminPhone());
    await unlock(renderer, ADMIN_PIN);
    expect(has(renderer, 'admin-home-screen')).toBe(true);
    lock.mockClear();
    await advance(IDLE_LOCK_MS);
    expect(has(renderer, 'pin-screen-admin')).toBe(true);
    expect(lock).toHaveBeenCalledWith(ADMIN_EVENT_ID);
    // The lock screen with nothing typed stays as it is.
    lock.mockClear();
    await advance(IDLE_LOCK_MS * 2);
    expect(lock).not.toHaveBeenCalled();
  });

  it('the A01 agent flow locks to its agent PIN', async () => {
    const { renderer } = await mountApp(adminPhone());
    await unlock(renderer, ADMIN_PIN);
    await press(renderer, 'home-register');
    await unlock(renderer);
    expect(has(renderer, 'start-screen')).toBe(true);
    await advance(IDLE_LOCK_MS);
    expect(has(renderer, 'pin-screen-agent')).toBe(true);
  });

  it('supervisor tools on an agent device: back to the agent PIN', async () => {
    const { renderer, lock } = await mountApp(agentPhone());
    await unlock(renderer);
    await press(renderer, 'start-supervisor-tools');
    expect(has(renderer, 'supervisor-tools-screen')).toBe(true);
    lock.mockClear();
    await advance(IDLE_LOCK_MS);
    expect(has(renderer, 'supervisor-tools-screen')).toBe(false);
    expect(has(renderer, 'pin-screen-agent')).toBe(true);
    expect(lock).toHaveBeenCalledWith(AGENT_EVENT_ID);
  });

  it('new event PINs half typed: dropped, back to the form', async () => {
    const { renderer } = await mountApp(fakePhone());
    await press(renderer, 'chooser-create');
    const input = byId(renderer, 'create-name').find(n => n.props.onChangeText);
    await act(() => input.props.onChangeText('Test Event'));
    await press(renderer, 'create-ack');
    await press(renderer, 'create-submit');
    await unlock(renderer, ADMIN_PIN);
    expect(has(renderer, 'pin-screen-newadmin')).toBe(true);
    await advance(IDLE_LOCK_MS);
    expect(has(renderer, 'create-event-screen')).toBe(true);
    // The form (no PIN) has no idle lock.
    await advance(IDLE_LOCK_MS * 2);
    expect(has(renderer, 'create-event-screen')).toBe(true);
  });
});
