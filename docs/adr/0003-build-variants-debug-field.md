# ADR-0003: Build variants `debug` and `field`

- Status: Accepted (lead-dev). Security-reviewer to audit the merged field manifest on the first CI build.
- Date: 2026-12-07
- Story: PD-004 (and PD-005 checks)

## Context
The field build must have no `INTERNET` permission, `allowBackup=false` and backup/transfer rules that exclude everything (PLAN §5.B.2). The debug build needs `INTERNET` to load JS from Metro. React Native templates and libraries declare `INTERNET`. The debug build must never replace a field install (PD-004 AC3).

## Decision
- Use **build types, not product flavors**. There is one dimension (distribution safety), so flavors would double the variant matrix (`fieldDebug`, `devRelease`, ...) and create confusing combinations such as a field build that loads JS from Metro.
  - `debug`: `applicationIdSuffix ".debug"`, label "PakDraw DEBUG", Metro over `INTERNET`, cleartext to the dev server. Hosts the bench later (PD-032, in `src/debug`). Never distributed. The RN plugin's `debugOptimized` inherits from `debug`, including the suffix.
  - `field`: `initWith release`, not debuggable, JS bundled with Hermes bytecode, `usesCleartextTraffic=false`, `matchingFallbacks = ['release']` for libraries. Test-signed with the debug keystore so CI needs no secrets. Real signing comes with PD-081. R8 stays off until PD-080 qualifies keep rules.
  - `release`: **disabled** with `androidComponents.beforeVariants`, so nobody ships the template's release build, which has `INTERNET`. It is not deleted, because the RN Gradle plugin calls `getByName("release")`.
- `src/field/AndroidManifest.xml` removes `INTERNET`, the network/wifi state permissions and `SYSTEM_ALERT_WINDOW` with `tools:node="remove"`. This also applies to permissions that libraries contribute to the merged manifest.
- Backups are off in **every** variant (`src/main`): `allowBackup=false`, plus `dataExtractionRules` (API 31+, cloud backup **and** device-to-device transfer) and `fullBackupContent` (API ≤ 30), each excluding every domain. `allowBackup=false` alone does not stop D2D transfer on Android 12+.
- Gradle tasks: `:app:assembleField`. PD-005 AC1 said `assembleFieldRelease`, which only exists with flavors.
- Checks in CI:
  - `scripts/check-field-manifest.js` on the merged field manifest. Rules: `FIELD-NO-INTERNET`, `FIELD-NO-NETWORK-PERM`, `FIELD-NO-BACKUP`, `FIELD-DATA-EXTRACTION` (also parses the referenced XML), `FIELD-NO-CLEARTEXT`, `FIELD-NOT-DEBUGGABLE`.
  - `scripts/check-field-deps.js` on `:app:dependencies --configuration fieldRuntimeClasspath`. Rules: `DEPS-NO-UNBUNDLED-MLKIT`, `DEPS-NO-DOC-SCANNER`, `DEPS-NO-NETWORK-CLIENT`. OkHttp is allowed because `react-android` needs it, and it is inert without `INTERNET`.

## Consequences
- The field build cannot open sockets, even through RN's `fetch` (OS-enforced). Lint also bans network APIs in our code.
- Debug and field can be installed side by side.
- A future LAN-sync build (OQ-2, PD-077) would be a third build type with its own manifest and its own ADR. It must never be the `field` type.
- Not verified in this repo's first setup (no Android SDK in the scaffolding environment). The first CI run of the `android` job is the acceptance evidence for PD-004 AC1/AC2/AC4. AC5 is [PILOT].
