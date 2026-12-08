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
 * Bundled ML Kit waiver (ADR-0006 §5, security review H2/L1), PROVISIONAL:
 * the bundled artifacts com.google.mlkit:text-recognition and
 * com.google.mlkit:barcode-scanning declare, in their POMs, the thin
 * play-services-mlkit-* artifact and the firebase-components /
 * firebase-encoders* registry. The waiver covers ONLY -common/API and
 * registry artifacts, never the thin artifacts themselves, and only when:
 *   - the bundled root and the waived artifact match the pinned versions
 *     (resolved version, after any Gradle "->" conflict arrow);
 *   - the line's DIRECT parent is that bundled root or a node already waived
 *     under the same root.
 * The pinned sets come from the published POMs and must be rebuilt from the
 * real `npm run android:field-deps` output (android-native-dev) before ML Kit
 * ships. Input without Gradle tree indentation has no ancestry and is always
 * checked strictly.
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
    re: /(com\.squareup\.retrofit2:|com\.android\.volley:|org\.chromium\.net:|com\.google\.firebase:[\w.-]+|com\.google\.android\.gms:play-services-ads)/,
  },
];

const FIREBASE_REGISTRY = [
  'com.google.firebase:firebase-components:16.1.0',
  'com.google.firebase:firebase-encoders:16.1.0',
  'com.google.firebase:firebase-encoders-json:17.1.0',
];
/** Pinned bundled root "group:artifact:version" → pinned waivable children. */
const BUNDLED_MLKIT = {
  'com.google.mlkit:text-recognition:16.0.1': new Set([
    'com.google.android.gms:play-services-mlkit-text-recognition-common:19.1.0',
    ...FIREBASE_REGISTRY,
  ]),
  'com.google.mlkit:barcode-scanning:17.3.0': new Set([...FIREBASE_REGISTRY]),
};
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

/**
 * @param {string} text Gradle dependency tree output
 * @returns {{ rule: string, detail: string }[]}
 */
function checkFieldDeps(text) {
  const violations = [];
  const seen = new Set();
  /** @type {{ coord: string, root: string|null }[]} nodes by depth */
  const stack = [];
  for (const line of text.split(/\r?\n/)) {
    const tree = line.match(TREE_LINE);
    let waived = false;
    if (tree) {
      const depth = Math.floor(tree[1].length / 5);
      stack.length = depth;
      const coord = resolvedCoord(tree[2]);
      const parent = depth > 0 ? stack[depth - 1] : null;
      // root: the bundled root this node is waived under (or is), else null
      let root = BUNDLED_MLKIT[coord] ? coord : null;
      if (!root && parent) {
        const r = parent.root;
        if (r && BUNDLED_MLKIT[r].has(coord)) {
          root = r;
          waived = true;
        }
      }
      stack[depth] = { coord, root };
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
