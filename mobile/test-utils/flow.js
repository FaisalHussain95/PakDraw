/**
 * Test helpers for the agent flow (PD-037). Not a test file: Jest only runs
 * files under __tests__ or named *.test.*.
 */
import { StyleSheet, Text } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';

const { act } = ReactTestRenderer;

/** Host-or-composite nodes with this testID. */
export const byId = (renderer, testID) =>
  renderer.root.findAll(n => n.props.testID === testID);

export const has = (renderer, testID) => byId(renderer, testID).length > 0;

/** The node with this testID that carries the onPress handler. */
export function pressable(renderer, testID) {
  const node = renderer.root.findAll(
    n => n.props.testID === testID && typeof n.props.onPress === 'function',
  )[0];
  if (!node) {
    throw new Error('no pressable with that testID');
  }
  return node;
}

export async function press(renderer, testID) {
  await act(() => pressable(renderer, testID).props.onPress());
}

/** Rendered text under a test instance (follows components like <Tpl>). */
export function renderedText(instance) {
  return instance.children
    .map(c => (typeof c === 'string' ? c : renderedText(c)))
    .join('');
}

/** Text of every <Text> component, flattened. */
export function textNodes(renderer) {
  return renderer.root.findAllByType(Text).map(t => ({
    node: t,
    text: renderedText(t),
    style: StyleSheet.flatten(t.props.style) || {},
  }));
}

export const allText = renderer =>
  textNodes(renderer)
    .map(n => n.text)
    .join('\n');

/** Lets pending promises (async A4 service calls) settle. */
export async function flush(times = 6) {
  for (let i = 0; i < times; i += 1) {
    await act(async () => {});
  }
}

/** Types digits on the PIN keypad (no OK). */
export async function typePin(renderer, pin) {
  for (const k of pin) {
    await press(renderer, `pin-key-${k}`);
  }
}

/** Types a PIN on the PIN keypad, presses OK and lets the native call settle. */
export async function unlock(renderer, pin = AGENT_PIN) {
  await typePin(renderer, pin);
  await press(renderer, 'pin-key-ok');
  await flush();
}

export async function render(element) {
  let renderer;
  await act(() => {
    renderer = ReactTestRenderer.create(element);
  });
  return renderer;
}

/** Fictitious PINs of the seeded test events. */
export const AGENT_PIN = '1234';
export const SUPERVISOR_PIN = '2468';
export const ADMIN_PIN = '1357';
export const AGENT_EVENT_ID = 'TestAgentEvent00000000';
export const ADMIN_EVENT_ID = 'TestAdminEvent00000000';

/** A seeded event for the fakes (fictitious). */
export const testEvent = (eventId, mode, extra = {}) => ({
  eventId,
  mode,
  deviceCode: mode === 'admin' ? 'A01' : 'A03',
  name: 'Test Event',
  eventDate: '2026-12-08',
  minAge: 18,
  pins:
    mode === 'admin'
      ? { admin: ADMIN_PIN, agent: AGENT_PIN, supervisor: SUPERVISOR_PIN }
      : { agent: AGENT_PIN, supervisor: SUPERVISOR_PIN },
  ...extra,
});

/**
 * A fake phone (what native persists) and one JS runtime over it.
 * `restart()` gives a fresh runtime over the same phone: windows and
 * issued refs are gone, everything persisted stays.
 * `clock.t` is the fakes' ms clock (advance it by hand).
 */
export function fakePhone({
  events = [],
  active = null,
  secure,
  ...opts
} = {}) {
  const {
    createFakeDevice,
    createFakeServices,
  } = require('../src/services/devFakes');
  const device = createFakeDevice({ events, active, secure });
  const clock = { t: new Date(2026, 11, 8, 15, 0, 0).getTime() };
  const make = () =>
    createFakeServices(device, {
      now: () => clock.t,
      wait: () => Promise.resolve(),
      ...opts,
    });
  return { device, clock, services: make(), restart: make };
}

/** A4 services of an agent device (A03) with an active event and its PINs. */
export function agentServices(extra) {
  return fakePhone({
    events: [testEvent(AGENT_EVENT_ID, 'agent', extra)],
    active: AGENT_EVENT_ID,
  }).services;
}

/** An agent session over the fakes (AgentFlow's `session` prop). */
export async function agentSession(services, eventId = AGENT_EVENT_ID) {
  const { createAgentSession } = require('../src/services/agentSession');
  const event = await services.pakStore.getActiveEvent();
  if (!event || event.eventId !== eventId) {
    throw new Error('no such active event');
  }
  return createAgentSession({ ...services, event });
}
