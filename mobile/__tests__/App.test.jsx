import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import App from '../App';

test('renders the agent flow on the PIN screen (PD-037)', async () => {
  let renderer;
  await ReactTestRenderer.act(() => {
    renderer = ReactTestRenderer.create(<App />);
  });
  const screen = renderer.root.findByProps({ testID: 'pin-screen-agent' });
  expect(screen).toBeTruthy();
});
