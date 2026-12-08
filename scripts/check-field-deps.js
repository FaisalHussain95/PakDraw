#!/usr/bin/env node
/**
 * PD-004 AC4 / PD-005 AC2: fail if the field runtime dependency graph pulls
 * an artifact that downloads models or modules through Play Services, or
 * needs network.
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
 *   DEPS-NO-CODE-SCANNER     Google code scanner (play-services-code-scanner)
 *                            and legacy Mobile Vision (play-services-vision*):
 *                            both download their scanner through Play
 *                            Services (ADR-0006). The play-services-vision*
 *                            match is broad on purpose; narrow it only if the
 *                            real field graph shows a needed -common artifact
 *                            (security review L2)
 *   DEPS-NO-NETWORK-CLIENT   retrofit / volley / cronet / firebase / gms ads
 *
 * Bundled ML Kit waiver (ADR-0006 §5, PD-022 AC1/AC2; security review of
 * PakStore, rebuilt from the real graph docs/qa/mlkit-field-deps-graph.txt):
 *   - exact "group:artifact:version" allowlist per pinned bundled root
 *     (BUNDLED_MLKIT). No prefix or group waiver.
 *   - every occurrence of a waived coordinate, "(*)" repeats included, must
 *     have its pinned root among its ancestors; anywhere else it fails.
 *   - its resolved version (after any Gradle "->" conflict arrow) must equal
 *     the pinned one; a bump to another version fails.
 *   - the ancestors between the root and the waived node must belong to the
 *     ML Kit family groups (ML_KIT_PATH_GROUPS), so an unknown library under
 *     the root cannot carry a waived artifact in (L1 probe).
 *   - DEPS-NO-DOC-SCANNER and DEPS-NO-CODE-SCANNER are never waivable.
 * Input without Gradle tree indentation has no ancestry and is always checked
 * strictly.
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
    rule: 'DEPS-NO-CODE-SCANNER',
    re: /com\.google\.android\.gms:(play-services-code-scanner|play-services-vision)[\w.-]*/,
  },
  {
    rule: 'DEPS-NO-NETWORK-CLIENT',
    re: /(com\.squareup\.retrofit2:|com\.android\.volley:|org\.chromium\.net:|com\.google\.firebase:[\w.-]+|com\.google\.android\.datatransport:transport-[\w.-]+|com\.google\.android\.gms:play-services-ads)/,
  },
];

/** Waivable for both roots: ML Kit's registry and usage-reporting (D-41). */
const SHARED_WAIVED = [
  'com.google.firebase:firebase-components:16.1.0',
  'com.google.firebase:firebase-annotations:16.0.0',
  'com.google.firebase:firebase-encoders:16.1.0',
  'com.google.firebase:firebase-encoders-json:17.1.0',
  'com.google.android.datatransport:transport-api:2.2.1',
  'com.google.android.datatransport:transport-runtime:2.2.6',
  'com.google.android.datatransport:transport-backend-cct:2.3.3',
];
/** Pinned bundled root "group:artifact:version" -> exact waivable coordinates. */
const BUNDLED_MLKIT = {
  'com.google.mlkit:text-recognition:16.0.1': new Set([
    'com.google.android.gms:play-services-mlkit-text-recognition:19.0.1',
    'com.google.android.gms:play-services-mlkit-text-recognition-common:19.1.0',
    ...SHARED_WAIVED,
  ]),
  'com.google.mlkit:barcode-scanning:17.3.0': new Set([
    'com.google.android.gms:play-services-mlkit-barcode-scanning:18.3.1',
    ...SHARED_WAIVED,
  ]),
};
/** Groups allowed between a pinned root and a waived node. */
const ML_KIT_PATH_GROUPS = new Set([
  'com.google.mlkit',
  'com.google.android.gms',
  'com.google.firebase',
  'com.google.android.datatransport',
  'com.google.android.odml',
]);
/** Rules the waiver may lift. Never DOC- or CODE-SCANNER. */
const WAIVABLE = new Set(['DEPS-NO-UNBUNDLED-MLKIT', 'DEPS-NO-NETWORK-CLIENT']);

const TREE_LINE = /^([| ]*)[+\\]--- (.*)$/;

/**
 * Resolved "group:artifact:version" of a tree entry, following "->".
 * @param {string} entry e.g. "a:b:1.0 -> 1.2 (*)" or "a:b -> 1.2"
 * @returns {string} "" if the entry is not a module coordinate
 */
function resolvedCoord(entry) {
  const m = entry.match(
    /^([\w.-]+):([\w.-]+)(?::([\w.+-]+))?(?:\s+->\s+([\w.+-]+))?/,
  );
  if (!m) {
    return '';
  }
  const version = m[4] || m[3] || '';
  return `${m[1]}:${m[2]}:${version}`;
}

const groupOf = coord => coord.split(':')[0];

/**
 * True if the node at the top of `stack` is waived: its pinned root is an
 * ancestor, it is in that root's exact list, and every node in between is
 * from an ML Kit family group.
 */
function isWaived(stack, coord) {
  for (let i = stack.length - 2; i >= 0; i -= 1) {
    const anc = stack[i];
    if (BUNDLED_MLKIT[anc]) {
      return BUNDLED_MLKIT[anc].has(coord);
    }
    if (!ML_KIT_PATH_GROUPS.has(groupOf(anc))) {
      return false;
    }
  }
  return false;
}

/**
 * @param {string} text Gradle dependency tree output
 * @returns {{ rule: string, detail: string }[]}
 */
function checkFieldDeps(text) {
  const violations = [];
  const seen = new Set();
  /** @type {string[]} resolved coordinates by depth */
  const stack = [];
  for (const line of text.split(/\r?\n/)) {
    const tree = line.match(TREE_LINE);
    let waived = false;
    if (tree) {
      const depth = Math.floor(tree[1].length / 5);
      stack.length = depth;
      const coord = resolvedCoord(tree[2]);
      stack[depth] = coord;
      waived = isWaived(stack, coord);
    }
    for (const { rule, re } of RULES) {
      const m = line.match(re);
      if (!m || (waived && WAIVABLE.has(rule))) {
        continue;
      }
      const key = `${rule}:${m[0]}`;
      if (!seen.has(key)) {
        seen.add(key);
        violations.push({ rule, detail: m[0] });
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
