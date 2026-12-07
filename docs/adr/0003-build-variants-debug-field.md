# ADR-0003: Build variants `debug` and `field`

- Status: Accepted (lead-dev). Security-reviewer to audit the merged field manifest on the first CI build.
- Date: 2026-12-07
- Story: PD-004 (and PD-005 checks)

## Context
The field build must have no `INTERNET` permission, `allowBackup=false` and backup/transfer rules that exclude everything (PLAN §5.B.2). The debug build needs `INTERNET` to load JS from Metro. React Native templates and libraries declare `INTERNET`. The debug build must never replace a field install (PD-004 AC3).

## Decision
- Use **build types, not product flavors**. There is one dimension (distribution safety), so flavors would double the variant matrix (`fieldDebug`, `devRelease`, ...) and create confusing combinations such as a field build that loads JS from Metro.
  - `debug`: `applicationIdSuffix ".debug"`, label "PakDraw DEBUG", Metro over `INTERNET`, cleartext to the dev server. Hosts the bench later (PD-032, in `src/debug`). Never distributed. The RN plugin's `debugOptimized` inherits from `debug`, including the suffix.
  - `field`: `initWith release`, not debuggable, JS bundled with Hermes bytecode, `usesCleartextTraffic=false`, `matchingFallbacks = ['release']` for libraries. Signed only with the owner's field key; never with the debug keystore (see "Signing (PD-008)" below, which supersedes the original "test-signed with the debug keystore" wording). R8 stays off until PD-080 qualifies keep rules.
  - `release`: **disabled** with `androidComponents.beforeVariants`, so nobody ships the template's release build, which has `INTERNET`. It is not deleted, because the RN Gradle plugin calls `getByName("release")`.
- `src/field/AndroidManifest.xml` removes `INTERNET`, the network/wifi state permissions and `SYSTEM_ALERT_WINDOW` with `tools:node="remove"`. This also applies to permissions that libraries contribute to the merged manifest.
- Backups are off in **every** variant (`src/main`): `allowBackup=false`, plus `dataExtractionRules` (API 31+, cloud backup **and** device-to-device transfer) and `fullBackupContent` (API ≤ 30), each excluding every domain. `allowBackup=false` alone does not stop D2D transfer on Android 12+.
- Gradle tasks: `:app:assembleField`. PD-005 AC1 said `assembleFieldRelease`, which only exists with flavors.
- Checks in CI:
  - `scripts/check-field-manifest.js` on the merged field manifest. Rules: `FIELD-NO-INTERNET`, `FIELD-NO-NETWORK-PERM`, `FIELD-NO-BACKUP`, `FIELD-DATA-EXTRACTION` (also parses the referenced XML), `FIELD-NO-CLEARTEXT`, `FIELD-NOT-DEBUGGABLE`.
  - `scripts/check-field-deps.js` on `:app:dependencies --configuration fieldRuntimeClasspath`. Rules: `DEPS-NO-UNBUNDLED-MLKIT`, `DEPS-NO-DOC-SCANNER`, `DEPS-NO-NETWORK-CLIENT`. OkHttp is allowed because `react-android` needs it, and it is inert without `INTERNET`.

## Signing (PD-008, amended 2026-12-07, security review H1, owner decision OQ-20)
- The RN template's `app/debug.keystore` is a public key (password `android`). Anyone could sign an "update" with it that installs over a field build. It is **removed from the repo** (owner decision). Debug builds use each developer's auto-generated `~/.android/debug.keystore`, the AGP default. The field build refuses that key too, because a local debug key is just as unsuitable.
- The owner generates the real field key with `keytool` and keeps it in `<repo>/signing/` with `signing/keystore.properties` (`storeFile`, `storePassword`, `keyAlias`, `keyPassword`). Both are gitignored; only `signing/README.md` (owner instructions) is tracked. Passwords never go in a tracked file, CI or agent output.
- The check is Java code in `mobile/android/buildSrc` (`pk.pakdraw.buildlogic.FieldSigning`), pure JDK, unit-tested with `./gradlew -p buildSrc test`. It runs in the Gradle task `:app:checkFieldSigning`, wired before `preFieldBuild`, so it covers assemble, bundle and install of `field`. Configuration never fails, so debug builds and `:app:dependencies` work without `signing/`. Named rules: `FIELD-SIGN-NO-CONFIG`, `-BAD-CONFIG`, `-DEBUG-PASSWORD` (store or key password `android`), `-DEBUG-ALIAS` (`androiddebugkey`), `-DEBUG-STORE` (path of `~/.android/debug.keystore`), `-DEBUG-CERT` (certificate SHA-256 equals the RN template's `FA:C6:17:45:…:3B:9C` or the cert of any local debug keystore), `-BAD-PIN`, `-PIN-MISMATCH`.
- PD-080 hook: `pakdrawFieldCertSha256` in `mobile/android/gradle.properties`. It is empty for now. Once it is set, any other certificate fails the build. `checkFieldSigning` prints the SHA-256 to pin.
- CI test build: `-PpakdrawCiUnsignedField=true` builds an **unsigned** field APK named `pakdraw-UNSIGNED-TEST-DO-NOT-INSTALL-field-unsigned.apk`, with versionName suffix `-UNSIGNED-TEST-DO-NOT-INSTALL`, and logs that it must not be installed on a field device. We chose unsigned over debug-signed because Android cannot install an unsigned APK at all. CI uploads no artifact and holds no signing secret.
- `scripts/check-no-signing-files.js` fails CI if git tracks any keystore, signing properties file or private key (by name, PEM header or JKS/JCEKS magic). There is no allow-list exception, not even for a debug keystore.
- Why buildSrc rather than inline Groovy: the AC4 self-test (a debug-style keystore refused, a fictitious keystore accepted, both generated by `keytool` in a temp folder) must run in CI without the Android SDK, as `scanner-core` does.

## Consequences
- The field build cannot open sockets, even through RN's `fetch` (OS-enforced). Lint also bans network APIs in our code.
- Debug and field can be installed side by side.
- A future LAN-sync build (OQ-2, PD-077) would be a third build type with its own manifest and its own ADR. It must never be the `field` type.
- Not verified in this repo's first setup (no Android SDK in the scaffolding environment). The first CI run of the `android` job is the acceptance evidence for PD-004 AC1/AC2/AC4. AC5 is [PILOT].
