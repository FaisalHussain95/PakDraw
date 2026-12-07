/**
 * Side-effect module imported FIRST by mobile/index.js (before App), so the
 * PD-020 global error handlers are in place before any app code runs.
 */
import { installGlobalErrorHandlers } from './globalHandlers';
import { fatalReset } from '../app/fatalReset';

// Fatal errors reset the app to the start screen (owner decision (a)).
installGlobalErrorHandlers({ onFatal: fatalReset.reportFatal });
