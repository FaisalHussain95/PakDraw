# ADR-0002: Monorepo layout and JS toolchain

- Status: Accepted (lead-dev)
- Date: 2026-12-07
- Stories: PD-001, PD-002, PD-005

## Context
Fresh start (D-4). The app is React Native with the New Architecture, in JavaScript/JSX, Android only. Business rules must be testable without a device and shareable with a future admin client (PLAN §1, §8).

## Decision
- **npm workspaces** (no Yarn, no Lerna): `mobile/` (`@pakdraw/mobile`) and `packages/domain/` (`@pakdraw/domain`). Dependencies are hoisted to the root `node_modules`. Gradle paths point there explicitly (`mobile/android/settings.gradle`, `react {}` in `app/build.gradle`), and Metro watches the monorepo root (`mobile/metro.config.js`).
- **React Native 0.88.2**, generated with the official community CLI template (`@react-native-community/cli init`). iOS, TypeScript and the sample screen were removed. Hermes, New Architecture (`newArchEnabled=true`) and edge-to-edge are on.
- **JavaScript only.** The one exception is TurboModule/Fabric codegen specs (`mobile/src/native/Native*.js`), which use **Flow annotations**, because codegen requires typed specs. Babel strips them. No TypeScript.
- **`packages/domain`** is plain CommonJS with no build step and no Babel. Jest runs in the `node` environment. `"sideEffects": false`. ESLint bans React/RN, Node I/O and network modules, storage libraries and network/storage globals (PD-002 AC2). A self-test proves the ban works (`scripts/__tests__/domain-lint-guard.test.js`).
- **One ESLint config at the root** (ESLint 8 + `@react-native/eslint-config`, as shipped by the template). It bans `fetch`, `XMLHttpRequest`, `WebSocket` and `EventSource` (PD-001 AC2) and `console.log`. ESLint parses with minimal Babel syntax plugins (Flow + JSX), because the RN Babel preset's Flow parser crashes `@babel/eslint-parser`. **Prettier 2.8.8** is checked in CI.
- **Kotlin**: the RN app module (`mobile/android/app`) plus a pure JVM included build, `mobile/android/scanner-core` (ADR-0001).
- **Repo tooling** in `scripts/`, tested with `node --test` (no extra dependency).
- **CI**: GitHub Actions (`.github/workflows/ci.yml`). Job `js` runs ESLint, Prettier, Jest for domain and mobile, and the script self-tests. Job `android` runs the `scanner-core` tests, app unit tests, `assembleField`, the manifest check and the dependency check. No secrets.

## Consequences
- `npm ci` at the root installs everything. `npm run ci:js` reproduces the JS job locally, and `npm run ci:android` the Android job (needs JDK 17 + Android SDK).
- Upgrading RN means re-checking the hoisted paths in Gradle and the Metro config.
- The ESLint 8 / eslintrc format follows the RN template. Moving to flat config waits until `@react-native/eslint-config` supports it.
