import React from 'react';
import App from '../App';
import { agentServices, flush, has, render } from '../test-utils/flow';

test('an agent device starts on the agent PIN screen (PD-037)', async () => {
  const renderer = await render(<App {...agentServices()} />);
  await flush();
  expect(has(renderer, 'pin-screen-agent')).toBe(true);
});

test('debug build, fresh install: the mode chooser (PD-082)', async () => {
  const renderer = await render(<App />);
  await flush();
  expect(has(renderer, 'mode-chooser-screen')).toBe(true);
});
