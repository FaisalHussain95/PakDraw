# PakDraw — Product backlog

Owner: product-owner. Source of truth: `docs/PLAN.md` (FR). Invariants: `CLAUDE.md`.
Product rule: **registration speed and on-device security first.** Ordering after Sprint 0 follows PLAN §9.

Conventions
- Status: Draft / Ready / In progress / In QA / Done / Reopened.
- **[PILOT]** marks a criterion that needs a physical Android phone, airplane mode or real-world timings. CI alone cannot mark it met. A story with a [PILOT] criterion can reach "Done (CI)". It reaches "Done" only after a pilot verification record exists in `docs/qa/`.
- All examples are **invented**. Fictitious ID numbers use the prefix `99999-` (D-7). No real names, numbers, dates or card images, ever.
- Targets T-x refer to PLAN §1: T-detect (< 30 ms/frame, 8–10 fps), T-capture (~1 s, ≤ 2 s), T-fields (< 1.5 s mid / < 3 s entry), T-dup (< 200 ms local), T-reg (median ≤ 15 s), T-rate (≥ 180/h), T-fix (< 5 % ID corrections), T-mem (stable over 2 min).

---

## Sprint 1 goal

> **The fictitious OCR text and MRZ of a CNIC or NICOP become a canonical, validated identity proposal and an instant duplicate verdict. All of it is pure, unit-tested code, and nothing leaks to logs.**

**Sprint 1 progress (PO, updated 2026-12-08):** Done: PD-002, PD-006, PD-010, PD-011, PD-013, PD-016 · Done (CI, pilot ACs open): PD-001, PD-004, PD-019 (JS; native HMAC provider is PD-061) · All ACs met, Done on merge: PD-003 (also pending security review), PD-007, PD-012, PD-014, PD-015 (AC6 per D-27) · Remaining: PD-018 (AC3 default → 18, D-29), PD-017 (in review), PD-020 (AC23–26 and SR-H2), PD-026 (AC7), PD-027 (AC10, plus AC8–9 pending merge), PD-008 (AC5, AC9, AC10), PD-005 (one green hosted CI run), PD-021…PD-023, PD-029, PD-030, PD-032.

Why this goal: PLAN §9 steps 1–4 (bench, stream ID search, auto-capture, emulated camera) need a native scanner that does not exist yet in this fresh repo (see D-1). Sprint 1 delivers the parts of the registration path that can be tested without a device and that §9 steps 2 and 5 depend on: ID recognition, MRZ/front parsing, majority, and HMAC duplicate lookup. It also delivers redacted logging, so security is in place from the first line of identity code.

Pulled forward into Now (D-11): the debug-APK bench (PD-003 → PD-030 → PD-032) so the owner can measure the scanner on real cards with **only aggregates leaving the device**, and two scanner-core fixes found by the owner's local test (PD-026, PD-027, D-10). Real cards reach the bench as a video played into the emulator's camera by a host-side virtual webcam (PD-029, D-13, D-19). **This sprint: synthetic benching only** (PD-030/PD-032 on the synthetic corpus, plus PD-029's procedure tested on synthetic video). Real-card bench runs happen **next sprint**, because they need PD-033 and PD-025, which stay in Next (D-23).

---

## Now (Sprint 0 + Sprint 1)

Statuses as of the PO acceptance pass on 2026-12-07 (merged tree 91eebc6), updated 2026-12-08. The status line in each story gives the reason for anything that is not Done.

| ID | Title | Owner | Epic | Status |
|---|---|---|---|---|
| PD-001 | Repo scaffold: RN New Architecture app in `mobile/` | lead-dev | E0 | Done (CI), AC4 [PILOT] open |
| PD-002 | `packages/domain/` pure-JS workspace with Jest | lead-dev | E0 | Done |
| PD-003 | Kotlin scanner native module skeleton (TurboModule) | android-native-dev | E0 | In QA (all ACs met; pending security review + merge) |
| PD-004 | `debug` / `field` build variants with hardened field manifest | lead-dev | E0 | Done (CI), AC5 [PILOT] open |
| PD-005 | CI: lint + Jest + Kotlin unit tests + field build + manifest/dependency checks | lead-dev | E0 | In QA (AC1: one green hosted CI run) |
| PD-006 | Fictitious-data repo guard | qa-engineer | E0 | Done |
| PD-007 | ADR-001: where parsing/HMAC run and the bridge payload contract | lead-dev | E0 | In QA (all ACs met by A2; Done on merge) |
| PD-010 | Synthetic fixture generator (front OCR blocks + TD1 MRZ) | qa-engineer | V0.2 | Done |
| PD-011 | Canonical ID normalization (Kotlin only, D-9) | android-native-dev (vectors: qa-engineer) | V0.2 | Done |
| PD-012 | ID candidate finder in OCR text (ignore ghost number and serial) | android-native-dev | V0.2 | In QA (all ACs met; Done on merge) |
| PD-013 | Card date normalization (`DD.MM.YYYY`, Kotlin only, D-9) | android-native-dev (vectors: qa-engineer) | V0.2 | Done |
| PD-014 | TD1 MRZ structural parse with check digits | android-native-dev | V0.2 | In QA (all ACs met; Done on merge) |
| PD-015 | NICOP MRZ to identity fields (document number ≠ identity number) | android-native-dev | V0.2 | In QA (AC6 met per D-27; Done on merge) |
| PD-016 | Bilingual front parser: label-anchored fields | android-native-dev | V0.2 | Done |
| PD-017 | Front parser: Father vs Husband relation | android-native-dev | V0.2 | In QA (review fixes QA-PD017-1..4, 2 security lows; OQ-28/29) |
| PD-018 | Exact age-of-majority check | rn-dev | V0.3 | Reopened (AC3 default 16 → 18, D-29) |
| PD-019 | Duplicate lookup by per-event HMAC reference | rn-dev (lookup) / android-native-dev (Keystore HMAC provider, PD-061) | V0.3 | Done (CI), AC5 [PILOT] open, native provider is PD-061 |
| PD-020 | Redacted logger and PII pattern scanner (review blockers + fatal-error reset D-15) | rn-dev (logger, error handler) / qa-engineer (scanner) | V0.3 | In progress (AC5 pilot, AC23–26) |
| PD-008 | Field build refuses the public debug signing key (H1) + owner-held field key (D-12) | lead-dev | E0 | In progress (AC5, AC9, AC10) |
| PD-021 | Field manifest check becomes an allowlist (M1) | lead-dev | E0 | Ready |
| PD-022 | Field dependency check: exact-coordinate allowlist, no telemetry (M2) | lead-dev | E0 | Ready |
| PD-023 | No console / `android.util.Log` / external URLs in app code (M4, L2) | lead-dev | E0 | Ready (AC1 already met via PD-020) |
| PD-026 | ID consensus: never propose an ID from a single read (finding 1) | android-native-dev (regression: qa-engineer) | V0.2 | In progress (AC7 waits on PD-034/PD-037) |
| PD-027 | TD1 MRZ locator tolerates 28–32 chars/line, check-digit-gated repair (finding 2) | android-native-dev | V0.2 | In progress (AC10 open; AC8–9 met, pending merge) |
| PD-030 | Bench metrics schema and aggregator (aggregates only) | rn-dev (aggregator) / qa-engineer (metric definitions, tests) | V0.2 (pulled forward) | Ready |
| PD-032 | Debug-APK bench replaying the corpus on device, exporting PD-030 aggregates only | android-native-dev (runner) / rn-dev (screen, export) | V0.2 (pulled forward) | Ready |
| PD-029 | Host-side virtual-webcam replay for real-card bench on the emulator (D-13, D-19) | android-native-dev (QA: synthetic run, no residue) | V0.2 (pulled forward) | Ready |

Security review Sprint 0 (`docs/security/review-sprint0.md`) added PD-008 and PD-021…PD-023 to Now. They are small, CI-testable, and protect what Sprint 1 builds. **PD-008 goes first**: no build may reach a device that scans real cards until it is Done.

Bench order: PD-003 (already in Now) is the prerequisite of PD-032 and is now prioritized right after PD-008. PD-032 may run on the synthetic corpus as soon as it is Done. Real-card runs (D-13, D-19): on the **emulator only**, fed by the PD-029 host-side virtual webcam through the app's CameraX path, so they wait for PD-033 and PD-025, which stay in Next: real-card runs are next sprint (D-23). Ground truth per D-14 and D-22. The single exception is a manual run on the owner's own phone with the owner's own card (D-13).

Owners of PD-011…PD-019 set by ADR-0001 (`docs/adr/0001-parsing-hmac-location-and-bridge-contract.md`) and D-9: parsers that read raw OCR/MRZ (PD-012, PD-014…PD-017) run in Kotlin `mobile/android/scanner-core` (android-native-dev), because raw OCR text never crosses the bridge. PD-011/PD-013 (ID and card-date normalization) are **Kotlin only**; there is no JS implementation. The shared golden vectors in `packages/domain/test-vectors/` are the executable spec that the Kotlin tests run. PD-018/PD-019 stay in JS; PD-019 passes the raw input to the injected native HMAC provider, which normalizes then computes the reference. The criteria are platform-neutral. Wording that named Node for Kotlin stories now reads "on the JVM" (PD-016 AC5 corrected by the PO, 2026-12-07).

## Next (Draft; PLAN §9 steps 1–5)

| ID | Title | Epic |
|---|---|---|
| PD-031 | Corpus matrix and synthetic scene set with annotated corners | V0.2 |
| PD-028 | Full-resolution public NADRA specimens for the bench corpus | V0.2 |
| PD-033 | CameraX analysis stream + full-res capture, strict back-pressure | V0.2 |
| PD-034 | ID number search in the analysis stream + stability gives auto-capture | V0.2 |
| PD-035 | ID-1 quadrilateral detection + overlay events | V0.2 |
| PD-036 | Duplicate alert shown before the form | V0.3 |
| PD-037 | Keyboard-free confirmation screen | V0.3 |
| PD-038 | Manual entry fallback with `#####-#######-#` mask | V0.3 |
| PD-039 | i18n EN/UR foundation, RTL with LTR numbers | V0.3 |
| PD-025 | App-wide `FLAG_SECURE` + no recents screenshot (M3), before PD-033 — In progress on `feat/PD-070-pakauth` | V0.3 (pulled forward) |
| PD-024 | ADR-0001 §6 amendment: native, SAS-confirmed QR pairing (H3) — folds into PD-078 once ADR-0004 is accepted (D-16) | V0.4 |
| PD-074 | Exchange batch format + import validator (pure, pseudonymized only) | V0.4 (pulled forward, D-5) |
| PD-078 | Event keys, admin/agent modes and device pairing (owner design D-16, ADR-0004) | V0.4 (pulled forward, gates PD-071/PD-074/PD-075) |

## Later (Draft, one-liners)

V0.2: PD-050, PD-051, PD-052, PD-053 · V0.3: PD-060…PD-063 · V0.4: PD-075, PD-076, then PD-077 (LAN, blocked) · V0.4-A Admin mode (D-31, order in "Admin V1 slice"): PD-082, PD-083 (Ready), PD-070 (In progress, `feat/PD-070-pakauth`), PD-091, PD-084, PD-085, PD-071, PD-086, PD-072, PD-073, PD-088, PD-089, PD-093, PD-092, PD-094 (before new native deps), then PD-090, then PD-087 after PD-077 (D-34) · V1: PD-080, PD-081 (see epics).

---

## Epic E0 — Sprint 0 / Foundation

### PD-001 — Repo scaffold: RN New Architecture app in `mobile/`
- As an **agent**, I want a field app shell that installs and starts on Android, so that every later feature has a home.
- Ref: PLAN §1 (Application terrain), CLAUDE.md Conventions. Status: **Done (CI)** (PO, 2026-12-07): AC1 (field variant builds locally with New Architecture), AC2 (network-API lint rule), AC3 (`mobile/` imports `@pakdraw/domain` through the workspace) met. AC4 [PILOT] open. Owner: lead-dev. Deps: none.
- AC
  1. Given a clean checkout, when `mobile/` is built for Android with New Architecture enabled, then the build succeeds and the app is JS/JSX (no TypeScript requirement).
  2. Given the app starts, when the root screen renders, then it shows a placeholder "Event" screen and makes no network call (no fetch/XHR/WebSocket in the bundle's own code; checked by a lint rule).
  3. Given the workspace config, when `packages/domain` is imported from `mobile/`, then it resolves through the workspace without copying files.
  4. [PILOT] Given a physical phone in airplane mode, when the field APK is installed and opened for the first time, then it reaches the placeholder screen.

### PD-002 — `packages/domain/` pure-JS workspace with Jest
- As an **admin**, I want business rules in a platform-free package, so that they are testable in CI and shareable with a future admin client.
- Ref: PLAN §1 (Administration), CLAUDE.md Conventions. Status: **Done** (PO, 2026-12-07: domain Jest 202 green, domain lint guard self-test, entry point only re-exports). Owner: lead-dev. Deps: none.
- AC
  1. Given `packages/domain`, when `npm test` (or the workspace equivalent) runs, then Jest executes and reports coverage.
  2. Given any file in `packages/domain/src`, when lint runs, then imports of `react-native`, `react`, Node `fs`/`net`/`http` or any network/storage API fail the lint.
  3. Given the package, when it is consumed by `mobile/`, then the entry point exports nothing that has side effects at import time.

### PD-003 — Kotlin scanner native module skeleton (TurboModule)
- As an **agent**, I want the native scanner module wired to RN, so that camera/OCR work can land in Kotlin without bridge rework.
- Ref: PLAN §3, §4.B.1. Status: **In QA**, all ACs met, pending security review and merge (PO, 2026-12-08). AC4 is met: the `ScannerStorage` gateway refuses all file I/O with `E_INTERNAL` (`ScannerStorageTest`, 4 tests), and a new CI guard `check-scanner-file-io` (rules `SCAN-IO-*`) runs in `ci:js`. Note for the future OCR story (Tesseract `urd`, PD-050): the guard forbids file paths in the scanner package, so the `urd` traineddata must load from assets, or the exception must be decided in an ADR before that story is Ready. Owner: android-native-dev. Deps: PD-001, PD-007.
- AC
  1. Given the app, when JS calls `PakScanner.getInfo()`, then it receives `{ moduleVersion, newArch: true }` and nothing else.
  2. Given the module spec, when reviewed, then no method returns or accepts image bytes, base64, file paths to images or frames (bridge contract from ADR-001).
  3. Given CI, when Kotlin JVM unit tests run, then at least one test for the module passes.
  4. Given the module, when built, then it creates no file in cache/files dirs (checked by a unit test on the module's I/O wrapper).

### PD-004 — `debug` / `field` build variants with hardened field manifest
- As a **supervisor**, I want a field build that cannot reach the Internet or leak through backups, so that identity data stays on the device.
- Ref: PLAN §5.B.2, §3 (no downloadable Play Services). Status: **Done (CI)** (PO, 2026-12-07): AC1–2 met (`check-field-manifest` passes on the real merged field manifests), AC3 met (ADR-0003, `pk.pakdraw.app.debug`), AC4 met (`npm run android:field-deps` on 91eebc6: "PASS field dependency graph", exit 0). AC5 [PILOT] open. Owner: lead-dev. Deps: PD-001.
- AC
  1. Given the merged manifest of the `field` variant, when inspected, then there is no `android.permission.INTERNET` (direct or from a library).
  2. Given the merged `field` manifest, then `android:allowBackup="false"` and `dataExtractionRules`/`fullBackupContent` point to rules that exclude everything.
  3. Given the `debug` variant, then it may hold extra tooling (bench, PD-032) but uses a distinct application ID so it never replaces a field install.
  4. Given the dependency graph of `field`, then it contains no ML Kit unbundled (`play-services-mlkit-*`) artifact and no ML Kit Document Scanner.
  5. [PILOT] Given a phone, when the field APK is installed, then Settings > App > Permissions shows no network permission and `adb backup`/`bmgr` produces no app data.

### PD-005 — CI pipeline
- As a **supervisor**, I want every change checked automatically, so that invariants cannot regress silently.
- Ref: CLAUDE.md Invariants. Status: **In QA** (PO, 2026-12-07): `.github/workflows/ci.yml` defines every step, uses no secrets and uploads no artifact (AC4). `ci:js`, the field build, the manifest check and the field dependency check (`npm run android:field-deps`: "PASS field dependency graph", exit 0) pass locally on 91eebc6, so AC2 and AC3 are met. To close: one green hosted CI run on push/PR (AC1). This story is about the hosted pipeline itself, so a local run does not close AC1. Owner: lead-dev. Deps: PD-001…PD-004.
- AC
  1. Given a push/PR, when CI runs, then it executes ESLint, Jest (domain + mobile), Kotlin unit tests and `assembleField` (test-signed; ADR-0003 uses build types, so the task is not `assembleFieldRelease`).
  2. Given the field build, when CI runs the manifest check (PD-004 AC1–2) and the dependency check (PD-004 AC4), then a violation fails the pipeline with a named rule.
  3. Given the PII scanner from PD-020 exists, then CI runs it on test logs and exports and fails on a hit.
  4. CI needs no secrets and no network access beyond dependency download at build time.

### PD-006 — Fictitious-data repo guard
- As a **participant**, I want my real card never to end up in the code repo, so that my identity is not exposed.
- Ref: CLAUDE.md Invariants (fictitious data), `docs/card-layouts.md`. Status: **Done** (PO, 2026-12-07: `check-fictitious-data` self-tests cover AC1–4 and the guard runs in `ci:js` and in `ci.yml`). Owner: qa-engineer. Deps: PD-005.
- AC
  1. Given `.gitignore`, then `specimens-private/` is ignored.
  2. Given a commit that adds an image (`jpg/jpeg/png/webp/heic/pdf`) outside an allow-listed `fixtures/synthetic/` path, when CI runs, then it fails.
  3. Given any fixture with a 13-digit ID, when CI scans fixtures, then every ID uses the fictitious prefix `99999-` (D-7), else the build fails.
  4. Given the guard, when a seeded violating file is tested, then the guard reports it (the guard's own test).

### PD-007 — ADR-001: parsing/HMAC location and bridge payload contract
- As an **agent**, I want a clear split between native and JS, so that speed targets and the no-image/no-PII-at-rest invariants are both met.
- Ref: PLAN §3, CLAUDE.md "No images over the JS bridge". Status: **In QA**, all ACs met, pending merge (PO, 2026-12-08); it becomes Done on merge. AC1–3 are met by ADR-0001 and A1 (security sign-off on §8.3/§8.4). AC4–5 are met by amendment A2 (2026-12-08); its security review passed and all follow-ups were applied. Check at merge: §4.2 must state that a `proposed` field needs agent confirmation (PD-037) before any public use (PD-017 security review). Later note for lead-dev (agent-UI security review, 2026-12-08; does not block PD-007): ADR-0001 §4.5 should state that JS strings cannot be zeroed. Identity values in JS can only be dropped and left to Hermes garbage collection, so "overwritten in memory" applies to native buffers only. Owner: lead-dev (review: security-reviewer). Deps: none.
- AC
  1. Given `docs/adr/0001-*.md` (ADR naming `NNNN-title.md`), then it decides where these run: ID normalization, ID candidate search, MRZ parse, front parse, majority, HMAC computation (Keystore key) and duplicate lookup. It gives reasons in terms of T-dup, T-fields and testability in CI.
  2. It defines the native-to-JS payload schema (corners, state, quality, fields + confidences) and states whether raw OCR text or MRZ lines may cross the bridge. If they may, it says how they are kept memory-only and cleared.
  3. It states that V0.4 multi-device exchange is by encrypted file via the Android share sheet and file picker (D-5), which needs no `INTERNET` permission. LAN sync and LAN-served Live stay out of scope until OQ-2 is decided.
  4. (Security review H3) §6 pairing is superseded by PD-024. §4 must not imply that any key material or pairing step crosses the JS bridge.
  5. (Pre-merge review lows, D-26) Native code never passes a `Throwable` to `promise.reject` (code only). The ADR notes that `hmacReference` is a membership oracle, limited by the PD-038 manual-lookup rate limit. §2 line 28 "key never leaves the Keystore" is reworded to match D-20.

### PD-008 — Field build refuses the public debug signing key (H1)
- As a **supervisor**, I want the field APK to be impossible to sign with a publicly known key, so that nobody can push a malicious "update" that reads the event DB, uses its Keystore keys or re-adds `INTERNET`.
- Ref: PLAN §5.B.2, §7; `docs/security/review-sprint0.md` H1 (`mobile/android/app/build.gradle:42-48,73`, `app/debug.keystore`). Status: **In progress** (PO, 2026-12-07). Met: AC1, AC2, AC6, AC8 (verified locally on 91eebc6), AC3 (`ci.yml` has no secret and no upload step), AC4 (buildSrc tests), AC7 (`check-no-signing-files` in `ci:js`). Open: AC5 (owner generates the real key, and real-card use also needs PD-020 AC23–24/SR-H2), AC9 (SR-M1), AC10 (SR-M2), and the certificate pin in PD-080. Owner: lead-dev (review: security-reviewer). Deps: PD-004, PD-005. **Blocks any use with real cards** (exceptions: D-13).
- Key custody (D-12, closes OQ-20): the owner generates the real field signing key **once, on their own machine, with `keytool`**, and types the passwords themselves; passwords never pass through an agent. The keystore lives in `signing/` (gitignored) next to a gitignored `signing/keystore.properties`. The owner keeps an offline backup copy. The key is never in the repo or CI.
- Evidence note (lead-dev, 2026-12-07): the Android build wiring in `mobile/android/app/build.gradle` (AC1, AC2, AC6, AC8) is **unverified locally** because there is no Android SDK on the dev machine. The first CI android job run is the evidence; QA does not mark those ACs met before that run is green.
- PO decision (2026-12-07, supersedes the note above for these ACs): a local field build of the merged tree is accepted as evidence for AC1, AC2, AC6 and AC8. Those ACs test Gradle signing logic that behaves the same on any runner. The local runs were: without `signing/`, the build fails with `FIELD-SIGN-NO-CONFIG`; the CI-test build produces `pakdraw-UNSIGNED-TEST-DO-NOT-INSTALL-field-unsigned.apk`; no password appears in the output. A green hosted run is still needed for PD-005, whose subject is the hosted pipeline. If that run contradicts this local evidence, these ACs are reopened.
- AC
  1. Given `assembleField` runs with a signing config whose certificate is the RN template debug certificate (or any keystore with password `android`), when no explicit CI-test flag is set, then the build fails with a named rule.
  2. Given the CI-test flag is set, then the build succeeds but the APK file name and version name carry the non-distributable marker `UNSIGNED-TEST-DO-NOT-INSTALL` (APK `pakdraw-UNSIGNED-TEST-DO-NOT-INSTALL-field-unsigned.apk`), and the build log says the APK must not be installed on a field device.
  3. Given CI, then it publishes no APK or AAB artifact (stays artifact-free) and holds no signing secret.
  4. Given the check, then a seeded test with the debug certificate fails and one with a fictitious non-debug test keystore passes (the check's own test).
  5. Given any device that will scan a real card (pilot included), then its APK is signed with the real field signing key (D-12), and PD-080 pins that certificate's SHA-256. Until then, only fictitious cards are scanned. **Owner exceptions (D-13):** (a) real-card bench runs on the emulator, fed by the PD-029 host-side virtual webcam (D-19); (b) a manual test of the debug build on the owner's own phone, with only the owner's own card. The exception covers that one device and that one card, nothing else.
  6. (D-12) Given `signing/keystore.properties` and the keystore in `signing/`, when `assembleField` runs without the CI-test flag, then the build signs with that key. Given either file is absent, then the build fails with a named rule (it never falls back to another key).
  7. (D-12) Given `.gitignore`, then `signing/` and `keystore.properties` are ignored. Given a commit that tracks any keystore or signing file (`*.jks`, `*.keystore`, `*.p12`, `*.pfx`, `keystore.properties`, anything under `signing/`), when CI runs, then it fails with a named rule. The check's own test seeds one violation per pattern. **No exception** (D-21): the RN template `mobile/android/app/debug.keystore` is removed from the repo (lead-dev, in progress) along with its `!` line in `.gitignore`; debug builds use each developer's local debug key.
  8. (D-12) Given the build log, Gradle properties output or any CI output, then no keystore password or key password is printed.
  9. (SR-M1, D-26) Given any `-Pandroid.injected.signing.*` property (Android Studio injected signing), when `assembleField` runs, then the build fails with a named rule. Given the packaged field APK, then its signer certificate SHA-256 is checked against the pinned field certificate (apksigner), not only the Gradle signing config.
  10. (SR-M2) Given the field signing build, then signing passwords are kept out of Gradle's configuration cache and task inputs (or the configuration cache is disabled for that task), and `--scan` is never used (documented and refused in CI). The signing-files check also fails on tracked `storePassword=` / `keyPassword=` lines, `*_STORE_PASSWORD`-style variables, and PKCS12/JKS files under any name (detected by content magic, not extension). Seeded test per case.
- Precondition for any real-card use (SR-H2, D-26): PD-020 AC23–AC24 Done, in addition to AC5 and D-13.
- Field distribution precondition (agent-UI security review, 2026-12-08): no field APK that contains the PD-037 screens may be distributed or used at an event until all of the following are Done:
  - **PD-063** agent PIN check. Today any 4–6 digits unlock.
  - **PD-070** supervisor PIN.
  - **PD-019** persisted registry and duplicate lookup. Today tickets restart at 1 on each launch, and manual lookups always answer "new".
  - **PD-038** persisted manual-lookup rate limit. Today it is in memory only.
  - **PD-025** `FLAG_SECURE` plus no recents screenshot (AC5: admin screens too).
  - **Admin lock** (admin-shell security review H1, 2026-12-08): PD-086 AC5b / PD-070 AC7. Any APK that contains the admin shell needs it Done before field use.
  - PakStore merge gate (D-43): real PakAuth with `pins_pending` enforced (PD-070 AC9), one process-wide store repository (admin-mode step 5), field APK ABIs limited to arm (PD-021 AC7).
  - Admin-mode dependencies (D-31): PD-070 needs PD-082/PD-083 (supervisor PIN set at creation); the PD-038 lock needs PD-091 to reset; a persisted registry (PD-019) needs a real event `K_ref` from PD-083 + PD-061 (admin) or PD-085 (agent). Any APK with pairing also needs ADR-0004 Accepted (SR-H1). See "Admin V1 slice".

### PD-021 — Field manifest check becomes an allowlist (M1)
- As a **supervisor**, I want the field manifest checked against what is allowed rather than against a list of known bad entries, so that a new library cannot add a permission or an exported component unnoticed.
- Ref: PLAN §5.B.2; review M1 (`scripts/check-field-manifest.js`). Status: **Ready**. Owner: lead-dev. Deps: PD-004, PD-005.
- AC
  1. Given the merged field manifest, then every `uses-permission` is in an explicit allowlist (initially CAMERA, VIBRATE, USE_BIOMETRIC; any addition needs a backlog story), and any other permission fails with a named rule.
  2. Given the data-extraction rules, then cloud-backup and device-transfer sections exclude every `device_*` domain as well as the default domains.
  3. Given exported components, then only `MainActivity` (launcher) is exported. Every provider has `exported=false`. Anything else fails.
  4. Given the manifest, then `android:testOnly` and `android:hasFragileUserData="true"` are absent, and `debuggable` is false.
  5. Given the built field APK (not only the merged manifest), then the same checks run on its manifest (e.g. via `aapt2 dump`).
  6. The script's `node --test` self-tests include one seeded violation per rule.
  7. (Release item, PakStore review, D-43) Given the built field APK, then `lib/` holds only `armeabi-v7a` and `arm64-v8a`. Any `lib/x86*` entry fails the CI check with a named rule. Self-test: a seeded `lib/x86_64/` entry fails.
  8. (D-44) Given the merged field manifest and the built field APK, then `minSdkVersion` is 30 (Android 11). A lower value fails the CI check with a named rule. Self-test: a seeded `minSdkVersion 24` fails.

### PD-022 — Field dependency check: exact-coordinate allowlist, no telemetry (M2)
- As a **participant**, I want the field app to contain no component that can phone home or download code, so that my data cannot leave the phone through a library.
- Ref: PLAN §3 (ML Kit bundled, no downloadable modules); review M2 (`scripts/check-field-deps.js`). Status: **Ready**. Owner: lead-dev (review: security-reviewer). Deps: PD-004, PD-005.
- AC
  1. Given the resolved field runtime classpath, then every artifact matches an exact `group:name:version` allowlist. Unknown artifacts fail with a named rule. The bundled ML Kit transitive set (e.g. `play-services-mlkit-text-recognition-common`, `firebase-components`) is listed explicitly instead of being caught by a prefix rule. **(D-42 waiver)** The "thin" `play-services-mlkit-*` artifacts, the `firebase-*` artifacts and the datatransport `transport-*` artifacts that bundled ML Kit requires are allowed by exact coordinate and pinned version, and only while the roots are exactly `com.google.mlkit:text-recognition:16.0.1` and `com.google.mlkit:barcode-scanning:17.3.0`. Given any other root version, or a waived artifact at another version, then the check fails with a named rule. Self-test: a bumped root and a bumped waived artifact each fail.
  2. Given the graph or the merged manifest, then any `com.google.android.datatransport` artifact, service or receiver fails the check, or is removed in the field manifest (`tools:node="remove"`) and the check verifies the removal. **Amended by D-41:** ML Kit's usage-reporting component is kept and allow-listed by exact coordinate and component name (it stores local usage counts only, never identity data). **(D-42)** The waived `transport-*` artifacts and their components are allowed only under AC1's pinned roots. Any other datatransport artifact or component still fails. Stripping telemetry is not reopened (D-41).
  6. (D-41, D-42) android-native-dev produced the real resolved ML Kit graph; security-reviewer accepted the D-42 waiver. ML Kit text recognition and barcode scanning still do not ship in a field build until this runtime evidence is recorded in `docs/qa/` on the field build (or a debuggable twin with identical dependencies):
     a. The merged manifest holds no `com.google.mlkit.vision.DEPENDENCIES` meta-data.
     b. No code path uses `ModuleInstall`, `OptionalModuleApi` or the model downloader (static check on the field classpath, with a seeded self-test).
     c. Bundled-path proof on **two** devices with Play Services and network access, one with the GMS OCR module installed and one without: text recognition and barcode scanning run, and no module or model download happens (no download request, no new module or model file).
     d. The field build opens no socket during a full scan-and-register session (e.g. no entry in `/proc/net` for the app UID, or a traffic capture on the test network).
     e. After the scans in (c), the datatransport events DB holds no image and no text content (counts and event codes only).
     The waiver lapses if any of (a)–(e) fails or a pinned version changes; it is then re-reviewed by security-reviewer.
  7. (D-42, optional, lead-dev) Evaluate ZXing-core for pairing QR decoding instead of ML Kit barcode-scanning, which would drop one waived subtree. Decision recorded in an ADR or in the ADR-0004 pairing section.
  3. Given the allowlist, then it is built from the actual resolved graph (not from memory) and reviewed by security-reviewer.
  4. Self-tests: one seeded unknown artifact and one datatransport component are reported.
  5. [PILOT] After 50 fictitious scans on a field build, the app data dir (`run-as` is unavailable on field; use a debuggable twin with the same deps, or a rooted test phone) holds no ML Kit/Firebase telemetry queue, no image and no OCR text.

### PD-023 — No console, `android.util.Log` or external URLs in app code (M4, L2)
- As a **participant**, I want no code path able to print my data to the system log or open a web link, so that logcat and browsers never see it.
- Ref: PLAN §5.B.4; review M4 (`.eslintrc.js:47`), L2. Status: **Ready** (not started as its own story). AC1 is already met: the root-config `console.*` ban landed with PD-020 AC13, along with the literal-`Error` rule from PD-020 AC9. AC2–5 are open: field-bundle grep, `android.util.Log`/`println`/`printStackTrace` ban, `Linking.openURL` rule, logcat inputs. Owner: lead-dev (lint), rn-dev, android-native-dev. Deps: PD-020.
- AC
  1. Given app and domain code, when lint runs, then every `console.*` call (including `warn`/`error`) fails. Logging goes through the PD-020 logger only.
  2. Given the field JS bundle, then it contains no `console.*` call from app code (stripped at build; a CI grep on the bundle checks it).
  3. Given Kotlin code in `pk.pakdraw.*`, then any use of `android.util.Log` (or `println`/`printStackTrace`) fails lint/CI.
  4. Given app code, then `Linking.openURL` with an `http:`/`https:` literal or a non-literal argument fails lint.
  5. The PD-020 scan includes logcat captured during instrumented tests and the PD-020 AC5 pilot run (no change to PD-020's scope, only its inputs).

---

## Epic V0.2 — Fast, reliable offline scanner

### PD-010 — Synthetic fixture generator
- As a **QA engineer** acting for the agent, I want deterministic fictitious CNIC/NICOP fixtures, so that parsers are tested without real cards.
- Ref: PLAN §4.A.2, `docs/card-layouts.md`. Status: **Done** (PO, 2026-12-07: `synthetic-fixtures` self-tests cover AC1–5, including the independent ICAO oracle and the committed files matching the seed). Owner: qa-engineer. Deps: PD-002, PD-006.
- AC
  1. Given a seed, when the generator runs, then it outputs the same set every time: front OCR blocks (text + bounding boxes, values below labels, per card-layouts) for Smart CNIC and Smart NICOP, and TD1 MRZ triplets (3 × 30) for Smart NICOP backs.
  2. Generated fronts include variants: `Father Name` and `Husband Name`; ID with dashes, without dashes, with Urdu digits; the 5-digit ghost number; the Urdu name block below the Latin name. Backs include the 12-digit serial text.
  3. MRZ fixtures have valid ICAO 9303 check digits (weights 7-3-1). A second set has exactly one corrupted check digit per field (doc number, DOB, expiry, composite).
  4. Every value is invented: IDs use the fictitious prefix and names come from an in-repo invented list. Each fixture carries `"fictitious": true`.
  5. No image files are produced.

### PD-011 — Canonical ID normalization
- As an **agent**, I want an ID typed or read in any digit script or dash style to become one canonical form, so that the same person always maps to the same reference.
- Ref: PLAN §4.C.1, §5.C, CLAUDE.md "Canonical ID". Target: enables T-dup and T-fix. Status: **Ready**. Owner: android-native-dev, Kotlin only in `mobile/android/scanner-core` (ADR-0001, D-9); golden vectors reviewed by qa-engineer. Deps: PD-002, PD-007. Status update: **Done** (PO, 2026-12-07). `NormalizationVectorsTest` runs every shared `canonical-id.json` vector, including reason codes, with no local copies (M6), and checks that the reason does not echo the input. `packages/domain` exports only a display mask (`maskIdInput`), not a normalizer.
- AC
  1. Given input `99999-1234567-1`, `9999912345671`, `٩٩٩٩٩-١٢٣٤٥٦٧-١` (Arabic-Indic) or `۹۹۹۹۹–۱۲۳۴۵۶۷–۱` (Urdu digits, en dash), when normalized by the Kotlin normalizer, then the output is `99999-1234567-1` for all of them.
  2. Given dash variants U+2010–U+2015, U+2212, U+FE63, U+FF0D, or spaces in place of dashes, then they are accepted at the 5/7/1 boundaries only.
  3. Given 12 or 14 digits, a misplaced separator (e.g. `9999-91234567-1`) or any letter, then the result is `{ ok: false, reason }` with a reason code, and the input is not echoed in the reason.
  4. No letter-to-digit substitution (O→0, l→1) is done here. That belongs to fusion (PD-051).
  5. No check-digit or semantic validation of the 13 digits (see OQ-9).
  6. (D-9) Given the golden vectors in `packages/domain/test-vectors/` (the executable spec), when `./gradlew -p scanner-core test` runs, then every vector passes. `packages/domain` contains and exports no ID normalization function.

### PD-012 — ID candidate finder in OCR text
- As an **agent**, I want the app to pick the real identity number from all the numbers on the card, so that the scan does not lock on the wrong one.
- Ref: PLAN §3 (ID as anchor), §4.C.1, `docs/card-layouts.md`. Target: T-fix. Status: **In QA**, all ACs met, pending merge (PO, 2026-12-08). It becomes Done on merge. AC1–4 are covered by `IdCandidateFinderTest`. AC5 is met on the PD-010 files: 216/216 clean front reads and 156/156 back reads, with the serial and ghost number never returned. Owner: android-native-dev (ADR-0001). Deps: PD-010, PD-011.
- AC
  1. Given front OCR text that contains the ID under `Identity Number` and a 5-digit ghost number, when candidates are searched, then exactly one candidate is returned: the canonical ID.
  2. Given back OCR text with the ID top right and a 12-digit serial under the QR, then only the 13-digit ID is returned. The serial is never returned, nor is it merged with neighbouring digits into 13.
  3. Given text with two different valid 13-digit candidates, then the result is `ambiguous` with both candidates and no automatic choice.
  4. Given no candidate, then the result is `none`.
  5. CI: runs over the full PD-010 fixture set with 100 % correct selection on clean fixtures.

### PD-013 — Card date normalization
- As an **agent**, I want card dates read reliably, so that majority and expiry are computed right.
- Ref: PLAN §4.C.1, `docs/card-layouts.md` (`DD.MM.YYYY`). Status: **Ready**. Owner: android-native-dev, Kotlin only in `mobile/android/scanner-core` (ADR-0001, D-9); golden vectors reviewed by qa-engineer. Deps: PD-011 (shared Kotlin digit mapper). Status update: **Done** (PO, 2026-12-07). Every shared `card-date.json` vector passes on the JVM, including separators, digit scripts, impossible dates and 29.02.2000. `CardDate.toString()` is redacted, and `packages/domain/src/dates.js` holds only ISO helpers, no card-date parser.
- AC
  1. Given `03.07.1990`, `03-07-1990`, `03/07/1990` or the same in Urdu/Arabic digits, then the Kotlin normalizer returns the date `{y:1990,m:7,d:3}` held in memory.
  2. Given an impossible date (`31.02.1990`, `29.02.2001`, month 13), then the result is `invalid`.
  3. Given `29.02.2000`, then it is valid (leap year).
  4. The function never logs or persists the date. Only the caller decides what to keep (birth year, per PD-018).
  5. (D-9) Given the date golden vectors in `packages/domain/test-vectors/`, when `./gradlew -p scanner-core test` runs, then every vector passes. `packages/domain` contains and exports no card-date normalization function.

### PD-014 — TD1 MRZ structural parse with check digits
- As an **agent**, I want the NICOP back MRZ validated, so that it can confirm the front reading.
- Ref: PLAN §4.C.2, `docs/card-layouts.md` (TD1 3 × 30). Status: **In QA** (PO, 2026-12-07). AC3–5 are met (`Td1MrzParserTest`: structure errors never throw, `long_document_number` gives `unsupported_variant`, `toString` is redacted). AC1–2 are now met on the PD-010 `mrz.json` files: 18/18 valid and 32/32 corrupted, after generator v2 fixed the `ocr-O-in-dob` expectation. Status: **In QA**, all ACs met, pending merge (PO, 2026-12-08); it becomes Done on merge. Note D-27: check digits passing does not make the fields `confirmed` (see PD-015 AC6). In `fixtures/synthetic/mrz.json`, the `confirmable` key means "valid MRZ, may contribute to confirmation" together with a second agreeing source. It never means "confirms alone". Owner: android-native-dev (ADR-0001). Deps: PD-010.
- AC
  1. Given three 30-character lines from PD-010 valid fixtures, when parsed, then the result has document code, issuing state, document number, optional fields, DOB, sex, expiry, nationality and name parts. Every check digit (doc number, DOB, expiry, composite) is reported `valid`.
  2. Given the corrupted fixtures, then each one reports exactly the failing check and the overall `valid: false`.
  3. Given lines of the wrong length, a wrong line count or characters outside `[A-Z0-9<]`, then the result is `invalid_structure` (not an exception).
  4. Given a doc-number check position holding `<` (long document number overflow, ICAO 9303), then the result is `unsupported_variant` and goes to review rather than a wrong parse.
  5. MRZ lines are not stored, logged or returned beyond the parse result object (PD-020 scanner covers this).

### PD-015 — NICOP MRZ to identity fields
- As an **agent**, I want a valid MRZ to propose ID, DOB, expiry and sex, and confirm them only together with a second agreeing source (D-27), so that NICOP registrations need fewer corrections.
- Ref: PLAN §4.C.3 (refined by D-27), `docs/card-layouts.md` (document number ≠ identity number). Target: T-fix. Status: **In QA**, all ACs met, pending merge (PO, 2026-12-08); it becomes Done on merge. AC1–5 are met (`NicopMrzTest`). AC6 is met: `NicopMrzTest.proposedNeverConfirmedFieldsOnValidMrz` and `IdConsensusFrameTest.dobIsConfirmedOnlyWhenFrontAndMrzAgree`. The `FieldReconciler` rule is now: a field is `confirmed` when two different non-fused sources agree (e.g. front + exact MRZ), or when one side is already `confirmed`. Two front captures, or front + repaired MRZ, stay `proposed`. Sex is not covered by any check digit and was never `confirmed`. Owner: android-native-dev (ADR-0001). Deps: PD-011, PD-014.
- AC
  1. Given a valid Smart NICOP fixture MRZ, then `identityNumber` is the canonical 13-digit ID taken from the line-1 optional field, and `documentNumber` is the 9-character document number. They are never swapped or equated.
  2. Given an MRZ whose optional field has no 13-digit ID, then `identityNumber` is `absent` (not inferred from the document number).
  3. Given DOB `YYMMDD`, then the century is resolved so that the DOB is not after the reference date and is the latest such date. Expiry is resolved to 20YY.
  4. Given any failed check digit, then no field from that MRZ is marked "confirmed".
  5. Given an MRZ ID that differs from the front ID (fixture), then the result is `conflict`, which is to be reviewed. Neither value wins silently.
  6. (D-27) Given an MRZ that is located exactly with every check digit passing, then each of its fields is at most `proposed`, never `confirmed`, from the MRZ alone. `confirmed` needs a second, independent source that agrees (e.g. the front read, through `FieldReconciler` here or PD-034 fusion). Test: an exact valid MRZ alone gives `proposed` for ID, DOB and expiry, and the same MRZ plus an agreeing front ID gives `confirmed` for the ID. Reason: in 29,664 synthetic same-line insert+delete cases, 6 wrong IDs and 1 wrong DOB passed every TD1 check digit (an ICAO TD1 limit).

### PD-016 — Bilingual front parser: label-anchored fields
- As an **agent**, I want name, ID and dates proposed from the front scan, so that I only confirm instead of typing.
- Ref: PLAN §4.C.1, `docs/card-layouts.md` (values below labels). Target: T-fields (CI measures parse time only; [PILOT] for end-to-end). Status: **Done** (PO, 2026-12-07; QA record `docs/qa/PD-016.md`). AC1–5 are verified: 9/9 fields on 50/50 PD-010 fronts, order-invariant, missing DOB blocks, ghost never assigned, p95 < 0.1 ms on the JVM. The security review passed with follow-ups fixed, and QA's two bugs are fixed. AC6 is a scope note. End-to-end T-fields stays [PILOT] under PD-053. Open bench item (to PD-032): name-wrap thresholds were tuned on synthetic geometry only; check them on the bench corpus. Owner: android-native-dev (ADR-0001). Deps: PD-010, PD-012, PD-013.
- AC
  1. Given Smart CNIC and Smart NICOP bilingual fixture blocks, then the parser returns `name`, `nameUrdu` (Unicode kept as-is), `relationName`, `gender`, `countryOfStay`, `identityNumber`, `dateOfBirth`, `dateOfIssue` and `dateOfExpiry`. Each field has a confidence in [0,1] and a status `proposed|uncertain|missing`.
  2. Given rotated/shuffled block order (same geometry), then results are unchanged (geometry-based, not order-based).
  3. Given a missing `Date of Birth` value, then that field is `missing` and the overall result is `blocked_essential_uncertain` (PLAN §4.C.5 blocking rule). Essential fields: ID, DOB (pending confirmation in OQ-15).
  4. Given a 5-digit ghost number near the bottom-left, then it is never assigned to any field.
  5. CI: parse of one fixture ≤ 50 ms p95 on the JVM (`scanner-core` test; internal budget toward T-fields; lead-dev may adjust).
  6. Fully Urdu fronts are out of scope (see PD-050, OQ-8).

### PD-017 — Front parser: Father vs Husband relation
- As an **admin**, I want the relation label read as printed, so that "Wife of / Daughter of" display options are never wrong.
- Ref: PLAN §4.C.4, §1 (Affichage public), `docs/card-layouts.md`. Status: **In QA**, under review (2026-12-07, branch `feat/PD-017-relation-label`). Review fixes are in progress for QA-PD017-1..4 and two security lows. In QA-PD017-3, a label-like relation value on a husband card proposed `father`; the fix restricts relation labels to the printed label region. Owner: android-native-dev (ADR-0001). Deps: PD-016.
- AC1 owner questions: OQ-28 (plurals and possessives as the same label) and OQ-29 (≤ 1 edit on "Name" on top of the keyword edit). The implementation currently accepts both; acceptance follows the owner's answer.
- Display safety: relation wording needs agent confirmation of relation and gender (PD-037 item 5) and an event opt-in for public use (PD-073).
- Follow-up item (owner, not blocking PD-017): no Urdu relation label (e.g. ولدیت, زوجہ, والد کا نام, شوہر کا نام) is documented in `docs/card-layouts.md` or present in any fixture. Such labels currently fail safe to `unknown`. The owner checks whether any real card prints an Urdu relation label, recording **layout facts only (label text and position), never values**. If one exists, it is added to `docs/card-layouts.md`, the PD-010 fixtures and a PD-017 follow-up story.
- AC
  1. Given the label `Father Name`, then `relationType = father`. Given `Husband Name`, then `relationType = husband`. Case-insensitive, with at most 1 character edit on the keyword.
  2. Given neither label, or both, then `relationType = unknown` and the field is `uncertain`. It is never defaulted to `father`.
  3. CI: 0 father/husband confusions on the PD-010 fixture set (bench metric "confusion père/mari" in PD-030).

### PD-026 — ID consensus: never propose an ID from a single read
- As an **agent**, I want the app to propose an ID only when several reads agree, so that one OCR misread never becomes a wrong registration or a missed duplicate.
- Ref: PLAN §3 ("lu de façon identique sur plusieurs images consécutives"), §4.C.3 (fusion: a conflicting number is to be reviewed). Target: **T-fix** (< 5 % ID corrections). Status: **In progress** (PO, 2026-12-07). AC1–6 are met: `IdConsensus` with N = 3, 0 wrong IDs proposed in the regression set. AC7 is open: explicit agent confirmation on the PD-037 screen and the PD-034 consistent-misread metric. It cannot close before PD-034 and PD-037, so the story stays open until then. Owner: android-native-dev; regression test: qa-engineer. Deps: PD-012 (stability tracker in scanner-core), PD-015; PD-034 consumes it. Evidence: owner local test finding 1 (D-10).
- AC
  1. Given a single read that returns a valid 13-digit ID as an unambiguous match, then the ID is **not** `proposed` and triggers no auto-capture. Its status is `pending` until N reads agree (N configurable, default set by lead-dev, tuned in PD-034).
  2. Given N reads where all are identical, then the ID is `proposed`. Given any differing valid 13-digit read within the same window, then the field is `uncertain`, with no automatic choice. (D-27) This includes N frames of the same exactly located MRZ: they give `proposed`, never `confirmed`, and the agent confirms per AC7.
  3. Given IDs from more than one source (front, back, an exactly located MRZ with all check digits valid and no repair), when they all agree, then the ID is `confirmed` (D-27: an MRZ confirms only together with a second agreeing source). A repaired MRZ confirms only together with a FRONT read (PD-027 AC9). A back read plus a repaired MRZ follows the back-only rule and is not `confirmed`. When any two disagree, then the field is downgraded to `uncertain` (conflict) and neither value wins (consistent with PD-015 AC5).
  4. The result exposes only status, the count of agreeing reads and which sources agreed (no raw reads). Discarded reads are overwritten in memory and never logged.
  5. QA regression: synthetic misread sequences built from PD-010 fixtures (one digit substituted, two digits transposed, one digit dropped or added that still gives a valid 13-digit candidate, misread placed first, last or alone): **0 wrong IDs reach `proposed` or `confirmed`** across the set, and every misread case ends `uncertain` or `pending`.
  6. The count of agreeing reads is reported to PD-030 as an integer only.
  7. (SR-M5, D-26) Given the same misread on N consecutive frames, then a `proposed` ID still needs explicit agent confirmation on the PD-037 screen before commit (it is never auto-committed). PD-034 measures how often a consistent misread reaches `proposed` (bench metric). Lead-dev evaluates, with that data, requiring the full-resolution capture to agree before `proposed`.

### PD-027 — TD1 MRZ locator tolerates 28–32 chars per line, check-digit-gated repair
- As an **agent**, I want a NICOP back MRZ found even when OCR adds or drops a character, so that the MRZ can still confirm the front instead of being silently skipped.
- Ref: PLAN §4.C.2 (identify lines, validate structure and check digits). Target: T-fix. Status: **In progress** (PO, 2026-12-08). AC1–7 are met: tolerant locator, significance gate, 0 wrong MRZs in 18,360 two-error reads. AC8 is met on the repair path (0 wrong in 29,664) and AC9 is met, both pending merge. The exact-path same-line limit is handled by D-27 (PD-015 AC6). AC10 is open (see its D-27 note). Owner: android-native-dev. Deps: PD-014, PD-010. Evidence: owner local test finding 2 (D-10): `Td1MrzLocator` requires exactly 30 chars, one stray char on line 1 (31) meant the MRZ was never located.
- AC
  1. Given candidate lines of 28–32 characters, then the locator treats them as TD1 candidates. Lines outside that range are not located.
  2. Given a line that is not 30 characters, then the locator tries repairs made of single-character inserts or deletes (|length − 30| edits on that line) and keeps a repair **only if the repaired MRZ passes every check digit** (doc number, DOB, expiry, composite) in the PD-014 parse.
  3. Given no repair passes all check digits, then the result is `not_located` (or the PD-014 failure). A partially valid repair is never accepted.
  4. Given more than one repair that passes all check digits with different field values, then the result is `ambiguous_repair`, goes to review, and no field is confirmed.
  5. Given three lines of exactly 30 characters, then no repair is tried and the result equals PD-014's.
  6. CI on PD-010 valid fixtures with one stray character inserted at every position of one line, and with one character deleted at every position: every case with a unique passing repair yields the original fields, and **0 cases yield a wrong MRZ**.
  7. The number of repair candidates tried is reported to PD-030 as an integer only. The lines, the edited position and the inserted/deleted character are never logged or returned.
  8. (SR-M4, D-26) Given the AC6 sweep, then it runs over the full PD-010 valid MRZ set (not 3 MRZs), plus double edits and edits on lines 2–3, still with 0 wrong MRZs.
  9. (SR-M4) Given a `repaired` MRZ, then it alone never makes the ID or DOB `proposed` (it needs a front read to agree, PD-026), and the same repaired MRZ from one frame counts as one read, never three. Met (2026-12-08, pending merge). The implementation is stricter than this AC: every field of a repaired MRZ is `uncertain`, and the one-frame-one-read rule applies to all sources.
  10. (SR-M4) Given D-14 ground truth, then only an exactly located MRZ (all lines 30 chars, all check digits pass, no repair) may serve as ground truth (PD-032 AC8).
  - Note (D-27, 2026-12-08): even an exactly located MRZ is not perfect ground truth. In 29,664 synthetic same-line insert+delete cases, 7 passed every check digit with a wrong value (6 IDs, 1 DOB), about 0.024 %. Lead-dev decides whether D-14 ground truth also needs the owner-typed value to agree, and records the decision in PD-032 AC8.

### PD-028 — Full-resolution public NADRA specimens for the bench corpus
- As a **QA engineer** acting for the agent, I want public specimens at a resolution the OCR can read, so that bench numbers reflect the scanner and not the thumbnails.
- Ref: PLAN §4.A.1–2, §9.1. Status: **Draft**. Owner: qa-engineer. Deps: OQ-14 (usage authorization), PD-031. Evidence (D-10): the 14 public specimen sides currently at hand are ~290 px thumbnails and gave ID 4/28 and MRZ 0/5.
- AC
  1. Given each of the 14 NADRA faces, then the PD-031 matrix records its source, licence/authorization status and resolution. Faces below the usable threshold are classed "visuel annoté à faible résolution" and excluded from OCR/extraction metrics (geometry only).
  2. Usable threshold: card width ≥ ~1712 px (PLAN §4.B.2 normalized size); lead-dev may lower it with bench evidence.
  3. Specimen images are kept outside the repo (PD-006 guard) unless OQ-14 authorizes otherwise; the matrix references them by file hash only.

### PD-030 — Bench metrics schema and aggregator (aggregates only)
- As an **admin** (the owner measuring the scanner), I want bench results reduced to aggregate metrics, so that I can share them and decide on the scanner without any card value leaving the phone.
- Ref: PLAN §4.A.3, §9.1. Targets measured (not moved): T-detect, T-capture, T-fields, T-fix. Status: **Ready**. Owner: rn-dev (aggregator, pure, `packages/domain`) / qa-engineer (metric definitions, tests). Deps: PD-002, PD-020.
- AC
  1. Given the per-sample outcome schema, then it holds only enums, booleans and integers: corpus row class (generation, family, face, language, condition per PD-031), `cornersCorrect`, per-field status (`proposed|uncertain|missing`), `idExactMatch`, `dobExactMatch`, `relationConfusion` (each `true|false|n/a`), `mrzStatus` (closed enum incl. `not_located`, `ambiguous_repair`), integer ms per stage (detect, capture, deskew, OCR, parse), `corrected`, `idAgreeingReads` (PD-026), `mrzRepairCandidates` (PD-027). No string field outside a closed enum exists.
  2. Given a record with an unknown key, a free-text string or a digit string of length ≥ 5, then the validator rejects it before aggregation (seeded test per case).
  3. Given validated records, then the aggregator outputs, per generation × family × face, counts, rates and p50/p95 per stage, with geometry, OCR and extraction kept separate (§9.1). The output holds no per-sample record and no sample identifier.
  4. Given the same input, then the output is byte-identical (deterministic key order), and durations are integers.
  5. Given aggregator output from synthetic records, then the PD-020 scanner reports zero hits and has scanned ≥ 1 message (PD-020 AC7).
  6. Pure CommonJS, Jest-tested in CI with synthetic records only; no I/O.

### PD-032 — Debug-APK bench replaying the corpus on device (aggregates-only export)
- As an **admin** (the owner), I want to run the scanner on my own phone over the synthetic corpus and my own cards, so that I get real measurements while only aggregates ever leave the device.
- Ref: PLAN §4.A.3, §9.1. Targets measured (baseline): T-detect, T-capture, T-fields, T-fix, T-mem. Status: **Ready**. Real-card runs per D-13 (emulator + PD-029) and D-14 (ground truth). Owner: android-native-dev (native runner) / rn-dev (bench screen, export). Deps: PD-003, PD-030, PD-031, PD-029 (real-card runs only), PD-012, PD-014…PD-016, PD-020, PD-023, PD-025, PD-026, PD-027.
- Invariant: **no raw value, image or OCR text is ever exported, logged or stored.** Only PD-030 aggregates leave the device.
- AC
  1. Given the `debug` variant (`pk.pakdraw.app.debug`), then the bench screen and runner are present. Given the field APK, then no bench class, screen or asset is present (CI check on the field APK).
  2. Given a run, then frames, OCR text, MRZ lines and extracted values exist in native memory only and are overwritten once each sample's outcome is computed. Only PD-030 outcome records cross the bridge (ADR-0001 contract); no image, base64, path or raw text does.
  3. Given the synthetic corpus (PD-031, fictitious, bundled in debug assets), when replayed, then each sample yields one PD-030 record and the run yields one aggregate.
  4. Given the export action, then the only exportable artifact is the PD-030 aggregate JSON, via the share sheet. The PD-020 scanner run on it reports zero hits and ≥ 1 scanned message.
  5. Given a run of ≥ 50 synthetic samples followed by force-stop, then the app's data, cache and no-backup dirs contain no image, OCR text, MRZ line, per-sample record or temp file (instrumented test).
  6. Given logcat captured during a run (default format, not `-v year`), then the PD-020 gate reports zero hits and ≥ 1 scanned message.
  7. Given the bench screen, then `FLAG_SECURE` is set (PD-025).
  8. (D-14) Given real cards, then ground truth comes only from: (a) the MRZ, where one exists, is located exactly with no repair (PD-027 AC10) and **every** check digit passes (PD-014), for ID and DOB; (b) otherwise a ground-truth file the owner writes by hand in the gitignored `specimens-private/`. It stays on the laptop and never enters the emulator (D-19). For these cards (D-22) the laptop sends only keyed fingerprints of the ground truth and a per-run random key; the bench fingerprints its extracted ID/DOB with that key and compares in memory. The fingerprints and key are deleted from the emulator at the end of the run (PD-029 AC8). Only PD-030 aggregates are exported. No value goes to any external or cloud service. Given a card with neither, then the run reports ground-truth-free metrics only (field status, MRZ status, agreeing reads, repair candidates, stage timings). Note: MRZ check digits confirm the MRZ read; they do not authenticate the card. (D-27) Even an exact MRZ has a residual wrong-value rate (7 in 29,664 synthetic same-line double edits, ~0.024 %; see PD-027 AC10 note). Lead-dev decides whether (a) also needs the owner-typed value to agree.
  9. (D-13) Given PD-008 AC5, then real cards are benched only (a) on the emulator fed by the PD-029 host-side virtual webcam (D-19), or (b) manually on the owner's own phone with only the owner's own card. Any other device or card is synthetic or authorized public specimens only.
  10. [PILOT] On the owner's phone in airplane mode, a synthetic run completes and its exported aggregate passes AC4; memory stays stable over 2 min of continuous replay (T-mem).

### PD-029 — Host-side virtual-webcam replay for real-card bench on the emulator (rescoped by D-19)
- As an **admin** (the owner), I want to replay a video of myself scanning my card into the emulator's back camera, so that I can bench real cards through the app's real camera path, without the video ever entering the emulator or a cloud service.
- Ref: PLAN §9.4 (caméra émulée), §9.1, §4.A.3. Targets measured on the emulator (baseline only, not pilot evidence, D-2): T-capture, T-fields, T-fix. Status: **Ready** for the procedure and script; real-card runs also need the app's CameraX path (PD-033) and `FLAG_SECURE` (PD-025), both in Next. Owner: android-native-dev (procedure, script); QA (qa-engineer): runs the procedure on synthetic video and checks for residue. Deps: PD-006, PD-030, PD-032, PD-033, PD-025. Decisions: D-13, D-19. Ground truth for cards without MRZ: D-22. Real-card runs: next sprint (D-23).
- Scope (D-19): **no in-app frame source.** A documented host-side procedure and script, run on the laptop outside the app: a virtual webcam (e.g. `v4l2loopback` + `ffmpeg`) plays the video, and the emulator starts with that webcam as its back camera. The app scans through its real CameraX path. Nothing debug-only is added to the app, so there is nothing to keep out of the field build.
- Invariant: the video is **real card data at rest**. It stays in the gitignored `specimens-private/` on the owner's laptop. It is never committed, copied into the repo, the emulator, the APK or build outputs, or uploaded anywhere.
- AC
  1. Given the procedure doc (under `docs/`, location set by lead-dev) and the script, then they set up the virtual webcam, play a given video into it and start the emulator with it as the back camera. The script takes the video path as an argument, holds no real file name, and writes no frame, image or copy of the video anywhere.
  2. Given a run, then the video never enters the emulator: no `adb push`, no shared folder, no file inside the AVD. QA verifies after a run that the emulator's storage and the app's data, cache and no-backup dirs hold no video, frame, image, OCR text, MRZ line or temp file.
  3. Given a fictitious synthetic video (generated from PD-031 scenes at test time, never a real card), when QA runs the procedure, then the app scans it through CameraX and the PD-032 bench yields PD-030 records and one aggregate. This is the procedure's acceptance test.
  4. Given any build (debug or field), then the app requests no gallery or media permission (`READ_MEDIA_*`, `READ_EXTERNAL_STORAGE`) and uses no photo picker (D-14). CI checks both merged manifests.
  5. Given the PD-006 guard, then video files (`mp4`, `mkv`, `webm`, `3gp`, `mov`, `avi`) outside an allow-listed synthetic path fail CI (seeded test).
  6. Given logcat captured during a run, then the PD-020 gate reports zero hits and ≥ 1 scanned message. Given the export, then only the PD-030 aggregate leaves the emulator.
  7. Given ground truth (D-14): for cards with an MRZ whose check digits all pass, the ID and DOB comparison runs inside the bench, in memory, and only aggregates leave. For cards without an MRZ (D-22): the laptop computes keyed fingerprints of the ground-truth values with a random key generated per run; only those fingerprints and the key are sent into the emulator; the bench fingerprints its extracted values with the same key and compares in memory; only aggregates are exported (PD-030 AC3 and PD-032 AC4 hold). The hand-written ground-truth file never enters the emulator. The key is discarded on the laptop after the run.
  8. (D-22) Given the end of a run (normal end, abort or force-stop followed by the next launch's cleanup), then no fingerprint file or key file remains in the emulator; QA verifies the emulator storage and the app's data, cache and no-backup dirs. Given the fingerprint file format, then it holds only sample index, field name and keyed fingerprint (fixed-length hex), and no raw value, partial ID or date: a seeded test shows the validator rejects a file that contains a digit run of length ≥ 5 outside the fingerprint field or any unknown key, and the PD-020 scanner reports zero hits on a generated file.
  - Dropped by D-19: the in-app decoder, the field-APK absence check for it, and the OQ-24 delivery mechanism.

---

## Epic V0.3 — Express registration and local security

### PD-018 — Exact age-of-majority check
- As an **agent**, I want the app to tell me instantly and exactly whether the participant is of age, so that I never have to calculate.
- Ref: PLAN §5.A.4, §4.C.5. Status: **Reopened, AC3 only** (PO, 2026-12-08, D-29). AC1, AC2, AC4 and AC5 stay met (`majority.test.js`). AC3's event-creation default changed from 16 to 18. The default constant and the test "event-creation defaults are 16 / event_day / mar1" must be updated to 18 (rn-dev). The pure function is unchanged, because it never applies a default. Owner: rn-dev (ADR-0001). Deps: PD-013.
- AC
  1. Given an event with `majorityAge = N` and reference date R, when DOB is exactly N years before R, then the result is `eligible`. One day later, it is `underage`.
  2. Given a DOB of 29 Feb, then the non-leap-year rule follows the event configuration `leapDayRule` (`feb28|mar1`). Event creation defaults it to `mar1` (proposed, D-6). Example (fictitious): `majorityAge = 18`, DOB 29.02.2008, R = 28.02.2026 gives `underage` and R = 01.03.2026 gives `eligible`.
  3. Given the event configuration, then `majorityAge` defaults to **18** at event creation (D-29, supersedes D-6's provisional 16) and is editable per event (admin "Minimum age"). `referenceDateRule` (`event_day|registration_day`) defaults to `event_day` (proposed, D-6). The pure function receives all three values explicitly and fails closed with `config_missing` if any is absent. It never applies a default itself.
  4. The result is `{ status, reasonCode }` plus `birthYear` only. The full DOB is not part of the returned or persisted object.
  5. A refusal produces a redacted log entry (reason code, ticket/attempt id) per PD-020.

### PD-019 — Duplicate lookup by per-event HMAC reference
- As an **agent**, I want to know before filling anything that this person is already registered, so that I don't waste time or issue two tickets.
- Ref: PLAN §5.A.1, §5.B.1, §5.C. Target: **T-dup < 200 ms**. Status: **Done (CI)** (PO, 2026-12-07). AC1–4 are met on the JS side with the vector-backed fake provider (`dedup.test.js`; 10,000 refs, lookup p95 ≤ 20 ms). AC5 [PILOT] is open and cannot run until the native Keystore HMAC provider exists (PD-061, not started). Owner: rn-dev (lookup) / android-native-dev (Keystore HMAC provider, PD-061) (ADR-0001). Deps: PD-011, PD-007.
- AC
  1. Given an injected `hmacProvider(eventId, rawInput)` (Keystore-backed native provider in the app, which normalizes per PD-011 then computes the reference; deterministic fake in CI that maps inputs through the shared golden vectors, with no JS normalizer, D-9), when an ID is looked up, then JS passes the raw input unchanged and the index is queried by the reference only. Neither the raw input nor the canonical ID is stored in the index.
  2. Given `99999-1234567-1` registered, when `9999912345671` or the Urdu-digit form is looked up in the same event, then the result is `duplicate` with `{ ticketNumber, originDevice }` only (no name, ID or date).
  3. Given the same ID in a different event, then the result is `new` (per-event key gives a different reference).
  4. Given an index of 10,000 references, then CI lookup (excluding HMAC) is ≤ 20 ms p95 in Node (internal budget toward T-dup).
  5. [PILOT] On an entry-level phone, the time from stable ID to the duplicate verdict, including Keystore HMAC and SQLite, is < 200 ms p95.
  - Persisted registry (native PakStore, branch `feat/PD-019-pakstore`, admin-mode step 3, in progress; security-reviewed 2026-12-08, D-43). The persisted registry is a field-distribution precondition (see PD-008).
  - (D-43, supersedes the agent-UI review note) **Relation and gender are not stored in V1**, not even after agent confirmation. They are outside the at-rest allowlist (ADR-0005 §7), and gender is a quasi-identifier. They can come back only through an ADR-0005 §7 amendment and a V2 migration. AC6 below.
  6. (D-43) Given a committed registration, then the registry row holds no `relationType`, gender or relation wording (confirmed or not). Test: after a registration with a confirmed relation and gender, a DB dump shows none of them, and the schema has no column for them.
  - Merge gate (D-43): before PakEvent or pairing merges, and before any field release: (a) the real PakAuth replaces the store's auth stub, and `pins_pending` is enforced (PD-070 AC9); (b) every native module shares one process-wide store repository (admin-mode step 5).

### PD-020 — Redacted logger and PII pattern scanner
- As a **participant**, I want my number, name and birth date never written to logs or exports, so that a lost phone or shared log doesn't expose me.
- Ref: PLAN §5.B.4, §7 (Données minimales); AC19–22: owner decision D-15 (serves PLAN §5.A field flow). Status: **In progress** (PO, 2026-12-07). AC1–4 and AC19–22 are met and merged: logger, scanner, the gate scanning real log lines with 0 hits, and fatal reset with the bilingual notice. The reopen blockers AC6–18 are reported closed by the merge. QA confirms them item by item in `docs/qa/PD-020.md` before the story is accepted. Open: AC5 [PILOT] (logcat on a field build), AC23–24 (SR-H2 native error path, which blocks real-card use), AC25 (SR-M3 separators), AC26 (lows). Owners: rn-dev (logger, error handler, fatal-error reset, lint), qa-engineer (scanner, gate). Deps: PD-002, PD-010.
- Reopen reason (review blockers; each maps to new criteria below):
  - **B-a** The PII gate scanned **0 messages**: a logger test mocks `console`, so AC4 passed vacuously → AC7.
  - **B-b** No global JS error handler: RN's default handler writes error messages and stacks to logcat → AC8, AC9.
  - **B-c** The scanner misses ID separators `.` `/` `_`, tab, bidi/zero-width marks and fullwidth digits → AC10.
  - Mediums from the same review → AC11–AC18.
- AC
  1. Given the domain logger, then it accepts only an allow-listed event schema (event code, reason code, ticket number, device code, counts, durations). Free-text fields are rejected at call time in dev/test.
  2. Given the scanner, when run on captured test logs and any export files, then it flags: 13-digit IDs in any digit script with or without separators, full dates (`DD.MM.YYYY` and variants), 30-character MRZ-like lines and any name from the PD-010 fictitious name list.
  3. Given seeded positive samples for each pattern, then the scanner reports each one (self-test).
  4. Given the full Jest suite run with log capture, then the scanner reports zero hits, and CI fails otherwise (PD-005 AC3).
  5. [PILOT] On a field build, `adb logcat` captured during 20 fictitious registrations yields zero hits. Capture with the default logcat format, not `-v year`.
  6. (Review M4) In the field build, the logger writes nothing to logcat. Native code logs only through the same allow-listed schema (PD-023).
  7. (B-a) Given an end-to-end capture test that drives the **real** logger (no `console` mock) through a fictitious registration flow, when the gate runs, then it reports the number of scanned messages and **fails if that number is 0**. A seeded fictitious ID sent through the real logger path is caught by the gate.
  8. (B-b) Given an uncaught JS error or an unhandled promise rejection, then a global handler (replacing RN's default) and an unhandled-rejection tracker log only `errorCode` (AC11). Test: throwing an `Error` whose message holds a fictitious `99999-` ID produces a log entry with `errorCode` only; no message, stack or component stack is written, and the scanner reports zero hits.
  9. (B-b) Given app or domain code, when lint runs, then `new Error(...)` with a non-literal message (variable, concatenation, template literal with expressions) fails.
  10. (B-c) Given seeded samples of a 13-digit ID using `.`, `/`, `_` or tab as separators, bidi marks (U+200E, U+200F, U+202A–U+202E, U+2066–U+2069) or zero-width characters (U+200B–U+200D, U+FEFF) between digits, or fullwidth digits (U+FF10–U+FF19), then the scanner flags each one.
  11. `errorCode` and reason codes come from a closed list defined in one module. The logger rejects any value outside it.
  12. Durations are rounded to integer milliseconds before they are written.
  13. The `console.*` ban (PD-023 AC1) is set in the **root** lint config, so it applies to every workspace.
  14. Date patterns also cover: 2-digit years (`03.07.90`), compact forms (`03071990`), spaces around or instead of separators, and Urdu month names. Each has a seeded sample.
  15. Name patterns also cover snake_case and camelCase forms of the PD-010 fictitious names. Each has a seeded sample.
  16. MRZ-like lines are detected case-insensitively (lowercase MRZ is flagged).
  17. Given the scanner process is killed or exits abnormally, then the gate fails (it never counts as zero hits).
  18. Given JSON logs or exports, then `\uXXXX` escapes are decoded before scanning (an escaped Urdu-digit ID is flagged).
  Fatal-error recovery (D-15, owner option (a), field build; same global handler as AC8):
  19. Given a fatal JS error during a registration in the field build, then the app returns to the registration start screen. The in-progress registration is discarded: no partial record is written and the scanner session is reset. **Amended by D-30 (2026-12-08):** the reset goes to the PIN lock first (PD-063), and only after unlock does the Start screen show the reset banner. A crash never bypasses the lock. Test: a fatal error while unlocked lands on the PIN lock, not on Start.
  20. Given that reset, then a neutral notice is shown (EN/UR, PD-039). It holds no error message, stack, code or participant data. **Amended by D-30:** the banner text is the approved design's, "Something went wrong. The current registration was not saved. Please scan again." The Urdu text is a draft pending native-speaker review. It is shown in the active language only and replaces the persona-reviewed "The app restarted…" banner text. The AC21 locked-screen wording is unchanged.
  21. Given more than 3 fatal errors within a rolling 60 s window, then the app stops resetting and shows a static error screen that holds no participant data (loop guard). Test: 4 errors in 60 s show the static screen; 3 errors in 60 s, or 4 spread over more than 60 s, do not. (F-1d, D-17) The static screen shows the supervisor contact entered at event setup (event configuration field, not participant data). Given none was entered, it shows a neutral "call your supervisor" line.
  Native error path (SR-H2, D-26; **blocks any real-card use**, PD-008 precondition):
  23. Given the field build, then a ReactHost exception handler logs `errorCode` only, and a native default uncaught-exception handler does the same, so neither RN's C++ `JsErrorHandler` (`JavascriptException`, including errors thrown before `install.js` runs) nor AndroidRuntime writes a message or stack to logcat.
  24. Given an instrumented test on the field build that throws an `Error` holding a fictitious `99999-` ID from a timer, a native callback, an event handler, a render and a promise, then the PD-020 gate on the captured logcat reports zero hits and ≥ 1 scanned message.
  25. (SR-M3) Given seeded samples of a 13-digit ID using NBSP (U+00A0), narrow NBSP (U+202F), `,` or `:` as separators, then the scanner flags each one (the canonical-ID parser accepts NBSP and U+202F).
  26. (Lows) The F-1d supervisor contact is wired from event setup to the AC21 screen. When PD-033 lands, the AC19 reset also resets the scanner session and calls `IdConsensus.reset`. An error outside `FatalBoundary` no longer leaves a blank screen: it reaches the AC19 reset or the AC21 screen.
  - Persona feedback (field-agent, F-1, D-17), triaged: the AC20 notice and AC21 locked-screen wording and their Urdu text were updated per the persona by rn-dev. Acceptance re-checks the new EN/UR wording with the persona.
  22. Given any fatal error, then only `errorCode` is logged (AC8, AC11), and the PD-020 gate on the captured log reports zero hits and ≥ 1 scanned message.

### Next — V0.2 / V0.3 (Draft)
- **PD-031** Corpus matrix (generation × family × face × language × condition, with a classification per row) and a synthetic scene set with annotated corners, including a held-out acceptance set. §4.A.1–2. Blocked by OQ-14 for official specimens. Full-resolution specimens: PD-028. (PD-030/PD-032 moved to Now with full stories, D-11.)
- **PD-033** CameraX analysis stream (~640 px YUV) + `ImageCapture` min-latency, `KEEP_ONLY_LATEST`, OpenCV `Mat` released in `finally`, torch button. T-mem [PILOT]. §4.B.1, §3.
- **PD-034** ID regex on the unwarped analysis frame. Stability over N consecutive frames triggers auto-capture even with an imperfect contour. Manual shutter always available. T-capture [PILOT]. §3, §4.B.5, §9.2. (D-27) It also owns cross-source fusion. DOB, expiry and the other fields from an MRZ become `confirmed` only when a second independent source agrees; otherwise they stay `proposed` for agent confirmation.
- **PD-035** Convex ID-1 quad detection (ratio 1.586 ± 12 %, any rotation), overlay events ≤ 10/s, no false contour on patterned fabric. T-detect [PILOT]. §4.B.2, §9.3–4.
- **PD-036** Duplicate alert shown before the form, with ticket + origin device and no PII. T-dup [PILOT]. §5.A.1, §9.5. Persona finding F-1 (D-17) adds:
  1. (F-1c) Given a fatal reset (PD-020 AC19) after a committed Confirm, when a rescan within N minutes of the reset hits a duplicate of that same last committed ticket on this device, then the alert reads "Already registered just now — ticket #NNNN" (EN/UR), not the normal duplicate wording. N is an event setting with a default set by lead-dev and checked by the field-agent persona. Any other duplicate, or the same one after N minutes, uses the normal wording. Ticket number only; no name, ID or date.
  2. (D-46, 2026-12-09) Given the duplicate alert, then its "Supervisor" button only acknowledges and returns to Start. A duplicate is never registered a second time, and it is logged as a refusal with a reason code only (PD-020 gate applies). The EN/UR wording never suggests that the supervisor validates or authenticates the card. Test: tapping "Supervisor" creates no participant row or ticket and logs exactly one refusal reason code.
- **PD-037** Keyboard-free confirmation screen: confidence highlighting, one-gesture validate, only uncertain fields editable, and essential-uncertain blocks validation. T-reg [PILOT]. §5.A.2, §9.5. Owns the Confirm → commit step. **UI status (2026-12-08):** the owner's Claude Design for the agent screens is being implemented on branch `feat/PD-037-agent-ui` (in review), including the D-28 presence tick and the "Photo doesn't match" refusal.
  - The screens are driven by an injected scan source. Fictitious demo data exists in debug only, never in the field build.
  - They wait on the native scanner (PD-033/PD-034), HMAC lookup (PD-019/PD-038), PIN auth (PD-063) and event setup (PD-078). This story is not Done until they are wired.
  - Open follow-ups:
    - Real SVG icons need a dependency decision on `react-native-svg` in the field build (lead-dev + security-reviewer, PD-022 allowlist).
    - A `correctedFrom` index for the "Corrected" underline needs an ADR-0001 §4.2 amendment (lead-dev).
    - Nothing triggers the ticket-limit refusal yet (PD-060).
    - (Security review of the JS wiring, 2026-12-09, D-46) PakScanner does not yet return `hmacReference` / a scan reference, so the field build cannot register from a scan or run a manual lookup. Tracked by PD-034 (scan path), PD-038 (manual lookup) and PD-061 (native HMAC provider); this story stays open until they land.
    - (Security review, 2026-12-08) The expiry row is not editable. As a result, an uncertain expiry that parses as past causes a refusal based on an OCR guess, and a missing expiry passes the expired-card check silently. A rule is needed for uncertain and missing expiry (editable or confirm-required, and the outcome when it is missing). This depends on PD-060 (expired cards are always refused, D-36). Until then, an uncertain or missing expiry must never cause an automatic refusal or a silent pass. It goes to agent review.
    - (Security review, amended by D-43) In V1 the agent confirms relation and gender on this screen (item 5), but neither is persisted (PD-019 AC6).
    - (Security review) New CI checks:
      - Field-bundle check that the demo data is absent from the field build (rn-dev is adding the script).
      - Font hash check of the bundled fonts against `assets/fonts/SOURCES.txt` (lead-dev).
      - Both run in `ci:js` or `ci:android` and fail with a named rule.
  Persona finding F-1 (D-17) adds:
  1. (F-1a) Given Confirm is tapped, then the registration commit is a single atomic transaction: the participant row, its HMAC reference and its ticket all exist, or none of them do. Test: a fatal error or process kill injected at each step of the commit leaves either a complete ticket or nothing, never a partial record or a reserved ticket number without a participant.
  2. (F-1b) Given a fatal reset (PD-020 AC19) or a restart after a crash, then the start screen shows the outcome of the last Confirm: "Last registration saved, ticket #NNNN" or "Last registration NOT saved — scan again" (EN/UR). It shows the ticket number only, never a name, ID or date.
  3. (F-1b) Given that outcome, then it is derived only from persisted business state: a confirm-attempt marker written at the Confirm tap (attempt id and time, no identity data) and the ticket committed for that attempt, if any. It never reads in-memory identity data. Given no Confirm was tapped before the reset, then no outcome line is shown.
  4. (F-1b) Given the marker, then it holds no ID, HMAC reference, name or date, and the PD-020 gate on logs and the DB-dump privacy check report zero hits.
  5. (PD-017 security review, MEDIUM) The parser can mark `relationType` `proposed` from the label alone, and gender can be misread independently. So: given a registration, a relation wording ("Son of / Daughter of / Wife of", EN/UR) is derived for on-screen display only after the agent has explicitly confirmed **both** `relationType` and `gender` on this screen. Given either one is unconfirmed or `unknown`, then no relation wording exists for that participant. Tests: a proposed-but-unconfirmed relation or gender yields no wording. A confirmed `husband` with a confirmed `male` gender also yields no wording; it is flagged for review instead. (D-43) In V1 neither the wording nor the confirmed relation and gender is persisted (PD-019 AC6).
  6. (D-28) Given the confirmation screen, then Confirm is disabled until the agent ticks a required "Person present and matches the card photo" control (EN/UR). Given a mismatch, then a "Refuse: photo doesn't match" action ends the registration. It records a reason code only, with no identity data in the log, and the PD-020 gate applies. The tick is not stored per participant beyond the commit itself, or at most as a boolean. This is a manual human check: no face recognition and no biometric processing, and no image is stored or sent.
- **PD-038** Manual entry fallback reachable in one gesture, numeric keypad, `#####-#######-#` mask, same normalization/dup path. §5.A.5. Review M3/L3 additions: the ID is typed on an **in-app numeric keypad** (no system IME sees it); every other text field has autofill, autocorrect and personalized learning off (`importantForAutofill=no`, `autoCorrect=false`, IME no-personalized-learning flag). Manual duplicate lookups are rate-limited per agent session (threshold set by lead-dev, then locked until supervisor PIN), and the audit stores the count only, never the looked-up reference. AC added by the ADR-0001 A2 security review (2026-12-08): given manual `hmacReference` lookups, the rate-limit counter is persisted in SQLite per device and per event over a sliding window. It survives force-stop, app restart and agent re-login, and only the supervisor PIN resets it. Test: the count is unchanged after a force-stop and restart, and an agent re-login does not reset it. The threshold and window are set by lead-dev (security proposes 3 per 60 minutes, locked until supervisor reset: OQ-39, D-43).
- **PD-025** App-wide `FLAG_SECURE` (review M3). As a **participant**, I want no screen of the app to be captured by screenshots, screen recording or the recents preview, so that my card and data never leave the app as an image. §5.B.2–3. Owner: android-native-dev. Deps: PD-001. Must be Done before PD-033 shows a camera preview, and (agent-UI security review, 2026-12-08) before any distributed field APK containing the PD-037 identity screens and before any real-card use. Status: **In progress** (PO, 2026-12-09) on `feat/PD-070-pakauth`: `FLAG_SECURE` app-wide, and the `androidx.profileinstaller` initializer removed so the app writes no file outside the encrypted store. Still open after merge: the AC4 [PILOT] screenshot and screen-recording check. Draft AC:
  1. Given `MainActivity.onCreate`, then `FLAG_SECURE` is set before the first frame, for every screen.
  2. Given API 33+, then `setRecentsScreenshotEnabled(false)` is called. Given older APIs, the recents thumbnail is blank because of `FLAG_SECURE`.
  3. Given the Live screen (PD-073), then it is the only screen allowed to clear the flag, and only while it shows ticket numbers (or opted-in public names).
  4. Instrumented test asserts the window flag on the root activity. [PILOT] A screenshot and a screen recording on a field build show a black app window.
  5. (Admin-shell security review, 2026-12-08) Scope explicitly includes the admin screens: create event, admin home, supervisor tools and pairing. The instrumented test asserts the flag on each.
  6. (PakAuth review, 2026-12-09) RN `Alert` dialogs escape `FLAG_SECURE`, so `Alert` is banned by lint in app code; dialogs are in-app views. Self-test: a seeded `Alert.alert` call fails lint.
  - Follow-up (QA): with the profileinstaller initializer removed, there is no baseline profile. Measure cold start on the pilot low-end phone (OQ-12); it matters only if it moves a PLAN §1 target.
- **PD-024** ADR-0001 §6 amendment: QR pairing (review H3, OQ-16/P-1). As a **supervisor**, I want pairing that a rogue admin screen or a photographed QR cannot hijack, so that per-event keys reach only the devices I approve. §6.2. Owner: lead-dev (review: security-reviewer). Deps: PD-007. Gates PD-061, PD-071, PD-074. Draft AC:
  1. Given the amended ADR, then pairing runs fully native (no key, share or transcript crosses the bridge; JS receives state and the SAS digits only), and ADR-0001 §4 is amended to say so.
  2. It specifies P-256 ECDH + HKDF, a SAS derived from the transcript hash and confirmed on **both** devices, QR1 single-use with a 2-min TTL, and AEAD associated data binding transcript hash, event id, device code and expiry.
  3. It picks **one** import path and says why: `SecretKeyEntry` with zeroed buffers, or a real RSA `WrappedKeyEntry` secure import. It does not claim both.
  4. It states that the admin's retained wrapped copy is auth-bound, usable only inside an open pairing window, and destroyed at event close.
  5. It lists the key set from P-1 (K_ref, K_enc, per-device signing key, admin signing key, per-device DB key), each key's rotation rule, and that purge deletes all keys.
  6. Status of the ADR stays "Proposed" until the owner confirms P-1.
  - **Update D-16 (2026-12-07):** the owner chose their own key design (PD-078); lead-dev writes it as `docs/adr/0004`. ADR-0004 must state which of AC1–AC5 above it keeps, changes or drops, with reasons, and security-reviewer reviews it against H3. PD-024 is closed into PD-078 once ADR-0004 is accepted; until then it stays Draft.
- **PD-039** i18n EN/UR, Urdu RTL, numbers and IDs rendered LTR. §1 (Langues). UI status (2026-12-08): the agent screens on `feat/PD-037-agent-ui` (in review) carry EN/UR strings. Every Urdu string is a **DRAFT** pending the owner's native-speaker review, which is required before this story can be accepted. The screens run on an injected scan source (see PD-037).

### Later — V0.2 (Draft)
- **PD-050** Deskew to ~1712×1080 in memory + text-based orientation fallback + fully Urdu front (Tesseract `urd` conditional). Needs OQ-8. §4.B.2–3, §4.C.1. Constraint from PD-003 AC4: the `check-scanner-file-io` guard forbids file paths in the scanner package, so the `urd` data loads from assets or an ADR decides the exception first.
- **PD-051** Conditional back with a guided flip (MRZ families, uncertain front, cities required) + 2–3 capture fusion. Letter/digit fixes only at documented positions, and they stay visible. §4.C.2–3.
- **PD-052** Card family resolution (generic "National Identity Card" title gives a manual choice when ambiguous). POC goes to manual review. Unknown QR fills nothing. Never claim authentication. §4.C.4. Needs OQ-6.
- **PD-053** V0.2 gate: airplane-mode first launch, fictitious CNIC/NICOP fully Urdu + bilingual, OCR time per face, 2 min memory. [PILOT]. §4.B.6, §4.C.5. (TFLite corner detector §4.B.4 is evaluated only if the bench shows OpenCV falls short.)

### Later — V0.3 (Draft)
- **PD-060** Queue mode (warm camera, big ticket number) + expired-card and per-person-cap rules with reason codes. The default per-person cap is **1** (D-28: only one participation per ID). Expired card: **always refused**, no per-event setting (D-36); an uncertain or missing expiry goes to agent review, never an automatic refusal on an OCR guess and never a silent pass. Needs OQ-13. §5.A.3–4.
- **PD-061** Per-event Keystore keys (StrongBox if available), encrypted DB, HMAC key never exported (except to paired agent devices of the same event through the pairing QR, D-16/PD-078). §5.B.1. Deps: PD-078 (was PD-024). Review H2 criteria (a leaked K_ref makes every reference reversible by brute force):
  1. Given key creation, then `KeyInfo` security level is TEE or StrongBox. A software-only Keystore blocks the event unless the admin records an exception (reason code, device code) in the audit log.
  2. Given `KeyguardManager.isDeviceSecure() == false`, then the app refuses to create or import event keys and tells the user to set a screen lock.
  3. Given K_ref, K_enc and the DB key, then each is created/imported with `setUnlockedDeviceRequired(true)` and is non-exportable. (D-44) minSdk is 30 on every phone, so there is no fallback for API levels without it.
  4. Spike, owner android-native-dev: benchmark PDv2 reference = slow-hash(HMAC) (PBKDF2 or Argon2id tuned to ~30–50 ms) on the PD-019 path. Adopt only if PD-019 AC5 (T-dup < 200 ms p95 on an entry-level phone) still holds [PILOT]. Decision recorded in an ADR.
- **PD-062** Memory-only buffers zeroed, no temp files, verified on a distributed build after a force-stop. [PILOT]. §5.B.2–3. (App-wide `FLAG_SECURE` and no recents preview moved to PD-025; PD-062 re-verifies them on the distributed build.)
- **PD-063** Agent PIN, inactivity auto-lock, screen wiped on background. Plus the V0.3 gate: 200 fictitious registrations (median/p95, corrections, dup with/without dashes, no plaintext in DB/logs/storage/backup). T-reg, T-rate [PILOT]. §5.B.5, §5.C.

---

## Epic V0.4 — Multi-device, draw, Live (Later, Draft)
Multi-device exchange is by encrypted file shared through any channel (D-5). Files transit third-party apps and servers, so every file is treated as hostile on import and as public in transit. Only PD-077 is blocked by OQ-2.

### PD-078 — Event keys, admin/agent modes and device pairing (owner design, D-16)
- As an **admin**, I want my device to create the event keys and pair each agent phone with a short-lived QR, so that only devices I paired can send me registrations, only my device can read them, and agents can still detect duplicates offline.
- Ref: PLAN §5.B.1 (clés par événement), §6.1 (rôles, poste qui fait autorité), §6.2 (appairage par QR), §6.4 (vérification émetteur/signature); D-5. Status: **Draft** (Ready once ADR-0004 is accepted and reviewed by security-reviewer). Owner: android-native-dev (Keystore, crypto, QR, all native) / rn-dev (mode choice and screens, state only). Architecture: lead-dev, `docs/adr/0004` (in progress). Deps: PD-025 (`FLAG_SECURE`), PD-061 (Keystore preconditions), PD-074 (batch format). Feeds: PD-070 (roles), PD-071 (multi-device, revoke), PD-075/PD-076 (exchange). Supersedes PD-024 once ADR-0004 is accepted. Open: OQ-25. No admin key recovery (D-18): no second admin device, no passphrase export; the event private key never leaves the admin device.
- AC
  1. Given first launch for an event, then the device runs in **admin** mode (creates the event) or **agent** mode (joins by pairing). An agent device cannot create the event it joins.
  2. Given event creation on the admin device, then it generates in the Android Keystore the event encryption key pair and the per-event HMAC key. The private (decrypt) key is non-exportable and never leaves the admin device.
  3. (ADR-0004, amended by SR-H1, D-26) Given pairing, then: the agent shows a join QR and the admin scans it; the admin shows the pairing QR (event ID, admin public key, no HMAC key) and the agent scans it; a 6-digit confirmation code is shown on both screens and confirmed as matching on **both**; only then does the admin show a third QR carrying the wrapped HMAC key W. On mismatch, timeout or no confirmation, W is never shown and nothing is imported or registered. Every QR is on a `FLAG_SECURE` screen, short-lived (TTL in ADR-0004) and carries no participant data. Test: an attacker join QR scanned by the admin without code confirmation never yields W.
  3a. (SR-M7) Given the pairing screens, then both devices show the event name and an admin-key fingerprint, so the agent can check it is joining the right admin.
  3b. Given the pairing flow on two devices, then field-agent-user and event-admin-user walk through it and report gesture count, wording (EN/UR, RTL) and time to pair. Their feedback is triaged before PD-078 is accepted.
  4. (SR-H1) Given the 6-digit code is confirmed on both devices and the agent scans the valid, unexpired W QR, then the agent imports the HMAC key into its Keystore as non-exportable and overwrites the raw key buffers. Its own non-exportable signing key pair is generated when it creates the join QR. Given a W QR before confirmation, expired, or from another pairing session, then the agent refuses it with a reason code and imports nothing.
  5. Given pairing on either device, then no key, QR payload or one-time code crosses the JS bridge or is logged. JS receives state (and the one-time code for display, if adopted) only. The PD-020 gate on pairing logcat reports zero hits and ≥ 1 scanned message.
  6. Given an agent record or batch, then it is encrypted to the admin public key and signed by the agent's signing key (format PD-074).
  7. Given a batch from a device that is not paired (unknown signing key) or is revoked, then the admin rejects it as a whole with a reason code and writes nothing (PD-074 AC3).
  8. ADR-0004 states: how the admin learns each agent's signing public key in an authenticated way (a photographed QR alone must not be enough to become a paired device); how the admin HMAC index (PD-075) reaches agents in readable form when only the admin holds a decrypt key; what a photographed pairing QR exposes (the HMAC key, see review H2/OQ-19) and how the TTL and one-time code limit it.
  8b. Pre-merge review follow-ups for ADR-0004 (D-26). **SR-H1 blocks ADR-0004 → Accepted** (§5: release W only in a third QR after two-sided code confirmation). Lows: replace or justify the fragile ±10 min clock-skew window; reword "revocation at once" (a revoked device keeps K_ref); add the `E_PAIR_*` codes to the logger's `ERROR_CODES` (PD-020 AC11). ~~`setUnlockedDeviceRequired` does not exist on API 24–27, so state the fallback (also PD-061 AC3).~~ Moot under D-44 (minSdk 30 on every phone): ADR-0004 drops the API 24–29 branches instead.
  9. Given event close or purge, then all event keys are deleted on every device (crypto-shredding, PD-080).
  9b. (D-18) Given event creation on the admin device, then before the event is created the admin sees a clear warning in EN and UR (PD-039) that losing this phone loses the event's data, and must acknowledge it to continue. The app offers no key export, backup or second-admin option.
  9c. (Moved to PD-092 AC1 by D-31; text kept for traceability.) (D-18, ADR-0004 §9) Given the admin phone is lost, then an agent device can **abandon the event**: after **supervisor PIN** confirmation (D-25; an agent PIN alone is refused; PIN rules per PD-063/PD-070) and an EN/UR warning that the device's unsent registrations will be lost, it deletes that event's keys, DB rows and any pending export files (crypto-shredding as in AC9). Test: after abandon, the device holds no key, row or file for that event, and it can join a new event.
  10. [PILOT] Two physical phones in airplane mode: the admin creates an event, pairs one agent, the agent registers 5 fictitious participants and is told offline that a 6th attempt with a repeated ID is a duplicate; the admin imports the agent's batch with no rejection.

- PD-078 scope split (PO, D-31): AC1 (mode choice) is detailed in PD-082; the pairing screens are PD-084 (admin) and PD-085 (agent); AC9c (abandon event) moves to PD-092. PD-078 keeps the native keys and protocol (AC2–AC9b, AC10).
- **PD-070, PD-071, PD-072, PD-073**: full stories now live in "Epic V0.4-A — Admin mode" below (D-31).
- **PD-074** Exchange batch format + import validator (pure, CI-testable with fake keys). As an **admin**, I want a batch format that carries only pseudonymized data and that my device validates before writing anything, so that files passing through WhatsApp or email expose nobody and cannot corrupt the event. §6.3–6.4, §7 (Données minimales). Deps: PD-007, PD-019. Draft criteria:
  1. Given a batch, then its payload holds only: event id, issuer device code, sequence range, operation ids, HMAC references, birth year, ticket numbers, reason codes and business fields. No full or partial ID (suffix excluded until OQ-7), no name (excluded even if the event opted into public names, until OQ-17), no full date, no MRZ/OCR text, no image.
  2. Given a batch, then it is encrypted and authenticated end-to-end (to the admin public key per ADR-0004, D-16; was "AEAD with the event key") and signed by the issuer device key from PD-071. The header readable without the key reveals nothing beyond a format version and an opaque id.
  3. Given an import, when event, issuer, signature, integrity or sequence fails, or the issuer is revoked, or the event is closed (late), then the batch is rejected as a whole with a reason code and nothing is written.
  4. Given the same batch imported twice, or an older batch after a newer one, then the second import has no effect and is reported as `replay`.
  5. Given a sequence gap, then the valid part is accepted only if the format allows it (lead-dev decides in ADR) and the gap is reported as `missing_sequence`.
  6. Given the PD-020 scanner run on generated batch plaintext and ciphertext, then it reports zero hits.
  Review M5 criteria (supersede AC2 where stricter; the crypto spec goes in an ADR reviewed by security-reviewer). Deps added: PD-024, now PD-078/ADR-0004 (D-16). AC7's symmetric AES-256-GCM event key is replaced by encryption to the admin public key where ADR-0004 says so.
  7. Given a batch, then it is sign-then-encrypt: the issuer's per-device signing key signs version, message type, event id, device code, sequence range, operation ids and payload hash; the result is encrypted with AES-256-GCM using the cleartext header as associated data.
  8. Given the cleartext header, then it holds only the format version and a random file id: no event id, key id, device code or count. The importer finds the event by trial decryption.
  9. Given sequences, then each device's sequence is strictly monotonic. Re-importing an operation id with identical content is a no-op; the same operation id with different content rejects the batch and raises a flag for the supervisor.
  10. Given a revoked device, then revocation is by sequence: operations up to the last accepted sequence stay, anything later is rejected.
  11. Given an admin index batch, then it is signed by the admin signing key with an epoch number, and an agent device rejects an epoch lower than or equal to the one it holds (rollback protection).
  12. Given an incoming file, then its size is checked against a cap before any decryption, the format uses no compression, and references carry a format version so a PDv2 slow-hash reference (PD-061 AC4) can be introduced.
  13. (L1) Given batch files, then ciphertext length is padded to size buckets.
- **PD-075** Export via Android share sheet. As an **agent**, I want to send my new registrations to the admin device in one gesture through any app I have, so that duplicates across devices are caught without Internet in our app. `ACTION_SEND` through a `FileProvider` URI, no `INTERNET` permission. The file name is opaque (format prefix + random id, no event name, person data or date of birth). Exports cover everything since the last acknowledged sequence. The shared file is ciphertext only and is deleted per P-3 (OQ-18, pending owner): not on share return, but by a sweep at app start/resume, on the next export, after a 15-min TTL and at event close/purge. The admin device can export the consolidated HMAC reference index in the same format, so agents can detect duplicates registered on other devices. §6.3. Deps: PD-071, PD-074. Review additions: (L1) the share intent sets no `EXTRA_SUBJECT`/`EXTRA_TEXT` and uses a generic MIME type; the user guide documents that third-party apps may retain the file. (L5) The agent-side copy of the admin index holds only reference, ticket number and origin device. (P-3) File lives in `noBackupFilesDir/exports/<random>`, served by a non-exported `FileProvider` with a read-only grant; USB export uses `ACTION_CREATE_DOCUMENT`; QA test: export → force-stop → restart leaves no file after the sweep.
- **PD-076** Import via "open with" and file picker. As an **admin**, I want to open a received batch from WhatsApp, email, USB or Bluetooth and see what was accepted or rejected, so that I can merge without a network. The content URI is read as a stream, with no copy to disk. Validation is PD-074. The result screen shows counts and reason codes only. The intent filter declares the batch MIME type, never `*/*` (review M5). §6.3–6.4. Deps: PD-074.
- **PD-077** Continuous LAN sync (push on validation, resume from last ack, HMAC index rebroadcast) and LAN-served Live, on the same import path as PD-076. **Blocked by OQ-2.** §6.3, §6.6.

## Epic V0.4-A — Admin mode (one app, two modes) (D-31)
One APK, two modes per device: **admin** (creates the event, holds `E_adm`, authoritative for close, draw and hand-over) and **agent** (joins by pairing). Exchange is by encrypted file (D-5); LAN sync stays PD-077. Release slicing: see "Admin V1 slice" below. Design reference: the owner's approved Claude Design, admin screens 11 (create event) and 12 (pair device); design data only, wording EN/UR from it is a draft pending native-speaker review (PD-039).

### PD-082 — First launch: "Create an event" or "Join an event"
- As an **admin** or **agent**, I want a fresh install to ask whether this phone creates an event or joins one, so that one app serves both roles with no separate build.
- Ref: PLAN §6.1, §6.2; D-16; ADR-0004 §2, §8. Status: **Ready**. Owner: rn-dev. Deps: PD-039. Feeds: PD-083, PD-085.
- AC
  1. Given a device with no active event, when the app starts, then it shows exactly two actions, "Create an event" and "Join an event" (EN/UR, Urdu RTL), and no path to the registration screens.
  2. Given either choice, when the user goes Back or the app is killed before the event is created (PD-083 AC4) or pairing completes (PD-085 AC4), then the next launch shows the choice again and nothing was persisted: no mode, no event row, no Keystore alias. Test: kill at each step, then dump DB and Keystore aliases.
  3. Given creation or pairing completes, then the device persists only: mode (`admin|agent`), event id, device code, the event rules (PD-083 AC1) and Keystore aliases. The PD-020 DB-dump check reports zero hits.
  4. Given a device with an active event, then the UI offers no mode switch and no second "create/join". A new event needs the current one closed (PD-072) or abandoned (PD-092). Closed events stay listed read-only (PLAN §6.1 "historique conservé").
  5. Given an agent device, then no create-event, close, draw or hand-over action exists (PD-078 AC1, PLAN §6.1 one authoritative device).
  6. (D-46, 2026-12-09) Given the field build and an event in admin mode, then, until the admin shell ships in the field bundle, the agent root shows that event as "unavailable" (EN/UR) and offers no admin action. Test: a field build with a seeded admin-mode event reaches no admin screen.

### PD-083 — Admin: create event (rules, display opt-in, lost-phone acknowledgement)
- As an **admin**, I want to create an event and its rules on one screen, so that every device applies the right age, cap and display rules from the first participant.
- Ref: PLAN §6.1, §5.A.4, §1 (Affichage public), §5.B.1; D-18, D-28, D-29; ADR-0004 §9.1; design screen 11. Status: **Ready** for the form and rules; key creation is PD-078 AC2 (Draft until ADR-0004 is Accepted). Owner: rn-dev (screen, rules) / android-native-dev (keys via PD-078). Deps: PD-082, PD-061, PD-078 AC2, PD-018, PD-039, PD-070 AC2.
- AC
  1. Given the form, then it holds: event name (required, 1–60 chars), event date (required, default today, shown `DD/MM/YYYY` with LTR digits), minimum age (integer stepper, **default 18**, D-29), tickets per person (stepper, **default 1**, D-28), public screen shows ("Ticket number only" = default / "Ticket number + name" = opt-in), supervisor contact (optional, feeds PD-020 AC21 F-1d) and the supervisor PIN (PD-070 AC2). `referenceDateRule = event_day` and `leapDayRule = mar1` are set (D-6, proposed) but not shown.
  1b. (D-36) Given the form, then there is **no** "Accept expired cards" control: an expired card is always refused, for every event. Design screen 11 drops that row.
  2. Given "Ticket number + name", then a second confirmation (EN/UR) states what becomes public before the flag is stored. Given no explicit choice, then the stored value is ticket-only. Test: create with defaults, the admin draw result screen (PD-073 AC6) shows ticket numbers only.
  3. (D-18) Given the form, then "Create event" stays disabled until the admin ticks "I understand" under the warning "If you lose this phone, this event's data cannot be recovered." (EN/UR). (ADR-0004 rev 2) The warning also says the phone must keep its screen lock, because removing it may make the event unreadable.
  3b. (D-40, amended by D-44) Given a phone without a hardware-backed Keystore, then "Create an event" is refused with a reason (admin phones need a hardware Keystore). Phones below Android 11 cannot install the app at all (minSdk 30 for every phone, D-44, PD-021 AC8). No export, backup or second-admin option exists anywhere.
  4. Given "Create event", then the event row, its rules and the PD-078 AC2 keys are created atomically: all or nothing. Given a PD-061 precondition fails (`E_DEVICE_NOT_SECURE`, `E_KEYSTORE_NOT_HARDWARE` without a logged exception), then nothing is persisted and the reason is shown with the fix (e.g. "Set a screen lock").
  5. Given the first pairing or the first registration has happened, then the rules (minimum age, cap, display) are read-only (D-37). Changing a rule means a new event. Event name and supervisor contact stay editable.
  6. Given the event name, then it never appears in logs, batch file names (PD-075) or the cleartext batch header (PD-074 AC8).
  7. Given the created event, then the admin device is registered as device **A01**; agents get A02–A11 (PLAN §1, §6.1; D-32, D-37).
  8. (Admin-shell review, native validation) Given a create or rename call, then the native PakStore re-validates the event name (required, 1–60 chars) and rejects an invalid one with `E_STORE_INVALID_VALUE`, not only the JS form. Test: the native method called directly with an empty and a 61-char name persists nothing.
- Follow-up (PakAuth review, 2026-12-09, admin-mode step 5): `createEvent` rolls back the event row, rules and keys if setting the initial admin PINs fails (AC4 all-or-nothing). Test: an injected PIN-set failure leaves no event row, rule or Keystore alias.
- Open UI work (admin-shell review M3, 2026-12-08): on `feat/PD-082-admin-shell` the form still lacks the supervisor PIN (AC1, PD-070 AC2) and the supervisor contact (AC1). AC1 is not met until both are present.

### PD-070 — Local roles and PINs: admin, agent, supervisor
- As a **supervisor**, I want destructive and exceptional actions to need my own PIN, so that one agent alone cannot delete data, reset safeguards or change a draw.
- Ref: PLAN §6.1, §5.B.5; D-25, D-30, D-45. Status: **In progress** (PO, 2026-12-09) on `feat/PD-070-pakauth`: native PakAuth (Keystore-backed verifiers, counters, supervisor windows), together with PD-025. Still open after that merge: the admin-lock UI and wiring the PIN screens to PakAuth (rn-dev, PD-063, PD-086 AC5b, AC7 here). Owner: rn-dev (flows) / android-native-dev (Keystore-backed verifier). Deps: PD-063, PD-082, PD-083. **PD-008 field-distribution precondition.**
- AC
  1. Given the roles, then: **admin** = the admin device's operator (admin PIN); **agent** = whoever registers on a device, including the admin device as A01 (agent PIN, PD-063); **supervisor** = a PIN that gates the actions in AC4 on any device.
  2. Given event creation (PD-083), then the supervisor PIN is set there (4–6 digits, PD-063 rules; admin and supervisor PINs also stay 4–6 digits, D-39, accepted residual risk) and must differ from the admin PIN. (D-37) Given an agent device right after pairing, then the supervisor types the supervisor PIN on it and the device stores a local Keystore-backed verifier. The PIN or its verifier never travels in a QR payload, batch, log or export.
  2b. (D-37) Given "Pair a device" on the admin, then it needs the Android screen lock to be set and the admin PIN.
  3. Given any PIN, then only a Keystore-backed verifier is stored, never the PIN. Wrong attempts lock with backoff; the counter is persisted and survives force-stop and restart (same test pattern as PD-038).
  4. Given each supervisor action — abandon event (PD-092), reset the manual-lookup lock (PD-091), revoke a device (PD-071), closure exception (PD-072), cancel/replace a draw result (PD-073) — then the agent or admin PIN alone is refused. One test per action.
  5. Given a correction, invalidation or exception, then a reason code from the closed list (PD-020 AC11) is logged with role and device code, never identity data.
  6. Given an agent device, then close, draw and hand-over do not exist (PD-082 AC5).
  7. (Admin-shell review H1, **PD-008 field-use precondition**) Given the admin device, then the admin lock follows PD-086 AC5b (cold start, fatal reset, background, leaving A01 via "Admin home"), and A01's agent PIN is refused as the admin PIN (ADR-0004 L13).
  8. (Admin-shell review H2) Given any supervisor action (AC4, PD-091, PD-092), then the supervisor PIN is verified by the native module right before that one action (ADR-0001 A4 §11.1: 30 s, single-call window); there is no multi-action "tools session". Given `locked` / `retryAfterSec` from the native verifier, then both are shown to the user. Given the app goes to background or the user leaves supervisor tools, then any pending authorization is dropped. QA verifies against the native module, not a JS fake (rn-dev is doing the UI on `feat/PD-082-admin-shell`). Test: two privileged actions in a row need two PIN entries; an action after 30 s is refused.
  9. (PakStore review, D-43; **gates the PakEvent/pairing merge and any field release**) Given the native store, then its auth stub is replaced by the real PakAuth, and while `pins_pending` is set, every store write other than setting the PINs is refused natively. Test: calling a native store write directly with `pins_pending` set persists nothing.
  10. (D-45) Given any device, then the agent PIN must differ from the supervisor PIN; a reused PIN is refused natively when set or changed. Given A01, then setting its first agent PIN needs an open admin or supervisor window (PD-070 AC8 pattern). (D-46) Order on A01: the agent types the new agent PIN twice, then the admin or supervisor enters their PIN last, then verify and `setPin` run back to back, so no window stays open while the agent types (same order as PD-091 AC2). Given a normal PIN set or change, then checking it against the other roles' PINs costs nothing on their attempt counters; only an actual reuse match counts as a wrong guess. Tests: agent PIN equal to the supervisor PIN is refused on an agent device and on A01; A01's first agent PIN without a window is refused; repeated PIN changes that match no other role leave the other roles' counters unchanged; one reuse match increments the counter.
- Follow-up (PakAuth review L3, lead-dev): supervisor windows are not bound to one action. Consider binding an action enum to the window when PakEvent lands.
- **Open item, AC8 (security review of the JS wiring, 2026-12-09, `feat/PD-063-wire-native`, D-46):** AC8 cannot be accepted on JS-fake evidence. QA must check it against the native module (instrumented test or a debug "native only" run): (a) two privileged actions in a row need two PIN entries; (b) an action more than 30 s after verify is refused; (c) going to background between verify and the action refuses the action. Possible once PakEvent exists (admin-mode step 5). Until then AC8 stays open. Same item on PD-091 AC4.
- Follow-up (same review, design / rn-dev, low): the admin PIN screen needs a distinct visual cue from the agent PIN screen, so an A01 agent does not burn admin attempts by mistake (AC3 counters).
- Follow-up (same review, android-native-dev, low): `setPin` returns no `retryAfterSec`, so the "PIN changes paused" message is generic. Add it to the native result (ADR-0001 A4) so the UI can show the wait like AC8.

### PD-084 — Admin: pair an agent device (screen)
- As an **admin**, I want to pair an agent phone in a few gestures with a code we both check, so that only phones I approve receive the event key.
- Ref: PLAN §6.2; ADR-0004 §5, §8; PD-078 AC3–AC5 (SR-H1); design screen 12. Status: **Draft** (Ready when ADR-0004 is Accepted). Owner: rn-dev (state UI) / android-native-dev (native QR views, protocol). Deps: PD-078, PD-070, PD-025.
- Design gap (for the owner/designer): screen 12 shows one admin QR. ADR-0004 + SR-H1 need three steps: the admin **scans the agent's join QR**, shows the pairing QR, then after both "codes match" taps shows the **third (W) QR**. Screen 12 must add the first and last step.
- AC
  1. Given "Pair a device" after admin PIN (PD-070), then the screen walks: scan join QR → show pairing QR → show the 6-digit code (LTR, grouped 3+3) with "Codes match — approve" and "Codes differ" → only after approval on **both** phones, show the W QR → "Paired as A0x". (ADR-0004 rev 2) The flow uses **4 QRs**: join, pairing, reveal, key. "Codes match" is enabled only 1.5 s after the code appears.
  1b. (ADR-0004 rev 2) Given a paired device, then it is shown "Ready" (fully paired) only once its agent PIN and supervisor PIN are set (PD-085 AC4); before that it is "Unconfirmed" (see PD-071 AC4).
  2. Given "Codes differ", Cancel, or the 120 s expiry, then the session aborts on the admin, W is never shown, no device code is consumed, and a new attempt restarts at the join QR (ADR-0004 §5.5).
  3. Given the pairing screens, then the event name and the admin-key fingerprint are shown (PD-078 AC3a). QRs are native views; JS receives only `state`, `code`, `deviceCode`, `error` (ADR-0004 §8).
  4. Given 10 active agent devices, then an 11th pairing is refused with a reason code (PLAN §6.2).
  5. Given the persona walkthrough (PD-078 AC3b), then gesture count and time to pair are recorded in `docs/qa/` (no PLAN §1 target; the QR scan time on a low-end phone is checked per ADR-0004 §5 QR size note).

### PD-085 — Agent: join an event (screen)
- As an **agent**, I want to join the event by scanning the admin phone, so that I can register and detect duplicates offline with the admin's rules.
- Ref: PLAN §6.2, §5.A.4; ADR-0004 §5; PD-078 AC3–AC4. Status: **Draft** (Ready when ADR-0004 is Accepted and lead-dev says how the rules reach the agent, see AC3). Owner: rn-dev / android-native-dev. Deps: PD-078, PD-082, PD-063, PD-070.
- AC
  1. Given "Join an event", then the agent shows its join QR, scans the pairing QR, shows event name, admin-key fingerprint and the 6-digit code, and waits for "Codes match" before scanning the W QR. (ADR-0004 rev 2) 4 QRs in all (join, pairing, reveal, key); "Codes match" is enabled only 1.5 s after the code appears.
  1b. (D-44, supersedes D-40's agent rule) Agent phones need Android 11+ like the admin phone: the app does not install below Android 11 (minSdk 30, PD-021 AC8), and no "lower Android version" path or notice exists. Given the device has no secure lock screen, then it stops with `E_DEVICE_NOT_SECURE` and tells the user to set one.
  2. Given a mismatch, expiry, a W QR from another session, or a QR in the wrong mode, then it shows the reason (`E_PAIR_*`) and imports nothing.
  3. Given pairing completes, then the agent holds the event rules (minimum age, cap, display, event date; expired cards are always refused, D-36) **signed by the admin** (in the pairing QR or the first index batch; lead-dev decides in ADR-0004). Test: an event created with minimum age 21 makes the agent refuse a fictitious 20-year-old.
  4. Given success, then the agent sets its agent PIN (PD-063) and the supervisor types the supervisor PIN on it (D-37), then reaches the Start screen showing the event name and its device code.

### PD-071 — Paired devices: list and revoke
- As an **admin**, I want to see every paired phone and revoke a lost one, so that a lost phone cannot add registrations after it was lost.
- Ref: PLAN §6.2, §6.4; ADR-0004 §7; PD-074 AC10. Status: **Draft**. Owner: rn-dev / android-native-dev. Deps: PD-078, PD-084, PD-074.
- AC
  1. Given the list, then each device shows code, status (active/revoked), last accepted sequence and last import time. No identity data.
  2. Given "Revoke", then it needs the supervisor PIN (PD-070) and a reason code, and records the device as revoked **at its last accepted sequence**. A later batch from that device is rejected as `revoked`; earlier operations stay (PD-074 AC10). The device is dropped from index recipients at once (ADR-0004 §6.2).
  3. Given a revoked code, then it is never reassigned. Re-pairing the same phone gives a new code. Note (ADR-0004 rev 2): 10 revocations exhaust A02–A11; whether a bigger range is needed is decided later (OQ-38).
  4. (ADR-0004 rev 2) Given an unconfirmed device (paired but not "Ready", PD-084 AC1b), then the admin can promote it, after comparing its fingerprint and entering the supervisor PIN, or discard it. A discarded code returns to the pool; a revoked code does not.

### PD-086 — Admin dashboard
- As an **admin**, I want one screen with counts per device and what to do next, so that I can run the event without guessing who is behind.
- Ref: PLAN §6.1, §6.3–6.4; D-5. Status: **Draft**. Owner: rn-dev. Deps: PD-083, PD-076, PD-071.
- AC
  1. Given the dashboard, then it shows per device: registrations accepted, last import time, last sequence, status; and totals: participants, cross-device duplicates found at import, refusals by reason code. Counts and ticket numbers only.
  2. Given a batch import (PD-076), then the counts update within 1 s of the result screen closing.
  3. Given "sync state", then V1 shows "last import" per device (file-based, D-5). Live LAN status is PD-077.
  4. Given the dashboard, then it offers: Pair device, Import batch, Send index to agents (PD-075), Register as A01 (opens the agent flow under the agent PIN, D-33), Close registration, Draw (enabled only after closure), Hand-over, Supervisor tools. No Live action in V1 (D-34).
  6. (D-33) Given a draw is locked or in progress, or a hand-over is open, then "Register as A01" is disabled. Test: it is disabled from snapshot lock until the hand-over screen is left.
  5. Given the app goes to background, then the dashboard is locked behind the admin PIN on return (PD-063 rules).
  5b. (Admin-shell security review H1, 2026-12-08, **PD-008 field-use precondition**) Given admin home or the create-event flow, then the admin PIN is required on: cold start; after a fatal reset (D-30 applies to the admin phone too); return from background; and leaving the A01 agent flow via "Admin home". Given A01's agent PIN (which differs from the admin PIN, ADR-0004 L13), then it never opens admin home. Tests: one per entry path, plus a fatal-reset test starting from an admin device state (lands on the admin PIN lock, never on admin home). (D-46, clarified 2026-12-09) Before any event exists there is no admin lock, because no admin PIN exists yet; `createEvent` is gated by the device credential (Android screen lock). Given the app goes to background during event creation, then the admin PIN is asked as soon as creation finishes, before admin home is shown. Test: background mid-creation, return, finish creation, land on the admin PIN lock.

### PD-091 — Supervisor tools (any device)
- As a **supervisor**, I want to clear a locked manual lookup and unlock a locked agent PIN on the spot, so that a queue does not stop while staying protected against lookup abuse.
- Ref: PLAN §5.B.5, §6.1; PD-038 (rate limit). Status: **Draft**. Owner: rn-dev. Deps: PD-070, PD-038. **Needed by the PD-008 preconditions** (the PD-038 lock needs a reset path).
- AC
  1. Given the manual-lookup lock (PD-038), then "Reset lookup lock" after the supervisor PIN resets the persisted counter. The audit stores time, device code and the count before reset, never a reference.
  2. Given a locked agent PIN, then the supervisor PIN unlocks it and the agent sets a new PIN (D-30 order is kept: a crash still lands on the PIN lock). (D-46, reworded 2026-12-09) Order: the agent types the new PIN twice, then the supervisor enters the supervisor PIN last, then verify and `setPin` run back to back. No supervisor window is open while the agent types. Test: with the native module, the supervisor window opens only after both agent entries, and a background or a 30 s wait at any step leaves the old PIN locked.
  3. Given the tools screen, then it also links to Abandon event (PD-092) and shows the supervisor contact (PD-083).
  4. (Admin-shell review H2) Given each tool action (reset lookup lock, unlock agent PIN), then the supervisor PIN is verified natively right before it, per PD-070 AC8 (single-call 30 s window, no tools session, `locked`/`retryAfterSec` shown, lock on background or leaving tools).
- **Open item, AC4 (security review of the JS wiring, 2026-12-09, D-46):** AC4 cannot be accepted on JS-fake evidence. Same native-module check as PD-070 AC8 open item (two actions need two PIN entries; an action after 30 s is refused; background between verify and action is refused), run on "Reset lookup lock" and "Unlock agent PIN". Possible once PakEvent exists (admin-mode step 5).

### PD-092 — Abandon event (moved from PD-078 AC9c)
- As a **supervisor**, I want to wipe an event from a phone when the admin phone is lost, so that keys and registrations do not linger on agent phones.
- Ref: ADR-0004 §9.2; D-18, D-25. Status: **Draft**. Owner: rn-dev / android-native-dev. Deps: PD-070, PD-078.
- AC
  1. (= PD-078 AC9c) Given an agent device, then "Abandon event" needs the supervisor PIN (agent PIN refused) and an EN/UR warning that unsent registrations will be lost; it deletes that event's keys, DB rows and pending export files. Test: afterwards no key, row or file for the event remains, and the device can join a new event.
  2. (D-37, **after Admin V1**) Given the admin device, then abandon needs the supervisor PIN plus typing the event name, and applies the same crypto-shredding as AC1. In Admin V1 the admin device has no abandon action.
  3. (Admin-shell review H2) Given "Abandon event", then the supervisor PIN is verified natively right before the wipe, per PD-070 AC8.
  4. (Admin-shell review, native validation) Given an abandon call on an admin-mode device in V1 (D-37), then the native PakStore refuses it itself, whatever JS sends. Test: calling the native method directly on an admin device state is rejected and nothing is deleted.

### PD-093 — Agent: "Finish event on this phone" (+ 7-day auto-erase)
- As a **supervisor**, I want each agent phone to erase the event once its data is safely with the admin, or automatically a week after the event, so that keys and registrations never linger on agent phones.
- Ref: PLAN §7 (Continuité, purge); ADR-0004 rev 2; D-38. Status: **Draft**. Owner: rn-dev / android-native-dev (key deletion). Deps: PD-075 (final batch), PD-076, PD-070, PD-092 (same crypto-shredding). In Admin V1.
- AC
  1. Given the agent has used "Send final batch" and the admin has confirmed receipt (mechanism per ADR-0004 rev 2), when "Finish event on this phone" is used with the supervisor PIN, then the event keys, DB rows and pending export files are deleted. Agent PIN alone is refused. Before the admin's confirmation, the action is unavailable.
  2. (D-38) Given "Finish event" was not used, then 7 days after the event date the agent phone erases the event keys and DB automatically, at the next app start or resume after that point. Test: with the clock moved past event date + 7 days, the next start leaves no key, row or file for the event.
  3. Given either path, then afterwards the device can join a new event, and the log holds a reason code only (PD-020 gate zero hits).

### PD-094 — Supply chain: dependency locking and verification (M10)
- As a **participant**, I want every native library in the field build pinned and verified, so that a swapped or added dependency cannot ship unnoticed.
- Ref: PLAN §7 (audit des dépendances natives); security review M10. Status: **Draft**. Owner: lead-dev (review: security-reviewer). Deps: PD-022. **Must be Done before any new native dependency ships** (ML Kit, OpenCV, Tesseract, QR).
- AC
  1. Given the Gradle build, then dependency locking is on for the field configurations, and a changed resolution fails the build.
  2. Given `gradle/verification-metadata.xml`, then every field artifact has a checksum (and signature where published); a mismatch fails the build.
  3. Given the field graph, then the PD-022 exact allowlist applies; a seeded unknown artifact fails (self-test).

### PD-072 — Merge and closure
- As an **admin**, I want to close registration only when every device's final batch is in, so that the draw runs on the full, deduplicated list.
- Ref: PLAN §6.4, §6.7. Status: **Draft**. Owner: rn-dev (domain + screens). Deps: PD-074, PD-075, PD-076, PD-070. Cross-device rule: D-37. Transfer path before LAN: D-35 (encrypted batch files, handed over offline, "Send final batch" per agent).
- AC
  1. Given imports, then one canonical ID maps to one participant (same HMAC reference). (D-37) Given a cross-device duplicate, then the ticket already in the admin's merged set stays, the later one is voided, the supervisor may swap them with a reason code, and both ticket numbers appear in the closure report with reason `duplicate_cross_device`.
  2. Given "Close registration", then the closure report lists, per device, last accepted sequence, missing sequences and whether a final batch was received (agent action "Finish and send final batch", PD-075). Missing items block closure unless a supervisor exception with a reason code is recorded (PD-070).
  3. Given closure, then late batches are rejected (PD-074 AC3), the next admin index carries `closed = true`, and an agent importing it stops registering.
  4. Given the closure report, then it holds counts, device codes, ticket numbers and reason codes only; the PD-020 scanner reports zero hits.
  5. [PILOT] Gate (file-based, replaces the §6.7 router): Android to Android via share sheet, replay by file, revoked device, two divergent records, absent agent, a duplicate registered on two devices at the same time, and a merge of 2,000 registrations from 10 devices.

### PD-073 — Draw from a locked snapshot
- As a **participant**, I want the draw to be provably fixed before it starts and random, so that I can trust the result.
- Ref: PLAN §6.5, §7 (Tirage vérifiable). Status: **Draft**. Owner: rn-dev (domain) / android-native-dev (`SecureRandom`). Deps: PD-072, PD-070.
- AC
  1. Given the admin enters prizes (label, quantity, order) after closure, then "Lock" builds a snapshot of eligible tickets, rules and prizes, and shows its SHA-256 hash (format in an ADR) on the admin screen **before** the first draw (Live is not in V1, D-34).
  2. Given a draw, then the source is `SecureRandom`, the per-person cap and each prize's stock are respected, and the result is persisted before it is displayed. Test: a kill between persist and display shows the same result after restart; a kill before persist re-draws nothing twice.
  3. Given "Cancel/replace a result", then it needs the supervisor PIN and a reason code; the cancelled ticket and reason stay in the log.
  4. Given the snapshot, then it holds no ID, name or full date; references stay internal and are never shown.
  5. CI: with a seeded RNG (test only), the draw honours cap and stock over 10,000 runs. The independent witness recomputing the hash is PD-080.
  6. (D-34) Given a draw result in V1, then it is shown on the admin phone itself: prize and winning ticket number, ticket numbers only, even when the event opted into names. `FLAG_SECURE` stays set. The public trace is the paper closure record (PD-089).

### PD-087 — Live screen (public display)
- As a **participant** in the crowd, I want to see the hash and the winning ticket numbers on a big screen, so that I know whether I won without anyone's data being shown.
- Ref: PLAN §6.6, §1 (Affichage public); PD-025 AC3; PD-017 security review. Status: **Draft, Later (out of Admin V1, D-34)**. Live runs on a **separate device**, so it waits for PD-077 (LAN sync, blocked by OQ-2) or another data path that a separate device can use; that path needs its own decision. Owner: rn-dev / android-native-dev (FLAG_SECURE toggle). Deps: PD-073, PD-025, PD-077. AC3–AC4 below were written for the admin phone; they are re-checked against the separate device when this story is refined.
- AC
  1. Given Live, then it shows the event name, the snapshot hash (before the first draw), the current prize and the winning ticket numbers, large, LTR digits, EN/UR labels.
  2. Given the event default, then only ticket numbers appear. Names (or relation wording) appear only if the event opted in (PD-083 AC2) and only values confirmed under PD-037 item 5 or captured at hand-over (P-2). Never an internal id, reference, suffix, birth year or date.
  3. Given Live, then it is the only screen that clears `FLAG_SECURE`, and the flag is restored on leave. Test: leaving Live restores the flag on the next screen.
  4. Given Live is mirrored, then leaving it needs the admin PIN, so the public never sees another screen.

### PD-088 — Prize hand-over (rescan + photo check)
- As an **admin**, I want to hand a prize only to the person whose card matches the winning ticket, so that a ticket stub alone cannot claim a prize.
- Ref: PLAN §6.5, §7; D-28; P-2 (awaiting owner). Status: **Draft**. Owner: rn-dev / android-native-dev (scanner on the admin device). Deps: PD-073, PD-019, PD-033/PD-034 (or PD-038 manual entry).
- AC
  1. Given a winning ticket, when the admin rescans the winner's card (or uses manual entry, counted in the PD-038 rate limit), then the app answers only "matches this ticket" or "does not match this ticket". It never reveals whether the card is registered under another ticket.
  2. Given a match, then the admin must tick "Winner present and matches the card photo" (EN/UR, D-28) before the hand-over is recorded (ticket, prize, time). Wording never says the card is authenticated.
  3. Given a reference or photo mismatch, then a refusal with a reason code is recorded; a replacement draw follows PD-073 AC3.
  4. Given the event opted into names and P-2 is confirmed, then the public name is entered here, after the match. In V1 it reaches no public output (D-34); it becomes eligible for Live once PD-087 exists.
  6. (D-34) Given V1, then hand-over runs on the admin phone with no Live dependency.
  5. Claim deadline: not implemented until OQ-3 (délai de réclamation) is answered.

### PD-089 — Paper closure record (D-24, moved out of PD-073)
- As a **supervisor**, I want the hash and winning ticket numbers on paper, so that the draw can still be checked if the admin phone is lost.
- Ref: ADR-0004 §9.4; D-18, D-24. Status: **Draft**. Owner: rn-dev. Deps: PD-073.
- AC
  1. Given a completed draw, then a record screen shows event name, date, snapshot hash, the winning ticket number per prize and cancellations (ticket + reason code), with "Copy" as plain text.
  2. Given the record, then it holds no name, ID, reference or birth date; the PD-020 scanner on its text reports zero hits.

### PD-090 — Admin exports (results and closure report)
- As an **admin**, I want to share the results and the closure report as files, so that the organizer keeps a record without any identity data.
- Ref: PLAN §1 (Affichage public: même règle pour l'export), §6.4, §7. Status: **Draft** (Later, after Admin V1). Owner: rn-dev. Deps: PD-072, PD-073, PD-075 (share path).
- AC
  1. Given the public results export, then it applies the Live rules (PD-087 AC2). Given the closure report export, then it holds counts, device codes, ticket numbers and reason codes only.
  2. Given any admin export other than the agent index (PD-075), then it holds no HMAC reference (membership oracle, ADR-0001 A2).
  3. Given each export, then the PD-020 scanner reports zero hits and the file name holds no event name, person data or date.

### Admin V1 slice (PO proposal, awaiting owner)
Smallest end-to-end event: create → pair → register → export/import → close → draw → hand over. Order:
1. Preconditions already listed under PD-008 (PD-025, PD-063, PD-019 persisted, PD-038, PD-020 AC23–24) plus PD-061 and **ADR-0004 Accepted** (SR-H1).
2. PD-082 mode choice → PD-083 create event (+ PD-078 AC2 keys) → PD-070 roles/PINs → PD-091 supervisor tools.
3. PD-078 protocol → PD-084 admin pair → PD-085 agent join → PD-071 list/revoke.
4. PD-074 format → PD-075 agent export (incl. final batch) → PD-076 admin import → PD-086 dashboard.
5. PD-072 closure → PD-073 draw (result on the admin phone, D-34) → PD-088 hand-over → PD-089 paper record (the public trace in V1) → PD-093 finish event / 7-day erase → PD-092 abandon (agent side).
- Cross-cutting before any new native dependency ships: PD-094 (M10), and PD-022 AC6 (D-41 graph done; D-42 waiver runtime evidence in `docs/qa/` still open).
- Before PakEvent/pairing merges or any field release (D-43): PD-070 AC9 (real PakAuth, `pins_pending`), one process-wide store repository (step 5), PD-021 AC7 (arm-only ABIs).
- After Admin V1: admin → agent index rebroadcast (PD-075 second half; until then cross-device duplicates are caught at import and closure, D-5), PD-090 exports, admin-side abandon (PD-092 AC2, D-37), PD-077 LAN sync, then PD-087 Live on a separate device (D-34), PD-080/PD-081.
- Status: **accepted by the owner** (D-32…D-37, 2026-12-08), with Live removed from V1.
- PD-008 dependency: its listed preconditions pull in **PD-070**, **PD-091** (reset path for the PD-038 lock) and, for a persisted registry with a real `K_ref`, **PD-082 + PD-083 + PD-061** (admin) or **PD-085** (agent). Any APK that contains pairing also needs **ADR-0004 Accepted** and PD-078 AC3–AC5 Done.

## Epic V1 — Field validation (Later, Draft)
- **PD-080** Data minimization audit, an independent witness recomputing the draw hash, encrypted backup restore (agent devices only, and only while the admin phone still exists, D-18), device loss (losing the admin phone = event data loss: the test asserts that no restore path exists, D-18; PO note against PLAN §7 "Continuité", which asks for backup restore and device loss without this limit), purge at end of retention, R8/signature check/root warning, native dependency audit. §7. Needs OQ-5. Review additions: (H1) the signature check pins the SHA-256 of the field certificate (owner-held key, D-12/PD-008); (L4) R8 enabled on the field build with keep rules verified by the full test suite; (L1) purge is crypto-shredding: deleting all event keys (P-1) makes every DB row and every batch copy left in third-party apps unreadable.
- **PD-081** Dress rehearsal (varied devices, indoor/outdoor light, no Internet), bilingual agent/admin manual, incident procedure, signed APKs (custody procedure = D-12: the owner generates the field key once on their own machine with `keytool`, types the passwords themselves, keeps it in gitignored `signing/` with `signing/keystore.properties` plus an offline backup, never in repo or CI; implemented by PD-008, which is pulled ahead of PD-081 because it gates any real card, PD-008 AC5; PD-081 documents the procedure in the operator manual, including backup and loss of the key), replay of this backlog's acceptance criteria (T01–T26 do not exist, D-4) + the §7 additions, legal authorization. [PILOT]. §7. Needs OQ-3 (legal confirmation).

---

## Decisions
- **D-1 (2026-12-07)** Fresh build: the PWA, Android pilot, `SPECIFICATION.md`, `DATA_MODEL.md`, `ROADMAP.md` and `mobile/README.md` cited in PLAN §2 are absent from the repo (confirmed by D-4). Sprint 0 rebuilds the foundation. Sprint 1 is domain-first because PLAN §9 steps 1–4 need a native scanner that does not exist yet. §9 order resumes in Next (PD-030 onward).
- **D-2** Criteria marked [PILOT] are never accepted from CI evidence alone.
- **D-3** Internal CI budgets (PD-016 AC5, PD-019 AC4) are engineering proxies, not PLAN §1 targets. The PLAN targets are measured on the pilot phones.
- **D-4 (2026-12-07, owner, closes OQ-1)** The PWA, Android pilot and spec docs were a junior proof of concept and are not viable. Fresh build, no legacy code or docs to reuse. **PLAN §2 "Situation actuelle" is obsolete**: its "confirmed results" are not evidence for any story, and its links (`mobile/README.md`, `ROADMAP.md`) point to nothing. T01–T26 do not exist. PD-081 replays this backlog's acceptance criteria instead. The rest of PLAN stays the source of truth.
- **D-5 (2026-12-07, owner, narrows OQ-2)** LAN sync is postponed. Devices exchange **encrypted, signed batch files** through any channel (WhatsApp, email, USB, Bluetooth, share sheet): export by `ACTION_SEND`, import by "open with"/file picker, with the §6.4 validation. Our app needs no `INTERNET` permission for this. Files are end-to-end encrypted and authenticated with event keys from QR pairing. They carry pseudonymized data only, and their file names reveal no personal data. LAN sync and LAN-served Live become PD-077 (Later, blocked by OQ-2). PO call: export/import is now the only multi-device path, so its pure format + validator (PD-074) moves into Next, where it is CI-testable and fixes early what may leave a device. Export/import UI (PD-075/076) leads the V0.4 order. The Sprint 1 goal is unchanged. Consequence: cross-device duplicates are detected at import time, or after the admin index is redistributed, not "in a few seconds" as in §6.3.
- **D-6 (2026-12-07, owner, partial on OQ-3)** Age of majority = **16, provisional**: a per-event setting that defaults to 16, with legal confirmation still open. **Proposed** (not confirmed) defaults: the reference date is the event day, and a 29 Feb birthday reaches the age on 1 Mar in non-leap years (`leapDayRule = mar1`). Note: with N = 16 the leap-day rule almost never applies (16 is a multiple of 4). It matters if an event sets another age, e.g. 18.
- **D-7 (2026-12-07, owner, closes OQ-11)** Fictitious test IDs use the prefix `99999-`.
- **D-8 (2026-12-07, PO)** Security review Sprint 0 (`docs/security/review-sprint0.md`) triaged: H1 → PD-008 (Now, first); M1/M2/M4 → PD-021/022/023 (Now); M3 → PD-025 (Next, before PD-033); H3 → PD-024 (Next, gates PD-061/071/074); H2 → PD-061; M5 → PD-074/076; L1–L5 → PD-038/075/080/023. PD-020 gains AC6 and PD-007 gains AC4 (both were Ready; the additions are testable, so they stay Ready).
- **D-9 (2026-12-07, owner decision A, commit 77b5ee5)** Canonical ID and card-date normalization are **Kotlin only** (`scanner-core`). There is no JS reference implementation. JS dedup (PD-019) passes the raw input to the injected native HMAC provider. The golden vectors stay in `packages/domain/test-vectors/` as the executable spec that Kotlin runs. Updated: PD-011, PD-013, PD-019 AC1, Now notes. Follow-up for lead-dev: ADR-0001 and the `CLAUDE.md` Conventions line ("normalization reference" in `packages/domain`) still describe a JS reference; `CLAUDE.md` changes need the owner.
- **D-10 (2026-12-07, owner local test)** Desktop Tesseract `eng` on the owner's real card photos, cropped by hand, with the parsers of branch `feat/sprint1-android`. Only pass/fail and keyed fingerprints were printed; **no value was recorded, and none appears in this backlog.** Finding 1: on one card's back, a single read returned a wrong 13-digit ID as an unambiguous `Found` while other reads of the same card agreed → PD-026. Finding 2: one stray character on MRZ line 1 (31 chars) meant the TD1 MRZ was never located → PD-027. The 14 public NADRA specimen sides at hand are ~290 px thumbnails (ID 4/28, MRZ 0/5) → PD-028.
- **D-11 (2026-12-07, owner)** Pulled into Now: PD-003 (already there, now prioritized after PD-008), PD-030 and PD-032, so the owner can bench real cards on their own phone with only aggregates leaving the device. PD-008 AC5 stays in force; how the debug-variant bench squares with it is OQ-21 (resolved by D-13). PD-020 reopened on review blockers (see story).
- **D-12 (2026-12-07, owner, closes OQ-20)** Field signing key custody: the owner generates the real field key **once, on their own machine, with `keytool`**, and types the passwords; passwords never pass through an agent. Keystore in `signing/` (gitignored) with a gitignored `signing/keystore.properties`; the owner keeps an offline backup. Never in the repo or CI; a CI check fails if any keystore or signing file is tracked. Implemented by PD-008 (In progress, lead-dev; AC5–AC8). PD-081's custody procedure is this. PD-080 pins this certificate.
- **D-13 (2026-12-07, owner, closes OQ-21)** Real-card benching uses a **debug-only frame source that replays a video file** (the owner filming themselves scanning their card) into the scanner on the **emulator**, instead of the camera. The video is real card data at rest: it stays in gitignored `specimens-private/` on the owner's laptop, never committed or copied. The frame source is absent from the field build, with a CI check → PD-029 (Now). **Owner exception to PD-008 AC5:** a manual test of the debug build on the owner's own phone, with only the owner's own card, is allowed. Scope: that device and that card only. Updated: PD-008 AC5, PD-032 status and AC9.
- **D-14 (2026-12-07, owner, closes OQ-22)** No cloud API for ground truth: the owner had suggested a Gemini key and accepted the recommendation not to use one. Real ID cards, including a third party's, are never uploaded to any external service. Ground truth = (1) the MRZ where it exists and all check digits pass (ID and DOB); (2) otherwise a ground-truth file the owner writes by hand in gitignored `specimens-private/`, read only on the laptop or emulator, compared in memory, with only aggregates exported. Photos from phone storage: no. Real cards enter only by video replay on the emulator (D-13); **no gallery or media access in any build**. Updated: PD-032 AC8, PD-029 AC5.
- **D-15 (2026-12-07, owner)** Fatal JS errors in the field build **reset to the registration start screen** (option a), not an app restart (option b). The in-progress registration is discarded, a neutral notice is shown, a loop guard shows a static error screen after more than 3 fatal errors in 60 s, and only `errorCode` is logged. Added to PD-020 as AC19–AC22 because rn-dev builds it in the same global handler (PD-020 rework).
- **D-16 (2026-12-07, owner, resolves OQ-16; replaces P-1's pairing scheme)** Event keys and pairing → PD-078, ADR-0004 (lead-dev, in progress). Admin and agent modes. The admin device creates the event and generates the event encryption key pair; the private key stays on the admin device, in the Keystore. The admin shows a short-lived pairing QR on a `FLAG_SECURE` screen, ideally with a one-time code. The QR carries event ID, admin public key and the per-event HMAC key; agents need the HMAC key for offline dedup, and the owner accepts this because the HMAC cannot be reversed (PO note: review H2 found that a leaked HMAC key makes references brute-forceable over the ID space, OQ-19; ADR-0004 must address this, PD-078 AC8). Each agent generates its own signing key, encrypts records to the admin public key and signs them; the admin rejects records from unpaired devices. Consequences: PD-024 folds into PD-078 once ADR-0004 is accepted; PD-061 and PD-071 now depend on PD-078; P-1 is superseded where it differs (ECDH + SAS transport, symmetric K_enc), and its other items (separate DB key, admin signing key, purge deletes all keys) stand unless ADR-0004 says otherwise. Note for the owner: the `CLAUDE.md` invariant "key in Android Keystore, never exported" no longer matches (OQ-25). Open: admin key recovery (OQ-23).
- **D-17 (2026-12-07, PO, field-agent persona finding F-1)** If the app crashes right after Confirm, the reset start screen cannot tell the agent whether the registration was saved. A rescan may then show a duplicate alert that looks like cheating to the participant, or the agent may wrongly think it was saved. Triaged: atomic commit and last-Confirm outcome on the start screen (ticket number only, from persisted business state) → PD-037 F-1a/F-1b; "already registered just now" wording → PD-036 F-1c; supervisor contact on the locked fatal screen → PD-020 AC21 (F-1d). The PD-020 AC20/AC21 wording and Urdu text were already updated by rn-dev per the persona. PD-020 is not blocked by PD-037: the outcome line lands with PD-037.
- **D-18 (2026-12-07, owner, closes OQ-23)** No admin key recovery. If the admin phone is lost, the event's encrypted data is lost; the owner accepts this. No second admin device, no passphrase-protected export: the event private key never leaves the admin device. PD-078 updated, with AC9b: a bilingual EN/UR warning at event creation that losing this phone loses the event data. PD-080 "device loss" tests this outcome (the admin-device loss case ends in data loss, not restore). **Follow-up (owner, option a):** PD-080's encrypted-backup restore test covers agent devices only, and only while the admin phone still exists; for a lost admin phone the test asserts that no restore path exists. This narrows PLAN §7 "Continuité" (noted on PD-080).
- **D-19 (2026-12-07, owner, closes OQ-24)** The replay video reaches the emulator through a **host-side virtual webcam** (e.g. `v4l2loopback` + `ffmpeg` on the laptop), and the emulator starts with that webcam as its back camera. The file never enters the emulator, and the app scans through its real CameraX path. PD-029 is rescoped to a documented host-side procedure and script: no in-app frame source, so nothing debug-only to keep out of the field build. The ground-truth file (D-14) stays on the laptop. Consequences: real-card runs now need PD-033 (CameraX) and PD-025 (`FLAG_SECURE`), both in Next. For cards without an MRZ, a laptop-side comparison conflicts with the aggregates-only rule → OQ-26.
- **D-20 (2026-12-07, owner, closes OQ-25)** The owner approved the `CLAUDE.md` invariant change (made by the coordinator). It now says the HMAC key leaves the admin device only through the pairing QR, and is stored Keystore-wrapped on each device (ADR-0004). PD-061 and PD-078 already match. P-1's proposed invariant text is superseded.
- **D-21 (2026-12-07, owner via lead-dev, PD-008)** The tracked `mobile/android/app/debug.keystore` is being removed from the repo (lead-dev). The signing-files check bans every key file, with no exception. PD-008 AC7 updated.
- **D-22 (2026-12-07, owner, closes OQ-26, option c)** Ground truth for cards without an MRZ: the laptop computes keyed fingerprints of the ground-truth values with a random key per run. Only those fingerprints and the key enter the emulator; the bench fingerprints its extracted values with the same key and compares in memory; only aggregates are exported, so PD-030 AC3 and PD-032 AC4 hold. The raw ground-truth file never enters the emulator. The key is discarded after the run, and the fingerprints are deleted from the emulator at the end of the run. **Accepted residual risk:** whoever holds both the fingerprints and the key can brute-force the ID space and recover the values; the owner accepts this for a debug bench on the owner's laptop only. Updated: PD-029 AC7 and new AC8 (no fingerprint or key file left; format holds no raw value), PD-032 AC8.
- **D-23 (2026-12-07, owner)** Sequencing: PD-025 and PD-033 stay in Next. Real-card bench runs happen next sprint. Synthetic benching (PD-030/PD-032 on the synthetic corpus) proceeds this sprint. Sprint text and Now notes updated.
- **D-24 (2026-12-07, owner, ADR-0004 §9 item 4)** Optional paper closure record: at event closure the admin can print or write down the snapshot hash and the winning ticket numbers only (no names, IDs or dates), so the draw can be verified later even if the admin phone is lost. Added to PD-073 (draw, snapshot hash). Same review also updated: PD-008 AC2 marker wording and a local-evidence note (CI android job is the evidence); PD-078 AC3 (two-scan pairing with a 6-digit confirmation code), AC3b (persona walkthrough), AC9c (agent-side "abandon event" purge when the admin phone is lost).
- **D-25 (2026-12-07, owner)** "Abandon event" (PD-078 AC9c) requires the **supervisor PIN**, not the agent PIN, because it destroys data and one agent must not be able to do it alone. PIN rules: PD-063 (agent PIN) and PD-070 (supervisor role).
- **D-26 (2026-12-07, PO, security pre-merge review: passed, no blockers to merge)** Follow-ups filed: **SR-H1** → PD-078 AC3/AC4/AC8b (W only in a third QR after two-sided code confirmation; blocks ADR-0004 → Accepted). **SR-H2** → PD-020 AC23–AC24 (field ReactHost + native uncaught handlers, instrumented 5-path test); blocks any real-card use, added to PD-008 preconditions. **M1, M2** → PD-008 AC9–AC10. **M3** → PD-020 AC25. **M4** → PD-027 AC8–AC10, PD-032 AC8. **M5** → PD-026 AC7 (PD-034 measures it). **M6** done-on-merge by the coordinator: the shared golden vectors are required unconditionally in CI and the local copies are deleted (PD-011 AC6, PD-013 AC5). **M7** → PD-078 AC3a. Lows → PD-020 AC26, PD-007 AC5, PD-078 AC8b; PD-074 AC2 wording fixed. New owner question OQ-27.
- **D-27 (2026-12-08, owner)** **An MRZ alone may propose, never confirm.** Context: QA found that an exactly located TD1 MRZ, with all check digits passing, can still be wrong when an insert and a delete land on the same line and the check digits collide. That happened in 6 wrong IDs and 1 wrong DOB out of 29,664 synthetic double-edit cases, an ICAO TD1 limit. The owner rejected two alternatives: "never trust an MRZ alone" (too slow for NICOPs with an unreadable front) and "keep as is". Consequences:
  - PD-015 AC6: exact MRZ fields are `proposed`; `confirmed` needs a second agreeing source.
  - PD-026 AC2 is unchanged: three exact MRZ frames give `proposed`, and the agent confirms per AC7.
  - PD-034 owns cross-source fusion for the DOB and other fields.
  - PD-027 AC10 and PD-032 AC8 carry a residual-rate note; lead-dev decides on the owner-typed agreement.
  - Refines PLAN §4.C.3: a valid MRZ confirms only together with a second agreeing source. PLAN.md is not edited; the coordinator asks the owner whether to update it.
- **D-28 (2026-12-08, owner)** The event accepts only people physically present, with only one participation per ID. At registration, the agent visually compares the card photo with the person. This is a manual human check, never automated face recognition: no biometric processing, and no image is stored or sent. It is consistent with the no-images-over-the-bridge and no-PII-at-rest invariants, and OCR still never authenticates the card. Consequences:
  - PD-037 item 6 adds a required presence/photo tick and a refusal with a reason code only.
  - PD-073 adds the same check at prize hand-over, after the P-2 rescan.
  - PD-060 sets the per-person cap default to 1.
  - OQ-4 is partly resolved; the expired-card rule stays open (closed later by D-36).
- **D-29 (2026-12-08, owner)** The default age of majority is **18**. This supersedes D-6's provisional 16. It stays a per-event setting (admin "Minimum age"). PD-018 AC3 is updated and OQ-3 is partly answered. Legal confirmation and the reference-date and leap-day defaults stay open.
- **D-30 (2026-12-08, owner)** After a fatal reset, the app returns to the PIN lock first; after unlock, the Start screen shows the reset banner. A crash never bypasses the lock. The banner text is the approved design's, "Something went wrong. The current registration was not saved. Please scan again." (EN/UR, Urdu draft), shown in the active language only. It replaces the persona-reviewed "The app restarted…" banner text. Amends PD-020 AC19–AC20.

- **D-31 (2026-12-08, PO)** Admin mode planned as Epic V0.4-A. New stories PD-082 (mode choice), PD-083 (create event), PD-084 (admin pair screen), PD-085 (agent join), PD-086 (dashboard), PD-087 (Live), PD-088 (hand-over), PD-089 (paper record), PD-090 (exports), PD-091 (supervisor tools), PD-092 (abandon). PD-070/071/072/073 rewritten as full stories; PD-073 split into PD-073 (draw), PD-087, PD-088, PD-089. PD-078 keeps keys and protocol; its AC1 detail goes to PD-082, its UI to PD-084/085, AC9c to PD-092. Admin V1 slice proposed, awaiting owner. Design gap filed on PD-084 (screen 12 lacks the join-QR scan and the W QR steps). New questions OQ-30…OQ-37; OQ-4 gets a PO recommendation.
- **D-32 (2026-12-08, owner)** One app, two modes: the **first device, the one that creates the event, is the admin** (device A01); every other device joins by pairing as an agent (PD-082, PD-083, ADR-0004). This was mislabelled "OQ-20" in conversation; OQ-20 is the signing-key question closed by D-12.
- **D-33 (2026-12-08, owner, closes OQ-36)** The admin phone registers participants as A01, switching to the agent flow under the agent PIN, never during the draw or hand-over. PD-086 AC4, AC6.
- **D-34 (2026-12-08, owner, closes OQ-30)** Live runs on a **separate device, later**, not on the admin phone through HDMI. PD-087 leaves Admin V1 and waits for PD-077 (or another data path the separate device can use). In V1 the draw result is shown on the admin phone itself, ticket numbers only (PD-073 AC6), and the paper closure record (PD-089) is the public trace. No `FLAG_SECURE` exception in V1 (PD-025 AC3 applies only once PD-087 exists). PD-073 AC1, PD-086 AC4, PD-088 AC4/AC6 updated.
- **D-35 (2026-12-08, owner, closes OQ-37)** Before LAN sync, registrations reach the admin as encrypted batch files (D-5), handed over offline (Quick Share, Bluetooth or USB), with a "Send final batch" per agent before closure (PD-072, PD-075, PD-076). The draw does not wait for PD-077.
- **D-36 (2026-12-08, owner, closes OQ-4)** **Expired cards are always refused**, with no per-event setting. The "Accept expired cards" control is removed from PD-083 and from design screen 11. Interim rule kept: an uncertain or missing expiry goes to the agent to check, never an automatic refusal on an OCR guess and never a silent pass (PD-037 follow-up, PD-060). OQ-4 is fully closed: cap 1 (D-28), expired always refused.
- **D-37 (2026-12-08, owner, accepts PO defaults)** OQ-31: admin A01, agents A02–A11 (fix design screen 12 text). OQ-32: the supervisor types the supervisor PIN on each agent after pairing, never in a QR (PD-070 AC2, PD-085 AC4). OQ-33: rules are locked after the first pairing or registration (PD-083 AC5). OQ-35: the ticket already in the admin's merged set wins (PD-072 AC1). OQ-34: admin-side abandon after V1, with the supervisor PIN plus typing the event name (PD-092 AC2). Pairing authorization: the Android screen lock plus the admin PIN (PD-070 AC2b).
- **D-38 (2026-12-08, owner, after the admin-mode ADR security review)** Agent phones erase the event keys (and DB) **automatically 7 days after the event date** if "Finish event" was not used. New story PD-093 ("Finish event on this phone", supervisor PIN, after the final batch and the admin's confirmation; plus the 7-day sweep).
- **D-39 (2026-12-08, owner)** Admin and supervisor PINs stay **4–6 digits**, like agent PINs. Security recommended 6 digits; the owner declined. **Accepted residual risk:** shorter PINs are easier to guess on a stolen unlocked phone; mitigated by persisted lockout with backoff (PD-070 AC3) and the mandatory screen lock.
- **D-40 (2026-12-08, owner)** The **admin phone requires Android 11+ with a hardware-backed Keystore**, subject to the pilot phone list (OQ-12). Agent phones keep Android 7+, with a "reduced protection" notice on Android 7–8. PD-083 AC3b, PD-085 AC1b. **Agent part superseded by D-44** (every phone Android 11+).
- **D-41 (2026-12-08, owner)** ML Kit's usage-reporting component (datatransport) is **kept and allow-listed**, not stripped. It stores local usage counts only, never identity data. PD-022 AC2 amended. android-native-dev produces the real ML Kit graph early (PD-022 AC6); ML Kit text recognition cannot ship until the exclude or waiver is reviewed. Also filed from ADR-0004 rev 2 (Proposed, security-reviewed): 4-QR pairing with a 1.5 s "Codes match" delay and "Ready" only after both PINs are set (PD-084 AC1/AC1b, PD-085 AC1); unconfirmed-device promote/discard and code exhaustion (PD-071 AC3–AC4, OQ-38); screen-lock warning (PD-083 AC3); M10 supply chain → PD-094.
- **D-42 (2026-12-08, security-reviewer, PakStore review)** **ML Kit waiver accepted**, exact-coordinate and version-pinned: the "thin" `play-services-mlkit-*` artifacts, the `firebase-*` artifacts and the datatransport `transport-*` artifacts. Bundled ML Kit requires them, and its public API classes live there. Valid only under the pinned roots text-recognition 16.0.1 and barcode-scanning 17.3.0, and only with runtime evidence in `docs/qa/`: no `com.google.mlkit.vision.DEPENDENCIES` meta-data; no `ModuleInstall` / `OptionalModuleApi` / model-downloader use; a bundled-path proof on two devices with Play Services and network (one with the GMS OCR module, one without) showing no module or model download; no socket opened by the field build; the datatransport events DB holds no image or text content. Telemetry stays allow-listed (D-41, not reopened). Optional for lead-dev: ZXing-core for pairing QR instead of barcode-scanning drops one waived subtree. PD-022 AC1, AC2, AC6, AC7.
- **D-43 (2026-12-08, security-reviewer, PakStore review, branch `feat/PD-019-pakstore`, admin-mode step 3)** (1) **Relation and gender are not stored in V1.** They are outside the ADR-0005 §7 at-rest allowlist, and gender is a quasi-identifier. The agent confirms them on screen only. They can return only through an ADR-0005 §7 amendment plus a V2 migration. Supersedes the agent-UI review note ("stored after confirmation at PD-019"). PD-019 AC6, PD-037 item 5 and follow-up. (2) Before PakEvent/pairing merges or any field release: the real PakAuth replaces the store's auth stub with `pins_pending` enforced (PD-070 AC9), and one process-wide store repository is shared by every native module (step 5). (3) Release item: the field APK ships only `armeabi-v7a` and `arm64-v8a`, with a CI check failing on `lib/x86*` (PD-021 AC7). (4) For lead-dev, ADR-0001 A4 amendment (low): `E_EVENT_CLOSED` instead of `E_INVALID_ARGUMENT` for writes to a closed event; `E_EVENT_FINISHING` lands with D-38 (PD-093); the JS domain's supervisor contact limit goes from 80 to native's 40 characters; manual-lookup limit proposed at 3 per 60 minutes, locked until a supervisor reset (PD-038, PD-091), to be confirmed or adjusted by lead-dev (OQ-39).
- **D-44 (2026-12-09, owner, supersedes D-40's agent rule)** **Every PakDraw phone, admin and agent, needs Android 11+ (minSdk 30).** Reason (PakAuth security review L4): on Android 7–8 the Keystore cannot require the phone to be unlocked, so PIN and DB keys stay usable on a locked phone. Consequences: no "reduced protection" notice and no Android 7–9 path anywhere; the admin's hardware-Keystore requirement stays (PD-083 AC3b). OQ-12's pilot-phone list check now means "pilot phones must run Android 11+". PD-083 AC3b, PD-085 AC1b, PD-061 AC3, PD-078 AC8b, new PD-021 AC8 (CI check on `minSdkVersion`). For lead-dev: ADR-0004 §4.2, §4.3 and §11 (API 24–29 branches, agent `minSdk` 24) and ADR-0001's `E_DEVICE_UNSUPPORTED` row need amending to match.
- **D-45 (2026-12-09, owner accepts the PakAuth reviews' recommended handling)** The **agent PIN must differ from the supervisor PIN on every device**. On A01, the first agent PIN needs an open admin or supervisor window. A normal PIN change costs nothing against other roles' attempt counters; only an actual reuse match counts as a wrong guess. PD-070 AC10. Same reviews, filed without a new decision: PD-070 / PD-025 in progress on `feat/PD-070-pakauth` (native PakAuth, app-wide `FLAG_SECURE`, profileinstaller initializer removed so no file is written outside the store); after merge, the admin-lock UI and PIN-screen wiring (rn-dev, PD-063, PD-086 AC5b) and the PD-025 AC4 [PILOT] check stay open. Follow-ups: L3 supervisor windows not bound to one action (lead-dev, PD-070, when PakEvent lands); cold start without the baseline profile on the pilot low-end phone (QA, PD-025, only if it moves a PLAN §1 target); step 5 `createEvent` rollback if setting the initial admin PINs fails (PD-083 AC4); RN `Alert` banned by lint because dialogs escape `FLAG_SECURE` (PD-025 AC6).
- **D-46 (2026-12-09, accepted on security review of the JS wiring to native PakStore/PakAuth, branch `feat/PD-063-wire-native`, not merged)** (1) PD-070 AC8 and PD-091 AC4 need native-module evidence, not a JS fake: two privileged actions need two PIN entries, an action after 30 s is refused, background between verify and action is refused. Possible once PakEvent exists (step 5); open item on both stories. (2) PIN-set order: the agent types the new PIN twice, the supervisor (or admin, on A01's first agent PIN) enters their PIN last, then verify and `setPin` run back to back (PD-091 AC2, PD-070 AC10). (3) No admin lock before an event exists; `createEvent` is gated by the device credential; background during creation means the admin PIN is asked when creation finishes (PD-086 AC5b). (4) The duplicate alert's "Supervisor" button only acknowledges and returns to Start; a duplicate is never registered twice, is logged as a refusal (reason code only), and the wording never suggests the supervisor validates the card (PD-036 AC2). (5) In the field build, an admin-mode event shows as "unavailable" on the agent root until the admin shell ships in the field bundle (PD-082 AC6). Follow-ups: distinct visual cue on the admin PIN screen (design / rn-dev, low, PD-070); PakScanner lacks `hmacReference` / scan reference, so no field registration from a scan or manual lookup yet (PD-034, PD-038, PD-061, PD-037 note); `setPin` has no `retryAfterSec`, so "PIN changes paused" is generic (android-native-dev, low, PD-070).

## Proposed decisions (security review) — awaiting owner confirmation
Not final. Stories that depend on them may be refined against them but cannot be marked Ready on that basis until the owner confirms.

- **P-1 (answers OQ-16) — superseded in part by D-16** (owner chose PD-078's design; ADR-0004 states which items below survive). Accept a shared per-event key distributed at QR pairing, with amendments:
  - Separate keys: K_ref (HMAC references), K_enc (batch encryption), a per-device signing key, an admin signing key, a per-device DB key.
  - Pairing: P-256 ECDH + HKDF + mandatory SAS confirmed on both devices; import via `SecretKeyEntry`; pairing preconditions (secure lock screen, TEE/StrongBox or logged exception, PD-061).
  - Admin's wrapped copy is auth-bound and destroyed at event close.
  - Revocation by sequence; re-pair to rotate K_enc; K_ref is non-rotatable within an event; purge deletes all keys.
  - Proposed new invariant for `CLAUDE.md` (owner to approve; PO does not edit `CLAUDE.md`): *"Per-event keys are generated on the admin device and are non-exportable in every Keystore after import. Outside a Keystore they exist only (a) transiently in native memory during one SAS-confirmed QR pairing, wrapped under an ephemeral ECDH key, and (b) as an authentication-bound wrapped copy on the admin device, destroyed at event close. They never appear in JS, a batch file, log, export, backup or screenshot. Device signing keys and DB keys never leave their device."*
- **P-2 (answers OQ-17)** No names in batch files, ever, even if the event opts into public names. The winner's identity is verified at hand-over by rescanning the card on the admin device; the public name is captured then, if the event opted in. (Matches the PO proposal in OQ-17; affects PD-073, PD-074 AC1.)
- **P-3 (answers OQ-18)** Export via `FileProvider` with a ciphertext-only file in `noBackupFilesDir/exports/<random>`, provider not exported, read-only grant. Deletion by sweep at app start/resume, on the next export, after a 15-min TTL, and at event close/purge — not on share return (Gmail reads the file at send time). USB export via `ACTION_CREATE_DOCUMENT`. QA test: export → force-stop → restart. Proposed invariant amendment: *"No plaintext or PII temporary files. Ciphertext-only batch files may exist in no-backup private storage with an opaque name, for at most 15 minutes."*

## Open questions
| # | Question | For | Blocks |
|---|---|---|---|
| OQ-1 | ~~Do the legacy PWA/pilot/spec docs exist elsewhere?~~ **Resolved by D-4**: not viable, fresh build. | — | — |
| OQ-2 | *Narrowed by D-5 (file exchange needs no INTERNET).* Still open for later: Android needs the `INTERNET` permission for any socket, including isolated-LAN sync (§6.3) and serving Live to a browser (§6.6). How do we reconcile this with "no INTERNET in field build"? Options include a separate admin/sync variant, or the permission plus a provable no-route policy. | Lead-dev + security-reviewer, owner decides | PD-077 only |
| OQ-3 | *Default answered by D-29: 18, configurable per event (supersedes D-6's provisional 16).* Still open: legal confirmation of the majority age; confirm or change the proposed defaults (reference date = event day, `leapDayRule = mar1`); participant information. | Owner / legal | PD-081 (PD-018 not blocked: it uses the defaults) |
| OQ-4 | **Closed by D-28 (cap 1) and D-36 (expired cards always refused, no per-event setting).** Former text: Expired-card rule (refuse / warn / grace period), including what happens when the expiry is uncertain or missing on the scan (agent-UI security review, PD-037 follow-up). ~~Default per-person cap~~ **partly resolved by D-28: the cap defaults to 1 (one participation per ID).** The expired-card rule stays open. **PO recommendation (D-31):** the approved design's per-event "Accept expired cards: Yes/No", default **No** (refuse with a reason code); an uncertain or missing expiry always goes to agent review, never an automatic refusal or pass; no grace period in V1. | Owner | PD-060, PD-083 AC1 |
| OQ-5 | Retention period and purge procedure for references, birth years and business fields. | Owner / legal | PD-080 |
| OQ-6 | POC identifier structure and dedup rules versus CNIC/NICOP. | Owner (NADRA source) | PD-052 |
| OQ-7 | What exactly is the "suffixe" stored per PLAN §7 (which digits, how many, what for)? | Owner | DATA_MODEL, PD-061 |
| OQ-8 | Label text and layout of fully Urdu fronts, and of older Teslin CNIC/NICOP/POC. Layout notes only, no images. | Owner | PD-050 |
| OQ-9 | Does the 13-digit ID carry a check digit or semantic digits that we may validate? Until a NADRA source is confirmed, we validate format only. | Owner (NADRA source) | PD-011 |
| OQ-10 | Is the 13-digit ID always in the TD1 line-1 optional field on Smart NICOP (observed on one card)? Do POC MRZs differ? | Owner | PD-015 |
| OQ-11 | ~~Reserved test ID range?~~ **Resolved by D-7**: prefix `99999-`. | — | — |
| OQ-12 | Which entry-level and mid-range phone models will the pilot use, and who runs pilot verification? (D-44) Every pilot phone, admin and agent, must run Android 11+; the admin phone also needs a hardware-backed Keystore (D-40). | Owner / event-admin | All [PILOT] criteria |
| OQ-13 | Ticket number format (per-device prefix such as `A01-0001`?) and printing requirement. | Owner | PD-019 output, PD-060 |
| OQ-14 | Location and usage authorization of the 14 NADRA faces and of any "spécimen officiel autorisé" for emulated-camera tests. | Owner | PD-031, PD-032 |
| OQ-15 | Which fields are "essential" (blocking when uncertain)? Proposed: ID and DOB, plus relation and name if public display opt-in is used. | Owner | PD-016 AC3, PD-037 |
| OQ-16 | ~~Same per-event HMAC key on every paired device?~~ **Resolved by D-16**: the HMAC key is carried in the short-lived pairing QR and imported into the agent's Keystore (PD-078, ADR-0004). | — | — |
| OQ-17 | If an event opts into public names, may names ever travel in batch files (through third-party apps)? PO proposal: no. Names stay on the registering device, and the public display uses ticket numbers or names entered on the admin device. **Security review recommends P-2; awaiting owner.** | Owner | PD-074 AC1, PD-073 |
| OQ-18 | Writing the shared export file (ciphertext, no PII) to app-private storage for `FileProvider`: is that compatible with the "no temp files" invariant, given immediate deletion after sharing? **Security review recommends P-3 (15-min TTL sweep, invariant amendment); awaiting owner.** | Owner | PD-075 |
| OQ-19 | How many district/area prefixes does the 13-digit ID use, and are they public? Determines how fast a leaked K_ref can be brute-forced (review H2) and whether the PDv2 slow-hash reference is needed. Never guessed; NADRA source required. | Owner (NADRA source) | PD-061 AC4 |
| OQ-20 | ~~Who generates and holds the real field signing key?~~ **Resolved by D-12**: the owner, once, with `keytool`, in gitignored `signing/` + offline backup (PD-008). | — | — |
| OQ-21 | ~~How may the owner bench real cards given PD-008 AC5?~~ **Resolved by D-13**: video replay on the emulator (PD-029) + owner-phone/owner-card exception. | — | — |
| OQ-22 | ~~Ground truth for real-card bench; photos from storage?~~ **Resolved by D-14**: MRZ check digits, else hand-written file in `specimens-private/`; no cloud; no gallery access in any build. | — | — |
| OQ-23 | ~~Admin key recovery if the admin phone is lost?~~ **Resolved by D-18**: none; the event's encrypted data is lost, accepted by the owner. | — | — |
| OQ-24 | ~~How do the video and ground-truth file reach the emulator without a copy?~~ **Resolved by D-19**: host-side virtual webcam; neither file enters the emulator. | — | — |
| OQ-25 | ~~`CLAUDE.md` HMAC-key invariant vs D-16?~~ **Resolved by D-20**: invariant amended by the owner. | — | — |
| OQ-26 | ~~Ground-truth comparison for cards without an MRZ vs aggregates-only?~~ **Resolved by D-22** (option c): keyed fingerprints of the ground truth + per-run key enter the emulator, compared in memory, deleted after the run; residual brute-force risk accepted for the owner's debug bench. | — | — |
| OQ-27 | The amended `CLAUDE.md` invariant (D-20) dropped "non-exportable after import" and "never in JS" for the HMAC key. Should those words be restored? (Security review recommends it; PD-078 AC4/AC5 already require both.) PO does not edit `CLAUDE.md`. | Owner | Invariant wording only |
| OQ-28 | Are plural and possessive forms ("Fathers Name", "Father's Name", "Husbands Name") accepted as the same relation label? The current implementation accepts them. | Owner | PD-017 AC1 |
| OQ-29 | Is ≤ 1 character edit allowed on "Name" in addition to ≤ 1 edit on the keyword (Father/Husband)? The current implementation allows it. | Owner | PD-017 AC1 |
| OQ-30 | **Closed by D-34: separate device, later.** Where does Live run? Options: (a) admin phone mirrored by a wired USB-C→HDMI adapter; (b) system screen cast (Miracast/Chromecast, needs the phone's Wi-Fi radio); (c) a separate Live device. **PO recommends (a)** for V1: no network, no `INTERNET`, and only Live clears `FLAG_SECURE`. (c) needs a channel to receive results, so it waits for PD-077. Consequence: the admin phone cannot run Live and hand-over at the same time, so hand-over follows each draw round. | Owner | PD-087 |
| OQ-31 | **Closed by D-37: A01 admin, A02–A11 agents.** Device numbering: ADR-0004 gives the admin A01 and agents A02–A11 (PLAN §1/§6.2: admin registers as A01, up to 10 agent devices), but design screen 12 says "A01–A10". **PO recommends** the ADR numbering and a design text fix. Ticket format stays OQ-13. | Owner (+ designer) | PD-083 AC7, PD-084 |
| OQ-32 | **Closed by D-37: option (a).** How does the supervisor PIN reach agent devices? Options: (a) the supervisor types it on each agent right after pairing (local Keystore-backed verifier); (b) a verifier inside the pairing QR. **PO recommends (a)**: a 4–6 digit PIN verifier in a QR is brute-forceable offline, and the supervisor is present at pairing anyway. | Owner + lead-dev | PD-070, PD-085 |
| OQ-33 | **Closed by D-37: yes.** Lock the event rules (minimum age, cap, expired-card rule, display) after the first pairing or registration? **PO recommends yes**: devices that hold different rules would register under different eligibility. Changing a rule means a new event. | Owner | PD-083 AC5 |
| OQ-34 | **Closed by D-37: yes, after V1.** May the admin device abandon its own event (wipe all event data)? **PO recommends yes, after Admin V1**, with the supervisor PIN plus typing the event name, same crypto-shredding as PD-092. | Owner | PD-092 AC2 |
| OQ-35 | **Closed by D-37: the admin's existing ticket wins.** Cross-device duplicate found at import (same reference, two tickets): which ticket stays? **PO recommends**: the ticket already in the admin's merged set (earlier import) stays; the later one is voided with `duplicate_cross_device`; the supervisor may swap them with a reason code. | Owner | PD-072 AC1 |
| OQ-36 | **Closed by D-33: yes, as A01.** Can the admin phone also register participants? PLAN §1 and §6.1 already say yes (as A01). **PO recommends confirming yes for V1**, through "Register as A01", which switches to the agent flow under the agent PIN, and not during draw or hand-over. | Owner | PD-086 AC4 |
| OQ-38 | Revoked device codes are never reused, so 10 revocations exhaust A02–A11. Is a bigger code range needed? Decide after the pilot. | Owner + lead-dev | PD-071 AC3 |
| OQ-39 | Manual-lookup rate limit: security proposes 3 lookups per 60 minutes per device and event, then locked until a supervisor reset. Confirm or adjust. | Lead-dev | PD-038, PD-091 |
| OQ-37 | **Closed by D-35: option (a).** How does data reach the admin for the draw before LAN sync? Options: (a) D-5 encrypted batch files handed over offline at the admin table (share sheet via Quick Share/Bluetooth, or USB), each agent sending a final batch before closure; (b) agent → admin QR sequence; (c) wait for PD-077 LAN. **PO recommends (a)**: already decided by D-5, needs no `INTERNET`, and does not wait for OQ-2. (b) means dozens of dense QRs for 2,000 registrations. A single-device event (admin only, as A01) needs no transfer at all. | Owner | PD-072, PD-075, PD-076 |
