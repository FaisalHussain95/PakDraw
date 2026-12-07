import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import App from '../App';

test('renders the placeholder Event screen', async () => {
  let renderer;
  await ReactTestRenderer.act(() => {
    renderer = ReactTestRenderer.create(<App />);
  });
  const screen = renderer.root.findByProps({ testID: 'event-screen' });
  expect(screen).toBeTruthy();
});
