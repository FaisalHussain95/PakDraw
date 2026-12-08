/**
 * PD-037 — DEV-only demo seed (debug builds). Required only behind a literal
 * `__DEV__ ? require('./devDemo') : …`, which Metro folds away in the field
 * bundle (F6, checked by scripts/check-field-bundle.js). Fictitious values
 * from the approved design.
 */
export const DEMO_EVENT = Object.freeze({
  name: 'Community Raffle — Iqbal Park',
  deviceCode: 'A03',
});

/** The design's demo starts at 127 registered today, next ticket 428. */
export const DEMO_REGISTRY_SEED = Object.freeze({
  nextTicket: 428,
  count: 127,
});
