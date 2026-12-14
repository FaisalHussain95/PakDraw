/**
 * PD-037 — Demo scan source for DEV builds only (`__DEV__`). Replays the
 * approved design's fictitious scenarios through the same contract as the
 * future native scanner, so the whole agent flow can be walked without
 * camera, OCR or HMAC. Never used in the field build (scanSources.js).
 *
 * Fictitious data only (CLAUDE.md, D-7): IDs start with 99999, names are
 * the design's placeholders. Field shape follows ADR-0001 §4.2 (ISO dates,
 * wire statuses); `correctedFrom` is the optional mark index (confirmModel).
 *
 * scanSource({ side, trigger, onPhase, signal }) -> Promise<outcome>
 *   outcome: { kind: 'fields', side, fields, needsBack, ref? }
 *          | { kind: 'duplicate', ticket, device, justNow }
 *          | { kind: 'none' }
 */

export const DEMO_SCENARIOS = Object.freeze([
  'cnic',
  'nicop',
  'dup',
  'rescan',
  'minor',
  'expired',
]);

const f = (value, status = 'proposed', extra) => ({
  value,
  status,
  ...(extra || {}),
});

const FAKE_ID = '99999-1234567-1';

/**
 * Design `scenData`, in the ADR-0001 field shape. D-27: one side alone is at
 * most 'proposed'; 'confirmed' only on the back (MRZ) pass, for fields the
 * MRZ and the front agree on. Sex is never confirmed.
 */
export function demoFields(scenario, side = 'front') {
  if (scenario === 'nicop' && side === 'back') {
    // MRZ fields only; the front supplies the rest (merge in the reducer).
    return {
      identityNumber: f(FAKE_ID, 'confirmed'),
      name: f('Naqli Khan', 'confirmed'),
      gender: f('M'),
      dateOfBirth: f('1990-03-14', 'uncertain'),
      dateOfExpiry: f('2031-06-20', 'confirmed'),
    };
  }
  if (scenario === 'nicop') {
    return {
      identityNumber: f(FAKE_ID),
      name: f('Naqli Khan'),
      nameUrdu: f(null, 'missing'),
      relationType: f('unknown', 'uncertain'),
      relationName: f('Fake Ahmed'),
      gender: f('M'),
      dateOfBirth: f('1990-03-14', 'uncertain'),
      dateOfExpiry: f('2031-06-20'),
    };
  }
  if (scenario === 'minor' || scenario === 'expired') {
    return {
      identityNumber: f(FAKE_ID),
      name: f('Naqli Khan'),
      nameUrdu: f('نقلی خان'),
      relationType: f('father'),
      relationName: f('Fake Ahmed'),
      gender: f('M'),
      dateOfBirth: f(scenario === 'minor' ? '2010-11-02' : '1990-03-14'),
      dateOfExpiry: f(scenario === 'minor' ? '2031-06-20' : '2024-06-20'),
    };
  }
  // cnic (default): the check digit was corrected by native.
  return {
    identityNumber: f(FAKE_ID, 'proposed', {
      corrected: true,
      correctedFrom: 14,
    }),
    name: f('Ayesha Qureshi'),
    nameUrdu: f('عائشہ قریشی'),
    relationType: f('father'),
    relationName: f('Fake Ahmed'),
    gender: f('F'),
    dateOfBirth: f('1990-03-14'),
    dateOfExpiry: f('2031-06-20'),
  };
}

export function demoOutcome(scenario, side) {
  if (scenario === 'dup') {
    return { kind: 'duplicate', ticket: 193, device: 'A01', justNow: false };
  }
  if (scenario === 'rescan') {
    return { kind: 'duplicate', ticket: 427, device: 'A03', justNow: true };
  }
  return {
    kind: 'fields',
    side,
    fields: demoFields(scenario, side),
    needsBack: scenario === 'nicop' && side === 'front',
  };
}

/** Design timings (ms): closer, found, capture, result; shutter result. */
export const DEMO_TIMINGS = Object.freeze({
  closer: 900,
  found: 1900,
  capture: 2700,
  result: 3400,
  shutter: 600,
});

/**
 * @param {{ scenario?: string, scenarios?: string[],
 *           issueRef?: (idValue: string) => string|null }} [options]
 *        a fixed scenario, or a list cycled one card at a time (default:
 *        all); `issueRef` (DEV fakes) adds the card's ref to 'fields'
 *        outcomes, as native `onIdStable` will.
 */
export function createDemoScanSource(options = {}) {
  const issueRef =
    typeof options.issueRef === 'function' ? options.issueRef : null;
  const list = options.scenario
    ? [options.scenario]
    : options.scenarios || DEMO_SCENARIOS;
  let index = 0;
  let current = list[0];

  return function demoScanSource({ side, trigger, onPhase, signal }) {
    if (side === 'front' && trigger !== 'shutter') {
      current = list[index % list.length];
      index += 1;
    }
    const scenario = current;
    return new Promise(resolve => {
      const timers = [];
      const at = (ms, fn) => timers.push(setTimeout(fn, ms));
      const done = () => {
        const outcome = demoOutcome(scenario, side);
        if (issueRef && outcome.kind === 'fields') {
          const ref = issueRef(outcome.fields.identityNumber.value);
          resolve(ref ? { ...outcome, ref } : outcome);
          return;
        }
        resolve(outcome);
      };
      if (signal) {
        signal.addEventListener('abort', () => {
          timers.forEach(clearTimeout);
          resolve({ kind: 'none' });
        });
      }
      if (trigger === 'shutter') {
        at(DEMO_TIMINGS.shutter, done);
        return;
      }
      const phase = (p, g) => () => onPhase && onPhase(p, g);
      at(DEMO_TIMINGS.closer, phase('search', 'closer'));
      at(DEMO_TIMINGS.found, phase('found', 'still'));
      at(DEMO_TIMINGS.capture, phase('capture', 'got'));
      at(DEMO_TIMINGS.result, done);
    });
  };
}
