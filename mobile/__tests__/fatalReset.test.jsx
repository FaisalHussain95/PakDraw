/**
 * PD-020, owner decision (a): a fatal JS error resets the app to the
 * registration start screen, drops in-progress state, shows a neutral
 * notice, and a loop guard stops after more than 3 fatals in 60 s.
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
      renderer = ReactTestRenderer.create(<AppRoot controller={controller} />);
    });
    return renderer;
  }

  it('starts on the start screen without a notice', async () => {
    const renderer = await mount(createFatalResetController());
    expect(renderer.root.findByProps({ testID: 'event-screen' })).toBeTruthy();
    expect(
      renderer.root.findAllByProps({ testID: 'fatal-reset-notice' }),
    ).toEqual([]);
  });

  it('a fatal from the global handler remounts the start screen with the notice', async () => {
    const controller = createFatalResetController();
    const renderer = await mount(controller);
    const before = renderer.root.findByType(FatalBoundary).instance;
    await act(() => controller.reportFatal());
    expect(renderer.root.findByType(FatalBoundary).instance).not.toBe(before);
    expect(renderer.root.findByProps({ testID: 'event-screen' })).toBeTruthy();
    expect(allText(renderer)).toContain(FATAL_STRINGS.en.resetNotice);

    const notice = () =>
      renderer.root.findAll(
        n =>
          n.props.testID === 'fatal-reset-notice' && typeof n.type !== 'string',
      )[0];

    // Banner sits at the top of the start screen.
    const bannerStyle = StyleSheet.flatten(notice().props.style);
    expect(bannerStyle).toMatchObject({ position: 'absolute', top: 0 });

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
    expect(closeStyle.minWidth).toBeGreaterThanOrEqual(48);
    expect(closeStyle.minHeight).toBeGreaterThanOrEqual(48);
    expect(allText(renderer)).toContain(FATAL_STRINGS.en.resetNotice);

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
    // Generation 1's start screen throws on every render (React retries a
    // failed render, so a one-shot throw could be recovered without the
    // boundary). It stops once the boundary has reset to generation 2.
    const EventScreen = require('../src/screens/EventScreen');
    const original = EventScreen.default;
    let throwing = true;
    controller.subscribe(() => {
      if (controller.getSnapshot().generation >= 2) {
        throwing = false;
      }
    });
    const spy = jest.spyOn(EventScreen, 'default').mockImplementation(props => {
      if (throwing) {
        throw new Error(ERROR_TEXT);
      }
      return original(props);
    });
    await act(() => controller.reportFatal());
    expect(controller.getSnapshot().generation).toBe(2);
    spy.mockRestore();
    const text = allText(renderer);
    expect(renderer.root.findByProps({ testID: 'event-screen' })).toBeTruthy();
    expect(text).toContain(FATAL_STRINGS.en.resetNotice);
    expect(text).toContain(FATAL_STRINGS.ur.resetNotice);
    expect(text).not.toMatch(/99999|Fictitious|Render failed|Error|E_[A-Z]/);
    expect(controller.getSnapshot().locked).toBe(false);
  });

  it('loop guard: repeated fatals end on the static locked screen', async () => {
    const controller = createFatalResetController();
    const renderer = await mount(controller);
    for (let i = 0; i <= MAX_FATALS; i += 1) {
      await act(() => controller.reportFatal());
    }
    expect(
      renderer.root.findByProps({ testID: 'fatal-locked-screen' }),
    ).toBeTruthy();
    expect(renderer.root.findAllByProps({ testID: 'event-screen' })).toEqual(
      [],
    );
    const text = allText(renderer);
    expect(text).toContain(FATAL_STRINGS.en.lockedTitle);
    expect(text).toContain(FATAL_STRINGS.ur.lockedBody);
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

  it('banner: EN then UR (RTL), >= 20sp, no error content', async () => {
    const controller = createFatalResetController();
    const renderer = await render(<AppRoot controller={controller} />);
    await act(() => controller.reportFatal());
    const nodes = textNodes(renderer);
    const en = nodes.find(n => n.text === FATAL_STRINGS.en.resetNotice);
    const ur = nodes.find(n => n.text === FATAL_STRINGS.ur.resetNotice);
    expect(en.style.fontSize).toBeGreaterThanOrEqual(20);
    expect(ur.style).toMatchObject({
      writingDirection: 'rtl',
      textAlign: 'right',
    });
    expect(ur.style.fontSize).toBeGreaterThanOrEqual(20);
    expect(nodes.indexOf(en)).toBeLessThan(nodes.indexOf(ur));
    const banner = renderer.root.findAll(
      n =>
        n.props.testID === 'fatal-reset-notice' && typeof n.type !== 'string',
    )[0];
    for (const t of banner.findAllByType(Text)) {
      expect([].concat(t.props.children).join('')).not.toMatch(
        NO_ERROR_CONTENT,
      );
    }
  });

  it('locked screen: both languages, UR RTL, no error content, no contact slot yet', async () => {
    const renderer = await render(<FatalLockedScreen />);
    const nodes = textNodes(renderer);
    const texts = nodes.map(n => n.text);
    expect(texts).toEqual(
      expect.arrayContaining([
        FATAL_STRINGS.en.lockedTitle,
        FATAL_STRINGS.ur.lockedTitle,
        FATAL_STRINGS.en.lockedBody,
        FATAL_STRINGS.ur.lockedBody,
      ]),
    );
    const ur = nodes.find(n => n.text === FATAL_STRINGS.ur.lockedBody);
    expect(ur.style.writingDirection).toBe('rtl');
    expect(texts.join('\n')).not.toMatch(NO_ERROR_CONTENT);
    // No invented supervisor number: the slot is empty until event setup.
    expect(
      renderer.root.findAllByProps({ testID: 'supervisor-contact-slot' }),
    ).toEqual([]);
    expect(texts.join('\n')).not.toMatch(/[0-9]{4,}/);
  });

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
