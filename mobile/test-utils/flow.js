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

/** Types a PIN on the PIN keypad and presses OK. */
export async function unlock(renderer, pin = '1234') {
  for (const k of pin) {
    await press(renderer, `pin-key-${k}`);
  }
  await press(renderer, 'pin-key-ok');
}

export async function render(element) {
  let renderer;
  await act(() => {
    renderer = ReactTestRenderer.create(element);
  });
  return renderer;
}

/** Lets pending promises (async A4 service calls) settle. */
export async function flush(times = 6) {
  for (let i = 0; i < times; i += 1) {
    await act(async () => {});
  }
}

/**
 * PD-082: in-memory A4 services for an agent device with an active event,
 * no event name and no device code (the field app's current state).
 */
export function agentServices() {
  const { createFakeAdminServices } = require('../src/flow/devAdminDemo');
  return createFakeAdminServices({
    events: [
      {
        eventId: 'TestAgentEvent00000000',
        mode: 'agent',
        deviceCode: null,
        name: null,
        eventDate: '2026-12-08',
        minAge: 18,
      },
    ],
    active: 'TestAgentEvent00000000',
  });
}
