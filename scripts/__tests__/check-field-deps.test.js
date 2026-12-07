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
