'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { checkFieldDeps } = require('../check-field-deps');

const CLEAN = `fieldRuntimeClasspath - Runtime classpath of '/field'.
+--- com.facebook.react:react-android:0.88.2
|    \\--- com.squareup.okhttp3:okhttp:4.12.0
+--- com.google.mlkit:text-recognition:16.0.1
\\--- androidx.camera:camera-camera2:1.5.0`;

test('bundled ML Kit, CameraX and RN OkHttp pass', () => {
  assert.deepEqual(checkFieldDeps(CLEAN), []);
});

test('DEPS-NO-UNBUNDLED-MLKIT', () => {
  const v = checkFieldDeps(
    `${CLEAN}\n+--- com.google.android.gms:play-services-mlkit-text-recognition:19.0.1`,
  );
  assert.deepEqual(
    v.map(x => x.rule),
    ['DEPS-NO-UNBUNDLED-MLKIT'],
  );
});

test('DEPS-NO-DOC-SCANNER', () => {
  const v = checkFieldDeps(
    `${CLEAN}\n+--- com.google.android.gms:play-services-mlkit-document-scanner:16.0.0`,
  );
  assert.ok(v.map(x => x.rule).includes('DEPS-NO-DOC-SCANNER'));
});

test('DEPS-NO-NETWORK-CLIENT', () => {
  const v = checkFieldDeps(
    `${CLEAN}\n+--- com.google.firebase:firebase-analytics:22.0.0`,
  );
  assert.deepEqual(
    v.map(x => x.rule),
    ['DEPS-NO-NETWORK-CLIENT'],
  );
});

const fs = require('fs');
const path = require('path');

const REAL_GRAPH = fs.readFileSync(
  path.join(__dirname, '../../docs/qa/mlkit-field-deps-graph.txt'),
  'utf8',
);

const details = v => v.map(x => `${x.rule} ${x.detail}`);

test('the real resolved ML Kit graph (PD-022 AC6) passes with the exact waiver', () => {
  assert.ok(REAL_GRAPH.includes('com.google.mlkit:text-recognition:16.0.1'));
  assert.ok(REAL_GRAPH.includes('play-services-mlkit-barcode-scanning:18.3.1'));
  assert.deepEqual(checkFieldDeps(REAL_GRAPH), []);
});

test('waiver: a waived artifact under a foreign root fails', () => {
  const g = `${CLEAN}
\\--- some.lib:ocr:1.0
     +--- com.google.android.gms:play-services-mlkit-text-recognition:19.0.1
     \\--- com.google.firebase:firebase-components:16.1.0`;
  assert.deepEqual(details(checkFieldDeps(g)), [
    'DEPS-NO-UNBUNDLED-MLKIT com.google.android.gms:play-services-mlkit-text-recognition',
    'DEPS-NO-NETWORK-CLIENT com.google.firebase:firebase-components',
  ]);
});

test('waiver: a thin artifact passes only under its own root', () => {
  const ok = `${CLEAN}
\\--- com.google.mlkit:barcode-scanning:17.3.0
     \\--- com.google.android.gms:play-services-mlkit-barcode-scanning:18.3.1`;
  assert.deepEqual(checkFieldDeps(ok), []);
  const other = `${CLEAN}
\\--- com.google.mlkit:barcode-scanning:17.3.0
     \\--- com.google.android.gms:play-services-mlkit-text-recognition:19.0.1`;
  assert.deepEqual(details(checkFieldDeps(other)), [
    'DEPS-NO-UNBUNDLED-MLKIT com.google.android.gms:play-services-mlkit-text-recognition',
  ]);
});

test('waiver: a (*) repeat outside a pinned root fails', () => {
  const g = `${CLEAN}
+--- com.google.mlkit:text-recognition:16.0.1
|    \\--- com.google.firebase:firebase-encoders:16.1.0
\\--- some.lib:x:1.0
     \\--- com.google.firebase:firebase-encoders:16.1.0 (*)`;
  assert.deepEqual(details(checkFieldDeps(g)), [
    'DEPS-NO-NETWORK-CLIENT com.google.firebase:firebase-encoders',
  ]);
});

test('datatransport is a network client, waived only under a pinned root (AC2)', () => {
  const outside = `${CLEAN}
\\--- some.lib:x:1.0
     \\--- com.google.android.datatransport:transport-runtime:2.2.6`;
  assert.deepEqual(details(checkFieldDeps(outside)), [
    'DEPS-NO-NETWORK-CLIENT com.google.android.datatransport:transport-runtime',
  ]);
  const top = `${CLEAN}\n+--- com.google.android.datatransport:transport-api:2.2.1`;
  assert.deepEqual(details(checkFieldDeps(top)), [
    'DEPS-NO-NETWORK-CLIENT com.google.android.datatransport:transport-api',
  ]);
  const under = `${CLEAN}
\\--- com.google.mlkit:text-recognition:16.0.1
     \\--- com.google.mlkit:common:18.11.0
          \\--- com.google.android.datatransport:transport-runtime:2.2.5 -> 2.2.6`;
  assert.deepEqual(checkFieldDeps(under), []);
});

test('waiver: a version bump away from the pin fails', () => {
  for (const entry of [
    'com.google.android.datatransport:transport-runtime:2.2.6 -> 2.3.0',
    'com.google.firebase:firebase-components:16.2.0',
    'com.google.android.gms:play-services-mlkit-text-recognition:19.0.2',
  ]) {
    const g = `${CLEAN}
\\--- com.google.mlkit:text-recognition:16.0.1
     \\--- ${entry}`;
    assert.equal(checkFieldDeps(g).length, 1, entry);
  }
});

test('SQLCipher, ZXing core and CameraX pass', () => {
  assert.deepEqual(
    checkFieldDeps(`${CLEAN}
+--- com.google.zxing:core:3.5.4
+--- net.zetetic:sqlcipher-android:4.21.0
|    \\--- androidx.sqlite:sqlite:2.7.0`),
    [],
  );
});

test('waiver: pinned -common and registry directly below the bundled root pass', () => {
  const g = `${CLEAN}
+--- com.google.mlkit:text-recognition:16.0.1
|    +--- com.google.android.gms:play-services-mlkit-text-recognition-common:19.1.0
|    |    +--- com.google.firebase:firebase-components:16.1.0
|    |    \\--- com.google.firebase:firebase-encoders-json:17.0.0 -> 17.1.0 (*)
|    \\--- com.google.firebase:firebase-encoders:16.1.0
\\--- com.google.mlkit:barcode-scanning:17.3.0
     \\--- com.google.firebase:firebase-components:16.1.0 (*)`;
  assert.deepEqual(checkFieldDeps(g), []);
});

test('L1 probe: text-recognition -> evil:lib -> firebase-encoders-json fails', () => {
  const g = `${CLEAN}
\\--- com.google.mlkit:text-recognition:16.0.1
     \\--- evil:lib:1.0
          \\--- com.google.firebase:firebase-encoders-json:17.1.0`;
  assert.deepEqual(details(checkFieldDeps(g)), [
    'DEPS-NO-NETWORK-CLIENT com.google.firebase:firebase-encoders-json',
  ]);
});

test('waiver: conflict arrow to an unpinned version fails', () => {
  const g = `${CLEAN}
\\--- com.google.mlkit:text-recognition:16.0.1
     \\--- com.google.firebase:firebase-encoders-json:17.1.0 -> 18.0.0`;
  assert.deepEqual(details(checkFieldDeps(g)), [
    'DEPS-NO-NETWORK-CLIENT com.google.firebase:firebase-encoders-json',
  ]);
});

test('waiver: unpinned bundled root version waives nothing', () => {
  const g = `${CLEAN}
\\--- com.google.mlkit:text-recognition:16.0.0
     \\--- com.google.firebase:firebase-components:16.1.0`;
  assert.deepEqual(details(checkFieldDeps(g)), [
    'DEPS-NO-NETWORK-CLIENT com.google.firebase:firebase-components',
  ]);
});

test('waiver: conflict arrow on the root without a requested version', () => {
  const g = `${CLEAN}
\\--- com.google.mlkit:text-recognition -> 16.0.1
     \\--- com.google.firebase:firebase-components:16.1.0`;
  assert.deepEqual(checkFieldDeps(g), []);
});

test('DEPS-NO-CODE-SCANNER: Google code scanner', () => {
  const v = checkFieldDeps(
    `${CLEAN}\n+--- com.google.android.gms:play-services-code-scanner:16.1.0`,
  );
  assert.deepEqual(
    v.map(x => x.rule),
    ['DEPS-NO-CODE-SCANNER'],
  );
});

test('DEPS-NO-CODE-SCANNER: legacy Mobile Vision, also when transitive', () => {
  const v = checkFieldDeps(
    `${CLEAN}\n+--- some.lib:qr:1.0\n|    \\--- com.google.android.gms:play-services-vision:20.1.3`,
  );
  assert.deepEqual(
    v.map(x => x.rule),
    ['DEPS-NO-CODE-SCANNER'],
  );
});

test('DEPS-NO-CODE-SCANNER is never waived below bundled ML Kit', () => {
  const v = checkFieldDeps(
    `${CLEAN}\n+--- com.google.mlkit:barcode-scanning:17.3.0\n|    \\--- com.google.android.gms:play-services-code-scanner:16.1.0`,
  );
  assert.deepEqual(
    v.map(x => x.rule),
    ['DEPS-NO-CODE-SCANNER'],
  );
});

test('the waiver ends with the bundled subtree', () => {
  const v = checkFieldDeps(
    `${CLEAN}\n+--- com.google.mlkit:text-recognition:16.0.1\n|    \\--- com.google.firebase:firebase-components:16.1.0\n+--- com.google.firebase:firebase-components:16.1.0`,
  );
  assert.deepEqual(
    v.map(x => x.rule),
    ['DEPS-NO-NETWORK-CLIENT'],
  );
});

test('other firebase artifacts below bundled ML Kit still fail', () => {
  const v = checkFieldDeps(
    `${CLEAN}\n+--- com.google.mlkit:text-recognition:16.0.1\n|    \\--- com.google.firebase:firebase-analytics:22.0.0`,
  );
  assert.deepEqual(
    v.map(x => x.rule),
    ['DEPS-NO-NETWORK-CLIENT'],
  );
});

test('document scanner is never waived below bundled ML Kit', () => {
  const v = checkFieldDeps(
    `${CLEAN}\n+--- com.google.mlkit:text-recognition:16.0.1\n|    \\--- com.google.android.gms:play-services-mlkit-document-scanner:16.0.0`,
  );
  assert.ok(v.map(x => x.rule).includes('DEPS-NO-DOC-SCANNER'));
});

test('flat input without tree indentation is checked strictly', () => {
  const v = checkFieldDeps(
    'fieldRuntimeClasspath\ncom.google.mlkit:text-recognition:16.0.1\ncom.google.android.gms:play-services-mlkit-text-recognition-common:19.1.0',
  );
  assert.deepEqual(
    v.map(x => x.rule),
    ['DEPS-NO-UNBUNDLED-MLKIT'],
  );
});
