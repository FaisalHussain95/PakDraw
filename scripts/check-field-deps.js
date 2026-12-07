#!/usr/bin/env node
/**
 * PD-004 AC4 / PD-005 AC2: fail if the field runtime dependency graph pulls
 * an artifact that downloads models through Play Services or needs network.
 *
 * Usage (reads Gradle `dependencies` output from a file or stdin):
 *   cd mobile/android && ./gradlew -q :app:dependencies \
 *     --configuration fieldRuntimeClasspath > ../../build-deps.txt
 *   node scripts/check-field-deps.js build-deps.txt
 *
 * Rules:
 *   DEPS-NO-UNBUNDLED-MLKIT  com.google.android.gms:play-services-mlkit-*
 *                            (thin ML Kit: models downloaded by Play Services)
 *   DEPS-NO-DOC-SCANNER      ML Kit Document Scanner (downloads modules)
 *   DEPS-NO-NETWORK-CLIENT   retrofit / volley / cronet / firebase / gms ads
 *
 * Note: OkHttp (com.squareup.okhttp3) is NOT flagged: react-android depends on
 * it for the dev server and fetch. In the field build it is inert because the
 * merged manifest has no INTERNET permission, which the OS enforces
 * (check-field-manifest.js). Any other network client fails.
 */
'use strict';

const fs = require('fs');

const RULES = [
  {
    rule: 'DEPS-NO-UNBUNDLED-MLKIT',
    re: /com\.google\.android\.gms:play-services-mlkit-[\w.-]+/,
  },
  {
    rule: 'DEPS-NO-DOC-SCANNER',
    re: /(play-services-mlkit-document-scanner|com\.google\.mlkit:document-scanner)/,
  },
  {
    rule: 'DEPS-NO-NETWORK-CLIENT',
    re: /(com\.squareup\.retrofit2:|com\.android\.volley:|org\.chromium\.net:|com\.google\.firebase:|com\.google\.android\.gms:play-services-ads)/,
  },
];

/**
 * @param {string} text Gradle dependency tree output
 * @returns {{ rule: string, detail: string }[]}
 */
function checkFieldDeps(text) {
  const violations = [];
  const seen = new Set();
  for (const line of text.split(/\r?\n/)) {
    for (const { rule, re } of RULES) {
      const m = line.match(re);
      if (m) {
        const key = `${rule}:${m[0]}`;
        if (!seen.has(key)) {
          seen.add(key);
          violations.push({ rule, detail: m[0] });
        }
      }
    }
  }
  return violations;
}

function main(argv) {
  const file = argv[2];
  const text = fs.readFileSync(file && file !== '-' ? file : 0, 'utf8');
  if (!/fieldRuntimeClasspath/.test(text) && !/--- /.test(text)) {
    console.error(
      'check-field-deps: input does not look like a Gradle dependency tree.',
    );
    return 2;
  }
  const violations = checkFieldDeps(text);
  if (violations.length === 0) {
    console.log('PASS field dependency graph');
    return 0;
  }
  for (const v of violations) {
    console.error(`FAIL [${v.rule}] ${v.detail}`);
  }
  return 1;
}

module.exports = { checkFieldDeps };

if (require.main === module) {
  process.exitCode = main(process.argv);
}
