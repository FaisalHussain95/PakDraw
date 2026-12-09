#!/usr/bin/env node
/**
 * PD-004 AC1-AC2 / PD-005 AC2: fail if the merged manifest of the `field`
 * variant breaks an invariant. Each violation is reported with a named rule.
 *
 * Usage:
 *   node scripts/check-field-manifest.js [path/to/merged/AndroidManifest.xml]
 *
 * Without an argument, the merged field manifest is searched under
 * mobile/android/app/build/intermediates (run `./gradlew :app:assembleField`
 * or `:app:processFieldMainManifest` first).
 *
 * Rules:
 *   FIELD-NO-INTERNET     no android.permission.INTERNET (any uses-permission form)
 *   FIELD-NO-NETWORK-PERM no ACCESS_NETWORK_STATE / *_WIFI_STATE / CHANGE_NETWORK_STATE
 *   FIELD-NO-BACKUP       <application android:allowBackup="false">
 *   FIELD-DATA-EXTRACTION dataExtractionRules and fullBackupContent set, and the
 *                         referenced XML files exclude every domain
 *   FIELD-NO-CLEARTEXT    usesCleartextTraffic is not "true"
 *   FIELD-NOT-DEBUGGABLE  android:debuggable is not "true"
 *   FIELD-COMPONENTS      every <activity>, <activity-alias>, <service>,
 *                         <receiver> and <provider> is in FIELD_COMPONENTS
 *                         below (allowlist, review M9). A new library
 *                         component fails until a reviewed change adds it.
 *   FIELD-NO-MLKIT-DOWNLOAD no <meta-data com.google.mlkit.vision.DEPENDENCIES>
 *                         (asks Play Services to download ML Kit models at
 *                         install; review H2, ADR-0006 §5)
 *   FIELD-NO-PROFILEINSTALLER no androidx.profileinstaller initializer
 *                         <meta-data> and no ProfileInstallReceiver: the
 *                         installer writes files/profileInstalled outside the
 *                         PakStore directory at runtime (PD-070 review, point 9;
 *                         removed with tools:node="remove" in the app manifest)
 */
'use strict';

const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '..');
const APP_DIR = path.join(REPO_ROOT, 'mobile', 'android', 'app');
const DEFAULT_RES_DIRS = [
  path.join(APP_DIR, 'src', 'field', 'res'),
  path.join(APP_DIR, 'src', 'main', 'res'),
];

const NETWORK_PERMISSIONS = [
  'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.ACCESS_WIFI_STATE',
  'android.permission.CHANGE_NETWORK_STATE',
  'android.permission.CHANGE_WIFI_STATE',
];

/**
 * Components allowed in the merged field manifest, each with its reason.
 * Seeded from the real merged field manifest (2026-12-08). Adding an entry
 * needs lead-dev review (ADR-0006 §5 for ML Kit entries).
 */
const FIELD_COMPONENTS = new Map([
  ['pk.pakdraw.app.MainActivity', 'our single activity'],
  [
    'androidx.startup.InitializationProvider',
    'androidx.startup (lifecycle, emoji2 initializers; profileinstaller removed)',
  ],
  // Bundled ML Kit (ADR-0006 §5). Telemetry components kept by owner decision
  // D-41 (ML Kit terms); inert without INTERNET.
  [
    'com.google.mlkit.common.internal.MlKitComponentDiscoveryService',
    'ML Kit component registry (bundled ML Kit)',
  ],
  [
    'com.google.android.datatransport.runtime.backends.TransportBackendDiscovery',
    'ML Kit telemetry, kept by owner decision D-41',
  ],
  [
    'com.google.android.datatransport.runtime.scheduling.jobscheduling.JobInfoSchedulerService',
    'ML Kit telemetry, kept by owner decision D-41',
  ],
  [
    'com.google.android.datatransport.runtime.scheduling.jobscheduling.AlarmManagerSchedulerBroadcastReceiver',
    'ML Kit telemetry, kept by owner decision D-41',
  ],
]);

/** androidx.profileinstaller entries that must be removed (PD-070 point 9). */
const PROFILE_INSTALLER_INITIALIZER =
  'androidx.profileinstaller.ProfileInstallerInitializer';
const PROFILE_INSTALL_RECEIVER =
  'androidx.profileinstaller.ProfileInstallReceiver';

// activity-alias before activity: the regex alternation takes the first match.
const COMPONENT_TAGS = [
  'activity-alias',
  'activity',
  'service',
  'receiver',
  'provider',
];

function declaredComponents(xml) {
  const out = [];
  const re = new RegExp(`<(${COMPONENT_TAGS.join('|')})\\b[^>]*>`, 'g');
  let m;
  while ((m = re.exec(xml)) !== null) {
    out.push({ tag: m[1], name: attr(m[0], 'name') || '(unnamed)' });
  }
  return out;
}

const CLOUD_DOMAINS = ['root', 'file', 'database', 'sharedpref', 'external'];

function stripComments(xml) {
  return xml.replace(/<!--[\s\S]*?-->/g, '');
}

function attr(tag, name) {
  const re = new RegExp(`\\bandroid:${name}\\s*=\\s*"([^"]*)"`);
  const m = tag.match(re);
  return m ? m[1] : null;
}

function declaredPermissions(xml) {
  const perms = [];
  const re = /<uses-permission(?:-sdk-23|-sdk-m)?\b[^>]*>/g;
  let m;
  while ((m = re.exec(xml)) !== null) {
    const name = attr(m[0], 'name');
    if (name) {
      perms.push(name);
    }
  }
  return perms;
}

function applicationTag(xml) {
  const m = xml.match(/<application\b[^>]*>/);
  return m ? m[0] : null;
}

function resolveXmlResource(ref, resDirs) {
  const m = /^@xml\/([A-Za-z0-9_]+)$/.exec(ref || '');
  if (!m) {
    return null;
  }
  for (const dir of resDirs) {
    const candidate = path.join(dir, 'xml', `${m[1]}.xml`);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

/** Every listed domain must be excluded with path "." and nothing included. */
function rulesExcludeAll(xml, sections) {
  const problems = [];
  const clean = stripComments(xml);
  for (const { tag, domains } of sections) {
    let body = clean;
    if (tag) {
      const m = clean.match(
        new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`),
      );
      if (!m) {
        problems.push(`<${tag}> section missing`);
        continue;
      }
      body = m[1];
    }
    if (/<include\b/.test(body)) {
      problems.push(`<${tag || 'rules'}> contains <include>`);
    }
    for (const domain of domains) {
      const re = new RegExp(
        `<exclude\\b[^>]*domain="${domain}"[^>]*path="\\."`,
      );
      const re2 = new RegExp(
        `<exclude\\b[^>]*path="\\."[^>]*domain="${domain}"`,
      );
      if (!re.test(body) && !re2.test(body)) {
        problems.push(
          `<${tag || 'rules'}> does not exclude domain "${domain}"`,
        );
      }
    }
  }
  return problems;
}

/**
 * @param {string} manifestXml merged manifest content
 * @param {{ resDirs?: string[] }} [options]
 * @returns {{ rule: string, detail: string }[]} violations (empty = pass)
 */
function checkFieldManifest(manifestXml, options = {}) {
  const resDirs = options.resDirs || DEFAULT_RES_DIRS;
  const xml = stripComments(manifestXml);
  const violations = [];
  const perms = declaredPermissions(xml);

  if (perms.includes('android.permission.INTERNET')) {
    violations.push({
      rule: 'FIELD-NO-INTERNET',
      detail: 'android.permission.INTERNET is declared',
    });
  }
  for (const p of NETWORK_PERMISSIONS) {
    if (perms.includes(p)) {
      violations.push({
        rule: 'FIELD-NO-NETWORK-PERM',
        detail: `${p} is declared`,
      });
    }
  }

  for (const { tag, name } of declaredComponents(xml)) {
    if (name === PROFILE_INSTALL_RECEIVER) {
      violations.push({
        rule: 'FIELD-NO-PROFILEINSTALLER',
        detail: `<${tag}> ${name} is declared`,
      });
    } else if (!FIELD_COMPONENTS.has(name)) {
      violations.push({
        rule: 'FIELD-COMPONENTS',
        detail: `<${tag}> ${name} is not in the field allowlist`,
      });
    }
  }
  const metaRe = /<meta-data\b[^>]*>/g;
  let meta;
  while ((meta = metaRe.exec(xml)) !== null) {
    if (attr(meta[0], 'name') === PROFILE_INSTALLER_INITIALIZER) {
      violations.push({
        rule: 'FIELD-NO-PROFILEINSTALLER',
        detail: `meta-data ${PROFILE_INSTALLER_INITIALIZER} is declared`,
      });
    }
    if (attr(meta[0], 'name') === 'com.google.mlkit.vision.DEPENDENCIES') {
      violations.push({
        rule: 'FIELD-NO-MLKIT-DOWNLOAD',
        detail: 'meta-data com.google.mlkit.vision.DEPENDENCIES is declared',
      });
    }
  }

  const app = applicationTag(xml);
  if (!app) {
    violations.push({
      rule: 'FIELD-NO-BACKUP',
      detail: '<application> element not found',
    });
    return violations;
  }

  if (attr(app, 'allowBackup') !== 'false') {
    violations.push({
      rule: 'FIELD-NO-BACKUP',
      detail: 'android:allowBackup is not "false"',
    });
  }
  if (attr(app, 'usesCleartextTraffic') === 'true') {
    violations.push({
      rule: 'FIELD-NO-CLEARTEXT',
      detail: 'android:usesCleartextTraffic="true"',
    });
  }
  if (attr(app, 'debuggable') === 'true') {
    violations.push({
      rule: 'FIELD-NOT-DEBUGGABLE',
      detail: 'android:debuggable="true"',
    });
  }

  const checks = [
    {
      attrName: 'dataExtractionRules',
      sections: [
        { tag: 'cloud-backup', domains: CLOUD_DOMAINS },
        { tag: 'device-transfer', domains: CLOUD_DOMAINS },
      ],
    },
    {
      attrName: 'fullBackupContent',
      sections: [{ tag: 'full-backup-content', domains: CLOUD_DOMAINS }],
    },
  ];
  for (const { attrName, sections } of checks) {
    const ref = attr(app, attrName);
    if (!ref) {
      violations.push({
        rule: 'FIELD-DATA-EXTRACTION',
        detail: `android:${attrName} is not set`,
      });
      continue;
    }
    const file = resolveXmlResource(ref, resDirs);
    if (!file) {
      violations.push({
        rule: 'FIELD-DATA-EXTRACTION',
        detail: `${attrName} resource ${ref} not found`,
      });
      continue;
    }
    for (const problem of rulesExcludeAll(
      fs.readFileSync(file, 'utf8'),
      sections,
    )) {
      violations.push({
        rule: 'FIELD-DATA-EXTRACTION',
        detail: `${ref}: ${problem}`,
      });
    }
  }
  return violations;
}

function findMergedFieldManifests(dir) {
  const found = [];
  if (!fs.existsSync(dir)) {
    return found;
  }
  const walk = d => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, entry.name);
      if (entry.isDirectory()) {
        walk(p);
      } else if (
        entry.name === 'AndroidManifest.xml' &&
        /merged_manifests?[\\/]/.test(p) &&
        /[\\/]field[\\/]/.test(p)
      ) {
        found.push(p);
      }
    }
  };
  walk(dir);
  return found;
}

function main(argv) {
  let files = argv.slice(2);
  if (files.length === 0) {
    files = findMergedFieldManifests(
      path.join(APP_DIR, 'build', 'intermediates'),
    );
    if (files.length === 0) {
      console.error(
        'check-field-manifest: no merged field manifest found. Build first: ' +
          'cd mobile/android && ./gradlew :app:processFieldMainManifest',
      );
      return 2;
    }
  }
  let failed = false;
  for (const file of files) {
    const violations = checkFieldManifest(fs.readFileSync(file, 'utf8'));
    const rel = path.relative(REPO_ROOT, file);
    if (violations.length === 0) {
      console.log(`PASS ${rel}`);
    } else {
      failed = true;
      for (const v of violations) {
        console.error(`FAIL [${v.rule}] ${rel}: ${v.detail}`);
      }
    }
  }
  return failed ? 1 : 0;
}

module.exports = {
  checkFieldManifest,
  findMergedFieldManifests,
  FIELD_COMPONENTS,
};

if (require.main === module) {
  process.exitCode = main(process.argv);
}
