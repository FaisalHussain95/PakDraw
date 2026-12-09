'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const { checkFieldManifest } = require('../check-field-manifest');

const REAL_RES = path.resolve(
  __dirname,
  '../../mobile/android/app/src/main/res',
);
const FIELD_OVERLAY = path.resolve(
  __dirname,
  '../../mobile/android/app/src/field/AndroidManifest.xml',
);

const GOOD = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="pk.pakdraw.app">
  <uses-permission android:name="android.permission.CAMERA" />
  <!-- <uses-permission android:name="android.permission.INTERNET" /> comment must be ignored -->
  <application
    android:allowBackup="false"
    android:dataExtractionRules="@xml/data_extraction_rules"
    android:fullBackupContent="@xml/backup_rules"
    android:usesCleartextTraffic="false">
  </application>
</manifest>`;

const rules = violations => violations.map(v => v.rule);

test('a hardened merged manifest passes (with the real res/xml rules)', () => {
  assert.deepEqual(checkFieldManifest(GOOD, { resDirs: [REAL_RES] }), []);
});

test('FIELD-NO-INTERNET: INTERNET from any form fails with a named rule', () => {
  for (const tag of ['uses-permission', 'uses-permission-sdk-23']) {
    const bad = GOOD.replace(
      '<application',
      `<${tag} android:name="android.permission.INTERNET" />\n  <application`,
    );
    assert.ok(
      rules(checkFieldManifest(bad, { resDirs: [REAL_RES] })).includes(
        'FIELD-NO-INTERNET',
      ),
    );
  }
});

test('FIELD-NO-NETWORK-PERM: network state permissions fail', () => {
  const bad = GOOD.replace(
    '<application',
    '<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE"/>\n<application',
  );
  assert.deepEqual(rules(checkFieldManifest(bad, { resDirs: [REAL_RES] })), [
    'FIELD-NO-NETWORK-PERM',
  ]);
});

test('FIELD-NO-BACKUP: allowBackup true or missing fails', () => {
  const bad = GOOD.replace(
    'android:allowBackup="false"',
    'android:allowBackup="true"',
  );
  assert.deepEqual(rules(checkFieldManifest(bad, { resDirs: [REAL_RES] })), [
    'FIELD-NO-BACKUP',
  ]);
  const missing = GOOD.replace('android:allowBackup="false"', '');
  assert.deepEqual(
    rules(checkFieldManifest(missing, { resDirs: [REAL_RES] })),
    ['FIELD-NO-BACKUP'],
  );
});

test('FIELD-DATA-EXTRACTION: missing attribute or permissive rules fail', () => {
  const noRules = GOOD.replace(
    'android:dataExtractionRules="@xml/data_extraction_rules"',
    '',
  );
  assert.deepEqual(
    rules(checkFieldManifest(noRules, { resDirs: [REAL_RES] })),
    ['FIELD-DATA-EXTRACTION'],
  );

  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'pakdraw-res-'));
  fs.mkdirSync(path.join(tmp, 'xml'));
  fs.writeFileSync(
    path.join(tmp, 'xml', 'data_extraction_rules.xml'),
    '<data-extraction-rules><cloud-backup/><device-transfer/></data-extraction-rules>',
  );
  fs.copyFileSync(
    path.join(REAL_RES, 'xml', 'backup_rules.xml'),
    path.join(tmp, 'xml', 'backup_rules.xml'),
  );
  const v = checkFieldManifest(GOOD, { resDirs: [tmp] });
  assert.ok(v.length >= 2);
  assert.ok(v.every(x => x.rule === 'FIELD-DATA-EXTRACTION'));
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('FIELD-NO-CLEARTEXT and FIELD-NOT-DEBUGGABLE', () => {
  const bad = GOOD.replace(
    'android:usesCleartextTraffic="false"',
    'android:usesCleartextTraffic="true" android:debuggable="true"',
  );
  assert.deepEqual(
    rules(checkFieldManifest(bad, { resDirs: [REAL_RES] })).sort(),
    ['FIELD-NO-CLEARTEXT', 'FIELD-NOT-DEBUGGABLE'],
  );
});

test('the field overlay source removes INTERNET with tools:node="remove"', () => {
  const overlay = fs.readFileSync(FIELD_OVERLAY, 'utf8');
  assert.match(
    overlay,
    /<uses-permission\s+android:name="android\.permission\.INTERNET"\s+tools:node="remove"\s*\/>/,
  );
});

const withComponents = inner =>
  GOOD.replace('  </application>', `${inner}\n  </application>`);

test('FIELD-COMPONENTS: allowlisted components pass', () => {
  const ok = withComponents(`
    <activity android:name="pk.pakdraw.app.MainActivity" android:exported="true" />
    <provider android:name="androidx.startup.InitializationProvider" android:exported="false">
      <meta-data android:name="androidx.lifecycle.ProcessLifecycleInitializer" android:value="androidx.startup" />
    </provider>`);
  assert.deepEqual(checkFieldManifest(ok, { resDirs: [REAL_RES] }), []);
});

test('FIELD-NO-PROFILEINSTALLER: its initializer and receiver each fail', () => {
  const bad = withComponents(`
    <provider android:name="androidx.startup.InitializationProvider" android:exported="false">
      <meta-data android:name="androidx.profileinstaller.ProfileInstallerInitializer" android:value="androidx.startup" />
    </provider>
    <receiver android:name="androidx.profileinstaller.ProfileInstallReceiver" android:exported="true" />`);
  assert.deepEqual(rules(checkFieldManifest(bad, { resDirs: [REAL_RES] })), [
    'FIELD-NO-PROFILEINSTALLER',
    'FIELD-NO-PROFILEINSTALLER',
  ]);
});

test('the app manifest source removes the profileinstaller initializer and receiver', () => {
  const main = fs.readFileSync(
    path.resolve(
      __dirname,
      '../../mobile/android/app/src/main/AndroidManifest.xml',
    ),
    'utf8',
  );
  assert.match(
    main,
    /<meta-data\s+android:name="androidx\.profileinstaller\.ProfileInstallerInitializer"\s+tools:node="remove"\s*\/>/,
  );
  assert.match(
    main,
    /<receiver\s+android:name="androidx\.profileinstaller\.ProfileInstallReceiver"\s+tools:node="remove"\s*\/>/,
  );
});

test('FIELD-COMPONENTS: the owner-kept ML Kit components pass', () => {
  const ok = withComponents(`
    <service android:name="com.google.mlkit.common.internal.MlKitComponentDiscoveryService" android:exported="false" />
    <service android:name="com.google.android.datatransport.runtime.backends.TransportBackendDiscovery" android:exported="false" />
    <service android:name="com.google.android.datatransport.runtime.scheduling.jobscheduling.JobInfoSchedulerService" android:exported="false" />
    <receiver android:name="com.google.android.datatransport.runtime.scheduling.jobscheduling.AlarmManagerSchedulerBroadcastReceiver" android:exported="false" />`);
  assert.deepEqual(checkFieldManifest(ok, { resDirs: [REAL_RES] }), []);
});

test('FIELD-COMPONENTS: any other component fails', () => {
  const bad = withComponents(`
    <service android:name="com.google.android.gms.measurement.AppMeasurementService" android:exported="false" />
    <provider android:name="com.google.firebase.provider.FirebaseInitProvider" android:exported="false" />
    <activity-alias android:name="pk.pakdraw.app.Alias" android:targetActivity="pk.pakdraw.app.MainActivity" />`);
  const v = checkFieldManifest(bad, { resDirs: [REAL_RES] });
  assert.equal(v.length, 3);
  assert.ok(v.every(x => x.rule === 'FIELD-COMPONENTS'));
  assert.ok(v.some(x => x.detail.startsWith('<activity-alias>')));
});

test('FIELD-COMPONENTS: a commented-out component is ignored', () => {
  const ok = withComponents('<!-- <service android:name="evil.Service" /> -->');
  assert.deepEqual(checkFieldManifest(ok, { resDirs: [REAL_RES] }), []);
});

test('FIELD-NO-MLKIT-DOWNLOAD: vision DEPENDENCIES meta-data fails', () => {
  const bad = withComponents(
    '<meta-data android:name="com.google.mlkit.vision.DEPENDENCIES" android:value="ocr,barcode" />',
  );
  assert.deepEqual(rules(checkFieldManifest(bad, { resDirs: [REAL_RES] })), [
    'FIELD-NO-MLKIT-DOWNLOAD',
  ]);
});
