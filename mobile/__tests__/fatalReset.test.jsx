/**
 * PD-020, owner decision (a): a fatal JS error resets the app to the
 * registration start screen, drops in-progress state, shows a neutral
 * notice, and a loop guard stops after more than 3 fatals in 60 s.
 * PD-037: the agent flow starts on the PIN screen, so after a reset the
 * agent unlocks first (a crash never skips the lock); the reset banner is
 * the design's amber banner at the top of the Start screen.
 * Fictitious data only.
 */
import React, { useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import AppRoot from '../src/app/AppRoot';
import FatalBoundary from '../src/app/FatalBoundary';
import FatalLockedScreen from '../src/app/FatalLockedScreen';
import {
  createFatalResetController,
  MAX_FATALS,
  WINDOW_MS,
} from '../src/app/fatalReset';
import { FATAL_STRINGS } from '../src/app/strings';
import App from '../App';
import { STRINGS } from '../src/i18n/strings';
import { agentServices, flush, unlock } from '../test-utils/flow';

const { act } = ReactTestRenderer;
const FICTITIOUS_ID = '99999-1234567-1';
const ERROR_TEXT = 'Render failed for 99999-1234567-1 Fictitious Name';

function clock(start = 1000) {
  const c = { t: start };
  c.now = () => c.t;
  return c;
}

describe('createFatalResetController', () => {
  it('each fatal bumps the generation and raises the notice', () => {
    const c = createFatalResetController({ now: clock().now });
    expect(c.getSnapshot()).toEqual({
      generation: 0,
      notice: false,
      locked: false,
    });
    c.reportFatal();
    expect(c.getSnapshot()).toEqual({
      generation: 1,
      notice: true,
      locked: false,
    });
    c.dismissNotice();
    expect(c.getSnapshot().notice).toBe(false);
    expect(Object.isFrozen(c.getSnapshot())).toBe(true);
  });

  it('loop guard: the 4th fatal within 60 s locks, and stays locked', () => {
    const time = clock();
    const c = createFatalResetController({ now: time.now });
    for (let i = 0; i < MAX_FATALS; i += 1) {
      c.reportFatal();
      time.t += 10000;
    }
    expect(c.getSnapshot()).toMatchObject({ generation: 3, locked: false });
    c.reportFatal();
    expect(c.getSnapshot()).toMatchObject({ generation: 3, locked: true });
    time.t += WINDOW_MS * 10;
    c.reportFatal();
    expect(c.getSnapshot()).toMatchObject({ generation: 3, locked: true });
  });

  it('fatals spread over more than 60 s never lock', () => {
    const time = clock();
    const c = createFatalResetController({ now: time.now });
    for (let i = 0; i < 10; i += 1) {
      c.reportFatal();
      time.t += 20001; // at most 3 inside any 60 s window
    }
    expect(c.getSnapshot()).toMatchObject({ generation: 10, locked: false });
  });

  it('subscribers are notified and can unsubscribe', () => {
    const c = createFatalResetController({ now: clock().now });
    const listener = jest.fn();
    const unsubscribe = c.subscribe(listener);
    c.reportFatal();
    unsubscribe();
    c.reportFatal();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('AppRoot fatal reset', () => {
  let consoleError;
  beforeEach(() => {
    // React reports caught render errors via console.error; the thrown test
    // error carries a fictitious ID, which must not reach the PII-gated
    // output. (log.e2e.test.js is the unmocked one.)
    consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => consoleError.mockRestore());

  const allText = renderer =>
    renderer.root
      .findAllByType(Text)
      .map(t => [].concat(t.props.children).join(''))
      .join('\n');

  async function mount(controller) {
    let renderer;
    await act(() => {
      renderer = ReactTestRenderer.create(
        // PD-082: an agent device (the DEV default is a fresh install).
        <AppRoot controller={controller} services={agentServices()} />,
      );
    });
    // The role router reads the active event asynchronously.
    await flush();
    return renderer;
  }

  const START = 'start-screen';
  const PIN = 'pin-screen-agent';
  const EN = STRINGS.en;

  it('starts on the PIN screen, then the start screen without a notice', async () => {
    const renderer = await mount(createFatalResetController());
    expect(renderer.root.findByProps({ testID: PIN })).toBeTruthy();
    await unlock(renderer);
    expect(renderer.root.findByProps({ testID: START })).toBeTruthy();
    expect(
      renderer.root.findAllByProps({ testID: 'fatal-reset-notice' }),
    ).toEqual([]);
  });

  it('a fatal from the global handler remounts on the PIN screen, then the start screen shows the notice', async () => {
    const controller = createFatalResetController();
    const renderer = await mount(controller);
    await unlock(renderer);
    const before = renderer.root.findByType(FatalBoundary).instance;
    await act(() => controller.reportFatal());
    await flush();
    expect(renderer.root.findByType(FatalBoundary).instance).not.toBe(before);
    // The reset never skips the lock.
    expect(renderer.root.findByProps({ testID: PIN })).toBeTruthy();
    expect(allText(renderer)).not.toContain(EN.errBody);
    await unlock(renderer);
    expect(renderer.root.findByProps({ testID: START })).toBeTruthy();
    expect(allText(renderer)).toContain(EN.errTitle);
    expect(allText(renderer)).toContain(EN.errBody);

    const notice = () =>
      renderer.root.findAll(
        n =>
          n.props.testID === 'fatal-reset-notice' && typeof n.type !== 'string',
      )[0];

    // Banner sits at the top of the start screen: its first element.
    const findJson = (node, id) => {
      if (!node || typeof node !== 'object') {
        return null;
      }
      if (node.props && node.props.testID === id) {
        return node;
      }
      for (const c of node.children || []) {
        const hit = findJson(c, id);
        if (hit) {
          return hit;
        }
      }
      return null;
    };
    const start = findJson(renderer.toJSON(), START);
    const safeBox = start.children[0];
    expect(safeBox.children[0].props.testID).toBe('fatal-reset-notice');

    // Tapping the body does not dismiss: the only pressable is the close button.
    const handlers = notice().findAll(
      n => typeof n.props.onPress === 'function',
    );
    const close = handlers.find(
      n => n.props.testID === 'fatal-reset-notice-close',
    );
    expect(close).toBeTruthy();
    // Every node with a press handler is the close button (composite or host).
    expect(
      handlers.every(n => n.props.testID === 'fatal-reset-notice-close'),
    ).toBe(true);
    expect(notice().props.onPress).toBeUndefined();
    const pressables = [close];
    const closeStyle = StyleSheet.flatten(close.props.style);
    expect(closeStyle.width).toBeGreaterThanOrEqual(48);
    expect(closeStyle.height).toBeGreaterThanOrEqual(48);
    expect(allText(renderer)).toContain(EN.errBody);

    await act(() => pressables[0].props.onPress());
    expect(
      renderer.root.findAllByProps({ testID: 'fatal-reset-notice' }),
    ).toEqual([]);
  });

  it('a render error drops in-progress identity state and shows no error text', async () => {
    const controller = createFatalResetController();
    let setIdentity;
    let crash = false;
    function Registration() {
      const [identity, set] = useState(null);
      setIdentity = set;
      if (crash && identity) {
        throw new Error(ERROR_TEXT);
      }
      return (
        <Text testID="in-progress">{identity ? identity.id : 'empty'}</Text>
      );
    }
    let renderer;
    await act(() => {
      renderer = ReactTestRenderer.create(
        <FatalBoundary
          key={controller.getSnapshot().generation}
          onFatal={controller.reportFatal}
        >
          <Registration />
        </FatalBoundary>,
      );
    });
    await act(() =>
      setIdentity({ id: FICTITIOUS_ID, name: 'Fictitious Name' }),
    );
    expect(allText(renderer)).toContain(FICTITIOUS_ID);

    crash = true;
    await act(() =>
      setIdentity({ id: FICTITIOUS_ID, name: 'Fictitious Name' }),
    );
    expect(controller.getSnapshot()).toMatchObject({
      generation: 1,
      notice: true,
    });
    // The boundary renders nothing and keeps no reference to the error.
    const boundary = renderer.root.findByType(FatalBoundary).instance;
    expect(boundary.state).toEqual({ failed: true });
    expect(renderer.toJSON()).toBeNull();

    // AppRoot remounts under the new key: state starts empty again.
    crash = false;
    await act(() => {
      renderer.update(
        <FatalBoundary
          key={controller.getSnapshot().generation}
          onFatal={controller.reportFatal}
        >
          <Registration />
        </FatalBoundary>,
      );
    });
    expect(allText(renderer)).toBe('empty');
    expect(JSON.stringify(controller.getSnapshot())).not.toMatch(
      /99999|Fictitious|Error/,
    );
  });

  it('through AppRoot: a render error resets to start, notice has no error content', async () => {
    const controller = createFatalResetController();
    const renderer = await mount(controller);
    // Generation 1's first screen throws on every render (React retries a
    // failed render, so a one-shot throw could be recovered without the
    // boundary). It stops once the boundary has reset to generation 2.
    const PinScreen = require('../src/screens/agent/PinScreen');
    const original = PinScreen.default;
    let throwing = true;
    controller.subscribe(() => {
      if (controller.getSnapshot().generation >= 2) {
        throwing = false;
      }
    });
    // PinScreen is a memo object, so the export is replaced, not spied.
    const spy = jest.replaceProperty(PinScreen, 'default', props => {
      if (throwing) {
        throw new Error(ERROR_TEXT);
      }
      return React.createElement(original, props);
    });
    await act(() => controller.reportFatal());
    await flush();
    expect(controller.getSnapshot().generation).toBe(2);
    spy.restore();
    await unlock(renderer);
    const text = allText(renderer);
    expect(renderer.root.findByProps({ testID: START })).toBeTruthy();
    expect(text).toContain(EN.errTitle);
    expect(text).toContain(EN.errBody);
    expect(text).not.toMatch(/99999|Fictitious|Render failed|Error|E_[A-Z]/);
    expect(controller.getSnapshot().locked).toBe(false);
  });

  it('loop guard: repeated fatals end on the static locked screen', async () => {
    const controller = createFatalResetController();
    const renderer = await mount(controller);
    for (let i = 0; i <= MAX_FATALS; i += 1) {
      await act(() => controller.reportFatal());
      await flush();
    }
    expect(
      renderer.root.findByProps({ testID: 'fatal-locked-screen' }),
    ).toBeTruthy();
    expect(renderer.root.findAllByProps({ testID: PIN })).toEqual([]);
    const text = allText(renderer);
    expect(text).toContain(STRINGS.en.stopTitle);
    expect(text).toContain(STRINGS.en.stopBody);
    expect(text).not.toMatch(/99999|Fictitious|Error|E_[A-Z]/);
  });
});

describe('fatal reset texts (persona review)', () => {
  const NO_ERROR_CONTENT = /99999|Fictitious|Error|E_[A-Z]|stack|undefined/;

  const textNodes = renderer =>
    renderer.root.findAllByType(Text).map(t => ({
      text: [].concat(t.props.children).join(''),
      style: StyleSheet.flatten(t.props.style) || {},
    }));

  async function render(element) {
    let renderer;
    await act(() => {
      renderer = ReactTestRenderer.create(element);
    });
    return renderer;
  }

  it('the strings are the reviewed wording in EN and UR', () => {
    expect(FATAL_STRINGS.en.resetNotice).toBe(
      'The app restarted. Scan the card again.',
    );
    expect(FATAL_STRINGS.ur.resetNotice).toBe(
      'ایپ دوبارہ شروع ہوئی۔ کارڈ دوبارہ اسکین کریں۔',
    );
    expect(FATAL_STRINGS.en.lockedBody).toBe(
      'Close the app from Recent apps and open it again. If it stops again, call your supervisor. Registrations already saved are not lost.',
    );
    expect(FATAL_STRINGS.ur.lockedBody).toBe(
      'ایپ بند کر کے دوبارہ کھولیں۔ مسئلہ رہے تو سپروائزر کو بلائیں۔ محفوظ شدہ رجسٹریشن ضائع نہیں ہوئیں۔',
    );
  });

  it.each(['en', 'ur'])(
    'banner (%s): one language, bold body size, UR RTL, no error content',
    async lang => {
      const renderer = await render(
        <App
          lang={lang}
          {...agentServices()}
          fatalNotice
          onDismissFatalNotice={() => {}}
        />,
      );
      await flush();
      await unlock(renderer);
      const nodes = textNodes(renderer);
      const other = lang === 'en' ? STRINGS.ur : STRINGS.en;
      const title = nodes.find(n => n.text === STRINGS[lang].errTitle);
      const body = nodes.find(n => n.text === STRINGS[lang].errBody);
      expect(nodes.find(n => n.text === other.errBody)).toBeUndefined();
      // Design body size: 18 sp EN, 19 sp UR, bold.
      expect(body.style.fontSize).toBeGreaterThanOrEqual(18);
      expect(title.style.fontSize).toBeGreaterThanOrEqual(18);
      if (lang === 'ur') {
        expect(body.style).toMatchObject({
          writingDirection: 'rtl',
          textAlign: 'right',
        });
      }
      expect(nodes.indexOf(title)).toBeLessThan(nodes.indexOf(body));
      const banner = renderer.root.findAll(
        n =>
          n.props.testID === 'fatal-reset-notice' && typeof n.type !== 'string',
      )[0];
      for (const t of banner.findAllByType(Text)) {
        expect([].concat(t.props.children).join('')).not.toMatch(
          NO_ERROR_CONTENT,
        );
      }
    },
  );

  it.each(['en', 'ur'])(
    'locked screen (%s): design "Stopped" strings, one language, no action, no error content, no contact slot yet',
    async lang => {
      const renderer = await render(<FatalLockedScreen lang={lang} />);
      const nodes = textNodes(renderer);
      const texts = nodes.map(n => n.text);
      const other = lang === 'en' ? 'ur' : 'en';
      expect(texts).toEqual(
        expect.arrayContaining([
          STRINGS[lang].stopTitle,
          STRINGS[lang].stopBody,
        ]),
      );
      expect(texts).not.toContain(STRINGS[other].stopBody);
      const body = nodes.find(n => n.text === STRINGS[lang].stopBody);
      expect(body.style.writingDirection).toBe(lang === 'ur' ? 'rtl' : 'ltr');
      // Loop lock: no button, the agent closes and reopens the app.
      expect(
        renderer.root.findAll(n => typeof n.props.onPress === 'function'),
      ).toEqual([]);
      expect(texts.join('\n')).not.toMatch(NO_ERROR_CONTENT);
      // No invented supervisor number: the slot is empty until event setup.
      expect(
        renderer.root.findAllByProps({ testID: 'supervisor-contact-slot' }),
      ).toEqual([]);
      expect(texts.join('\n')).not.toMatch(/[0-9]{4,}/);
    },
  );

  it('locked screen: the supervisor contact slot renders a provided value LTR', async () => {
    // Fictitious placeholder for the test only, not shipped anywhere.
    const renderer = await render(
      <FatalLockedScreen supervisorContact="Supervisor A01" />,
    );
    expect(
      renderer.root.findAllByProps({ testID: 'supervisor-contact-slot' })
        .length,
    ).toBeGreaterThan(0);
    const value = textNodes(renderer).find(n => n.text === 'Supervisor A01');
    expect(value.style.writingDirection).toBe('ltr');
  });
});
