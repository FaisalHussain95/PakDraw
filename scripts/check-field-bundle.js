#!/usr/bin/env node
/**
 * PD-037 security review F6: the field JS bundle must not contain the DEV
 * demo data (fictitious scenarios, demo event). The app keeps it out with a
 * literal `__DEV__ ? require('./demoScanSource') : …`, which Metro folds
 * away when bundling with dev=false; this check proves it on a real bundle.
 *
 * PD-082: until the admin UI ships in the field build, the mode chooser,
 * the admin screens, their strings and the DEV fakes of the native modules
 * are kept out the same way (App.jsx `__DEV__ ? require('./src/flow/
 * RoleRouter') : null`, services/pakServices.js `__DEV__ ?
 * require('./devFakes') : null`).
 * ADMIN_MARKERS are their string literals (screen testIDs, EN strings).
 *
 * Usage (repo root):
 *   node scripts/check-field-bundle.js <bundle.js>
 *       check an existing bundle (e.g. one extracted from the field APK)
 *   node scripts/check-field-bundle.js [--config <metro.config.js>]
 *       build a minified dev=false Android bundle of mobile/index.js into a
 *       temp dir with the React Native CLI, check it, delete it
 *
 * Rules (marker names are printed, never surrounding bundle text):
 *   FIELD-BUNDLE-DEMO-DATA  a demo marker is present (fictitious ID prefix
 *                           with dash, demo names, demo event, demo module)
 *   FIELD-BUNDLE-ADMIN-UI   an admin-shell marker is present (PD-082)
 *   FIELD-BUNDLE-DEV-MODE   the bundle was not built with dev=false
 *   FIELD-BUNDLE-NOT-APP    the file does not look like the PakDraw bundle
 *
 * TODO(PD-005): run this in CI on the bundle packaged by assembleField
 * (needs Gradle; for now the npm script builds its own bundle).
 */
'use strict';

const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '..');

const DEMO_MARKERS = Object.freeze([
  '99999-',
  'Naqli',
  'Ayesha',
  'Qureshi',
  'Fake Ahmed',
  'Iqbal Park',
  'Community Raffle',
  'DEMO_SCENARIOS',
  'DEMO_EVENT',
  'DEMO_REGISTRY_SEED',
]);
const ADMIN_MARKERS = Object.freeze([
  'mode-chooser-screen',
  'create-event-screen',
  'admin-home-screen',
  'supervisor-tools-screen',
  'abandon-event-screen',
  'Create an event',
  'Join an event',
  'Supervisor tools',
  'Creating the event keys',
  'Pairing comes in a later build',
  "this event's data cannot be recovered",
  'DEV_ADMIN_DEMO_DEVICES',
  // The in-memory A4 fakes (mobile/src/services/devFakes.js): their export
  // names and their error message. The old names stay as markers so a
  // revived copy is caught too.
  'createFakeAdminServices',
  'devAdminServices',
  'createFakeDevice',
  'createFakeServices',
  'devFakeServices',
  'PakDraw DEV fake rejected the call',
  // Literals only the fakes use: the fake-ref prefix and the fake event-id
  // prefix (security review hardening).
  'PDREF|',
  'DevEvent',
]);
const DEV_FALSE = '__DEV__=false';
const APP_MARKER = 'PakDraw';

/**
 * @param {string} text bundle source
 * @returns {{ rule: string, marker?: string }[]}
 */
function checkBundleText(text) {
  const violations = [];
  if (typeof text !== 'string' || !text.includes(APP_MARKER)) {
    return [{ rule: 'FIELD-BUNDLE-NOT-APP' }];
  }
  if (!text.includes(DEV_FALSE)) {
    violations.push({ rule: 'FIELD-BUNDLE-DEV-MODE' });
  }
  for (const marker of DEMO_MARKERS) {
    if (text.includes(marker)) {
      violations.push({ rule: 'FIELD-BUNDLE-DEMO-DATA', marker });
    }
  }
  for (const marker of ADMIN_MARKERS) {
    if (text.includes(marker)) {
      violations.push({ rule: 'FIELD-BUNDLE-ADMIN-UI', marker });
    }
  }
  return violations;
}

function buildBundle(outFile, configPath) {
  const args = [
    'react-native',
    'bundle',
    '--platform',
    'android',
    '--dev',
    'false',
    '--minify',
    'true',
    '--entry-file',
    'index.js',
    '--bundle-output',
    outFile,
  ];
  if (configPath) {
    args.push('--config', path.resolve(configPath));
  }
  const res = spawnSync('npx', args, {
    cwd: path.join(REPO_ROOT, 'mobile'),
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  return res.status === 0 && fs.existsSync(outFile);
}

function main(argv) {
  let configPath = null;
  let bundle = null;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--config') {
      configPath = argv[i + 1];
      i += 1;
    } else {
      bundle = argv[i];
    }
  }
  let tmpDir = null;
  if (!bundle) {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pakdraw-field-bundle-'));
    bundle = path.join(tmpDir, 'field.android.js');
    if (!buildBundle(bundle, configPath)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      console.error(
        'FAIL FIELD-BUNDLE-BUILD: could not build the field bundle',
      );
      return 1;
    }
  }
  try {
    const violations = checkBundleText(fs.readFileSync(bundle, 'utf8'));
    if (violations.length) {
      for (const v of violations) {
        console.error(
          `FAIL ${v.rule}${v.marker ? ` (marker "${v.marker}")` : ''}`,
        );
      }
      return 1;
    }
    console.log(
      'PASS check-field-bundle: no demo data, no admin UI, dev=false',
    );
    return 0;
  } finally {
    if (tmpDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = { checkBundleText, DEMO_MARKERS, ADMIN_MARKERS, main };
