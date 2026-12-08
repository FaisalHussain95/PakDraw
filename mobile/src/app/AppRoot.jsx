import React, { useSyncExternalStore } from 'react';
import App from '../../App';
import FatalBoundary from './FatalBoundary';
import FatalLockedScreen from './FatalLockedScreen';
import { fatalReset } from './fatalReset';

/**
 * Registered root component (mobile/index.js). Keys the whole app tree by
 * the fatal-reset generation: a fatal error remounts App (the registration
 * start screen) with fresh state and shows the neutral notice.
 *
 * Re-renders only when the controller snapshot changes (a fatal error or a
 * notice dismissal), never on the registration path.
 *
 * `services` (PD-082, debug build): { pakEvent, pakStore, pakAuth } for
 * the role router (ADR-0001 A4); default: App's DEV fakes. They live
 * outside the keyed tree, so a fatal reset re-reads the same device state.
 */
export default function AppRoot({ controller = fatalReset, services }) {
  const { generation, notice, locked } = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
  );
  if (locked) {
    return <FatalLockedScreen />;
  }
  return (
    <FatalBoundary key={generation} onFatal={controller.reportFatal}>
      <App
        {...services}
        fatalNotice={notice}
        onDismissFatalNotice={controller.dismissNotice}
      />
    </FatalBoundary>
  );
}
