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

Why this goal: PLAN §9 steps 1–4 (bench, stream ID search, auto-capture, emulated camera) need a native scanner that does not exist yet in this fresh repo (see D-1). Sprint 1 delivers the parts of the registration path that can be tested without a device and that §9 steps 2 and 5 depend on: ID recognition, MRZ/front parsing, majority, and HMAC duplicate lookup. It also delivers redacted logging, so security is in place from the first line of identity code.

---

## Now (Sprint 0 + Sprint 1) — all Ready

| ID | Title | Owner | Epic |
|---|---|---|---|
| PD-001 | Repo scaffold: RN New Architecture app in `mobile/` | lead-dev | E0 |
| PD-002 | `packages/domain/` pure-JS workspace with Jest | lead-dev | E0 |
| PD-003 | Kotlin scanner native module skeleton (TurboModule) | android-native-dev | E0 |
| PD-004 | `debug` / `field` build variants with hardened field manifest | lead-dev | E0 |
| PD-005 | CI: lint + Jest + Kotlin unit tests + field build + manifest/dependency checks | lead-dev | E0 |
| PD-006 | Fictitious-data repo guard | qa-engineer | E0 |
| PD-007 | ADR-001: where parsing/HMAC run and the bridge payload contract | lead-dev | E0 |
| PD-010 | Synthetic fixture generator (front OCR blocks + TD1 MRZ) | qa-engineer | V0.2 |
| PD-011 | Canonical ID normalization | rn-dev (JS reference + vectors) / android-native-dev (Kotlin port) | V0.2 |
| PD-012 | ID candidate finder in OCR text (ignore ghost number and serial) | android-native-dev | V0.2 |
| PD-013 | Card date normalization (`DD.MM.YYYY`) | rn-dev (JS reference + vectors) / android-native-dev (Kotlin port) | V0.2 |
| PD-014 | TD1 MRZ structural parse with check digits | android-native-dev | V0.2 |
| PD-015 | NICOP MRZ to identity fields (document number ≠ identity number) | android-native-dev | V0.2 |
| PD-016 | Bilingual front parser: label-anchored fields | android-native-dev | V0.2 |
| PD-017 | Front parser: Father vs Husband relation | android-native-dev | V0.2 |
| PD-018 | Exact age-of-majority check | rn-dev | V0.3 |
| PD-019 | Duplicate lookup by per-event HMAC reference | rn-dev (lookup) / android-native-dev (Keystore HMAC provider, PD-061) | V0.3 |
| PD-020 | Redacted logger and PII pattern scanner | rn-dev (logger) / qa-engineer (scanner) | V0.3 |
| PD-008 | Field build refuses the public debug signing key (H1) | lead-dev | E0 |
| PD-021 | Field manifest check becomes an allowlist (M1) | lead-dev | E0 |
| PD-022 | Field dependency check: exact-coordinate allowlist, no telemetry (M2) | lead-dev | E0 |
| PD-023 | No console / `android.util.Log` / external URLs in app code (M4, L2) | lead-dev | E0 |

Security review Sprint 0 (`docs/security/review-sprint0.md`) added PD-008 and PD-021…PD-023 to Now. They are small, CI-testable, and protect what Sprint 1 builds. **PD-008 goes first**: no build may reach a device that scans real cards until it is Done.

Owners of PD-011…PD-019 set by ADR-0001 (`docs/adr/0001-parsing-hmac-location-and-bridge-contract.md`): parsers that read raw OCR/MRZ (PD-012, PD-014…PD-017) run in Kotlin `mobile/android/scanner-core` (android-native-dev), because raw OCR text never crosses the bridge. PD-011/PD-013 are a JS reference in `packages/domain` plus a Kotlin port tested against the same vectors in `packages/domain/test-vectors/`. PD-018/PD-019 stay in JS. The criteria are platform-neutral. Wording that names Node (PD-016 AC5) reads as "on the JVM" for Kotlin stories; PO to confirm.

## Next (Draft; PLAN §9 steps 1–5)

| ID | Title | Epic |
|---|---|---|
| PD-030 | Bench metrics schema and aggregator (aggregates only) | V0.2 |
| PD-031 | Corpus matrix and synthetic scene set with annotated corners | V0.2 |
| PD-032 | Debug-APK bench that replays the corpus on device | V0.2 |
| PD-033 | CameraX analysis stream + full-res capture, strict back-pressure | V0.2 |
| PD-034 | ID number search in the analysis stream + stability gives auto-capture | V0.2 |
| PD-035 | ID-1 quadrilateral detection + overlay events | V0.2 |
| PD-036 | Duplicate alert shown before the form | V0.3 |
| PD-037 | Keyboard-free confirmation screen | V0.3 |
| PD-038 | Manual entry fallback with `#####-#######-#` mask | V0.3 |
| PD-039 | i18n EN/UR foundation, RTL with LTR numbers | V0.3 |
| PD-025 | App-wide `FLAG_SECURE` + no recents screenshot (M3), before PD-033 | V0.3 (pulled forward) |
| PD-024 | ADR-0001 §6 amendment: native, SAS-confirmed QR pairing (H3) | V0.4 (pulled forward, gates PD-061/PD-071/PD-074) |
| PD-074 | Exchange batch format + import validator (pure, pseudonymized only) | V0.4 (pulled forward, D-5) |

## Later (Draft, one-liners)

V0.2: PD-050, PD-051, PD-052, PD-053 · V0.3: PD-060…PD-063 · V0.4: PD-070, PD-071, PD-075, PD-076, PD-072, PD-073, then PD-077 (LAN, blocked) · V1: PD-080, PD-081 (see epics).

---

## Epic E0 — Sprint 0 / Foundation

### PD-001 — Repo scaffold: RN New Architecture app in `mobile/`
- As an **agent**, I want a field app shell that installs and starts on Android, so that every later feature has a home.
- Ref: PLAN §1 (Application terrain), CLAUDE.md Conventions. Status: **Ready**. Owner: lead-dev. Deps: none.
- AC
  1. Given a clean checkout, when `mobile/` is built for Android with New Architecture enabled, then the build succeeds and the app is JS/JSX (no TypeScript requirement).
  2. Given the app starts, when the root screen renders, then it shows a placeholder "Event" screen and makes no network call (no fetch/XHR/WebSocket in the bundle's own code; checked by a lint rule).
  3. Given the workspace config, when `packages/domain` is imported from `mobile/`, then it resolves through the workspace without copying files.
  4. [PILOT] Given a physical phone in airplane mode, when the field APK is installed and opened for the first time, then it reaches the placeholder screen.

### PD-002 — `packages/domain/` pure-JS workspace with Jest
- As an **admin**, I want business rules in a platform-free package, so that they are testable in CI and shareable with a future admin client.
- Ref: PLAN §1 (Administration), CLAUDE.md Conventions. Status: **Ready**. Owner: lead-dev. Deps: none.
- AC
  1. Given `packages/domain`, when `npm test` (or the workspace equivalent) runs, then Jest executes and reports coverage.
  2. Given any file in `packages/domain/src`, when lint runs, then imports of `react-native`, `react`, Node `fs`/`net`/`http` or any network/storage API fail the lint.
  3. Given the package, when it is consumed by `mobile/`, then the entry point exports nothing that has side effects at import time.

### PD-003 — Kotlin scanner native module skeleton (TurboModule)
- As an **agent**, I want the native scanner module wired to RN, so that camera/OCR work can land in Kotlin without bridge rework.
- Ref: PLAN §3, §4.B.1. Status: **Ready**. Owner: android-native-dev. Deps: PD-001, PD-007.
- AC
  1. Given the app, when JS calls `PakScanner.getInfo()`, then it receives `{ moduleVersion, newArch: true }` and nothing else.
  2. Given the module spec, when reviewed, then no method returns or accepts image bytes, base64, file paths to images or frames (bridge contract from ADR-001).
  3. Given CI, when Kotlin JVM unit tests run, then at least one test for the module passes.
  4. Given the module, when built, then it creates no file in cache/files dirs (checked by a unit test on the module's I/O wrapper).

### PD-004 — `debug` / `field` build variants with hardened field manifest
- As a **supervisor**, I want a field build that cannot reach the Internet or leak through backups, so that identity data stays on the device.
- Ref: PLAN §5.B.2, §3 (no downloadable Play Services). Status: **Ready**. Owner: lead-dev. Deps: PD-001.
- AC
  1. Given the merged manifest of the `field` variant, when inspected, then there is no `android.permission.INTERNET` (direct or from a library).
  2. Given the merged `field` manifest, then `android:allowBackup="false"` and `dataExtractionRules`/`fullBackupContent` point to rules that exclude everything.
  3. Given the `debug` variant, then it may hold extra tooling (bench, PD-032) but uses a distinct application ID so it never replaces a field install.
  4. Given the dependency graph of `field`, then it contains no ML Kit unbundled (`play-services-mlkit-*`) artifact and no ML Kit Document Scanner.
  5. [PILOT] Given a phone, when the field APK is installed, then Settings > App > Permissions shows no network permission and `adb backup`/`bmgr` produces no app data.

### PD-005 — CI pipeline
- As a **supervisor**, I want every change checked automatically, so that invariants cannot regress silently.
- Ref: CLAUDE.md Invariants. Status: **Ready**. Owner: lead-dev. Deps: PD-001…PD-004.
- AC
  1. Given a push/PR, when CI runs, then it executes ESLint, Jest (domain + mobile), Kotlin unit tests and `assembleField` (test-signed; ADR-0003 uses build types, so the task is not `assembleFieldRelease`).
  2. Given the field build, when CI runs the manifest check (PD-004 AC1–2) and the dependency check (PD-004 AC4), then a violation fails the pipeline with a named rule.
  3. Given the PII scanner from PD-020 exists, then CI runs it on test logs and exports and fails on a hit.
  4. CI needs no secrets and no network access beyond dependency download at build time.

### PD-006 — Fictitious-data repo guard
- As a **participant**, I want my real card never to end up in the code repo, so that my identity is not exposed.
- Ref: CLAUDE.md Invariants (fictitious data), `docs/card-layouts.md`. Status: **Ready**. Owner: qa-engineer. Deps: PD-005.
- AC
  1. Given `.gitignore`, then `specimens-private/` is ignored.
  2. Given a commit that adds an image (`jpg/jpeg/png/webp/heic/pdf`) outside an allow-listed `fixtures/synthetic/` path, when CI runs, then it fails.
  3. Given any fixture with a 13-digit ID, when CI scans fixtures, then every ID uses the fictitious prefix `99999-` (D-7), else the build fails.
  4. Given the guard, when a seeded violating file is tested, then the guard reports it (the guard's own test).

### PD-007 — ADR-001: parsing/HMAC location and bridge payload contract
- As an **agent**, I want a clear split between native and JS, so that speed targets and the no-image/no-PII-at-rest invariants are both met.
- Ref: PLAN §3, CLAUDE.md "No images over the JS bridge". Status: **Ready**. Owner: lead-dev (review: security-reviewer). Deps: none.
- AC
  1. Given `docs/adr/0001-*.md` (ADR naming `NNNN-title.md`), then it decides where these run: ID normalization, ID candidate search, MRZ parse, front parse, majority, HMAC computation (Keystore key) and duplicate lookup. It gives reasons in terms of T-dup, T-fields and testability in CI.
  2. It defines the native-to-JS payload schema (corners, state, quality, fields + confidences) and states whether raw OCR text or MRZ lines may cross the bridge. If they may, it says how they are kept memory-only and cleared.
  3. It states that V0.4 multi-device exchange is by encrypted file via the Android share sheet and file picker (D-5), which needs no `INTERNET` permission. LAN sync and LAN-served Live stay out of scope until OQ-2 is decided.
  4. (Security review H3) §6 pairing is superseded by PD-024. §4 must not imply that any key material or pairing step crosses the JS bridge.

### PD-008 — Field build refuses the public debug signing key (H1)
- As a **supervisor**, I want the field APK to be impossible to sign with a publicly known key, so that nobody can push a malicious "update" that reads the event DB, uses its Keystore keys or re-adds `INTERNET`.
- Ref: PLAN §5.B.2, §7; `docs/security/review-sprint0.md` H1 (`mobile/android/app/build.gradle:42-48,73`, `app/debug.keystore`). Status: **Ready**. Owner: lead-dev (review: security-reviewer). Deps: PD-004, PD-005. **Blocks any use with real cards.**
- AC
  1. Given `assembleField` runs with a signing config whose certificate is the RN template debug certificate (or any keystore with password `android`), when no explicit CI-test flag is set, then the build fails with a named rule.
  2. Given the CI-test flag is set, then the build succeeds but the APK file name and version name carry a non-distributable marker (e.g. `-UNSIGNED-TEST`), and the build log says the APK must not be installed on a field device.
  3. Given CI, then it publishes no APK or AAB artifact (stays artifact-free) and holds no signing secret.
  4. Given the check, then a seeded test with the debug certificate fails and one with a fictitious non-debug test keystore passes (the check's own test).
  5. Given any device that will scan a real card (pilot included), then its APK is signed with the real field signing key from PD-081, and PD-080 pins that certificate's SHA-256. Until then, only fictitious cards are scanned.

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

### PD-022 — Field dependency check: exact-coordinate allowlist, no telemetry (M2)
- As a **participant**, I want the field app to contain no component that can phone home or download code, so that my data cannot leave the phone through a library.
- Ref: PLAN §3 (ML Kit bundled, no downloadable modules); review M2 (`scripts/check-field-deps.js`). Status: **Ready**. Owner: lead-dev (review: security-reviewer). Deps: PD-004, PD-005.
- AC
  1. Given the resolved field runtime classpath, then every artifact matches an exact `group:name` allowlist. Unknown artifacts fail with a named rule. The bundled ML Kit transitive set (e.g. `play-services-mlkit-text-recognition-common`, `firebase-components`) is listed explicitly instead of being caught by a prefix rule.
  2. Given the graph or the merged manifest, then any `com.google.android.datatransport` artifact, service or receiver fails the check, or is removed in the field manifest (`tools:node="remove"`) and the check verifies the removal.
  3. Given the allowlist, then it is built from the actual resolved graph (not from memory) and reviewed by security-reviewer.
  4. Self-tests: one seeded unknown artifact and one datatransport component are reported.
  5. [PILOT] After 50 fictitious scans on a field build, the app data dir (`run-as` is unavailable on field; use a debuggable twin with the same deps, or a rooted test phone) holds no ML Kit/Firebase telemetry queue, no image and no OCR text.

### PD-023 — No console, `android.util.Log` or external URLs in app code (M4, L2)
- As a **participant**, I want no code path able to print my data to the system log or open a web link, so that logcat and browsers never see it.
- Ref: PLAN §5.B.4; review M4 (`.eslintrc.js:47`), L2. Status: **Ready**. Owner: lead-dev (lint), rn-dev, android-native-dev. Deps: PD-020.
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
- Ref: PLAN §4.A.2, `docs/card-layouts.md`. Status: **Ready**. Owner: qa-engineer. Deps: PD-002, PD-006.
- AC
  1. Given a seed, when the generator runs, then it outputs the same set every time: front OCR blocks (text + bounding boxes, values below labels, per card-layouts) for Smart CNIC and Smart NICOP, and TD1 MRZ triplets (3 × 30) for Smart NICOP backs.
  2. Generated fronts include variants: `Father Name` and `Husband Name`; ID with dashes, without dashes, with Urdu digits; the 5-digit ghost number; the Urdu name block below the Latin name. Backs include the 12-digit serial text.
  3. MRZ fixtures have valid ICAO 9303 check digits (weights 7-3-1). A second set has exactly one corrupted check digit per field (doc number, DOB, expiry, composite).
  4. Every value is invented: IDs use the fictitious prefix and names come from an in-repo invented list. Each fixture carries `"fictitious": true`.
  5. No image files are produced.

### PD-011 — Canonical ID normalization
- As an **agent**, I want an ID typed or read in any digit script or dash style to become one canonical form, so that the same person always maps to the same reference.
- Ref: PLAN §4.C.1, §5.C, CLAUDE.md "Canonical ID". Target: enables T-dup and T-fix. Status: **Ready**. Owner: rn-dev (JS reference + vectors) / android-native-dev (Kotlin port) (ADR-0001). Deps: PD-002, PD-007.
- AC
  1. Given input `99999-1234567-1`, `9999912345671`, `٩٩٩٩٩-١٢٣٤٥٦٧-١` (Arabic-Indic) or `۹۹۹۹۹–۱۲۳۴۵۶۷–۱` (Urdu digits, en dash), when normalized, then the output is `99999-1234567-1` for all of them.
  2. Given dash variants U+2010–U+2015, U+2212, U+FE63, U+FF0D, or spaces in place of dashes, then they are accepted at the 5/7/1 boundaries only.
  3. Given 12 or 14 digits, a misplaced separator (e.g. `9999-91234567-1`) or any letter, then the result is `{ ok: false, reason }` with a reason code, and the input is not echoed in the reason.
  4. No letter-to-digit substitution (O→0, l→1) is done here. That belongs to fusion (PD-051).
  5. No check-digit or semantic validation of the 13 digits (see OQ-9).

### PD-012 — ID candidate finder in OCR text
- As an **agent**, I want the app to pick the real identity number from all the numbers on the card, so that the scan does not lock on the wrong one.
- Ref: PLAN §3 (ID as anchor), §4.C.1, `docs/card-layouts.md`. Target: T-fix. Status: **Ready**. Owner: android-native-dev (ADR-0001). Deps: PD-010, PD-011.
- AC
  1. Given front OCR text that contains the ID under `Identity Number` and a 5-digit ghost number, when candidates are searched, then exactly one candidate is returned: the canonical ID.
  2. Given back OCR text with the ID top right and a 12-digit serial under the QR, then only the 13-digit ID is returned. The serial is never returned, nor is it merged with neighbouring digits into 13.
  3. Given text with two different valid 13-digit candidates, then the result is `ambiguous` with both candidates and no automatic choice.
  4. Given no candidate, then the result is `none`.
  5. CI: runs over the full PD-010 fixture set with 100 % correct selection on clean fixtures.

### PD-013 — Card date normalization
- As an **agent**, I want card dates read reliably, so that majority and expiry are computed right.
- Ref: PLAN §4.C.1, `docs/card-layouts.md` (`DD.MM.YYYY`). Status: **Ready**. Owner: rn-dev (JS reference + vectors) / android-native-dev (Kotlin port) (ADR-0001). Deps: PD-011 (shared digit mapper).
- AC
  1. Given `03.07.1990`, `03-07-1990`, `03/07/1990` or the same in Urdu/Arabic digits, then the result is the date `{y:1990,m:7,d:3}` held in memory.
  2. Given an impossible date (`31.02.1990`, `29.02.2001`, month 13), then the result is `invalid`.
  3. Given `29.02.2000`, then it is valid (leap year).
  4. The function never logs or persists the date. Only the caller decides what to keep (birth year, per PD-018).

### PD-014 — TD1 MRZ structural parse with check digits
- As an **agent**, I want the NICOP back MRZ validated, so that it can confirm the front reading.
- Ref: PLAN §4.C.2, `docs/card-layouts.md` (TD1 3 × 30). Status: **Ready**. Owner: android-native-dev (ADR-0001). Deps: PD-010.
- AC
  1. Given three 30-character lines from PD-010 valid fixtures, when parsed, then the result has document code, issuing state, document number, optional fields, DOB, sex, expiry, nationality and name parts. Every check digit (doc number, DOB, expiry, composite) is reported `valid`.
  2. Given the corrupted fixtures, then each one reports exactly the failing check and the overall `valid: false`.
  3. Given lines of the wrong length, a wrong line count or characters outside `[A-Z0-9<]`, then the result is `invalid_structure` (not an exception).
  4. Given a doc-number check position holding `<` (long document number overflow, ICAO 9303), then the result is `unsupported_variant` and goes to review rather than a wrong parse.
  5. MRZ lines are not stored, logged or returned beyond the parse result object (PD-020 scanner covers this).

### PD-015 — NICOP MRZ to identity fields
- As an **agent**, I want a valid MRZ to confirm ID, DOB, expiry and sex, so that NICOP registrations need fewer corrections.
- Ref: PLAN §4.C.3, `docs/card-layouts.md` (document number ≠ identity number). Target: T-fix. Status: **Ready**. Owner: android-native-dev (ADR-0001). Deps: PD-011, PD-014.
- AC
  1. Given a valid Smart NICOP fixture MRZ, then `identityNumber` is the canonical 13-digit ID taken from the line-1 optional field, and `documentNumber` is the 9-character document number. They are never swapped or equated.
  2. Given an MRZ whose optional field has no 13-digit ID, then `identityNumber` is `absent` (not inferred from the document number).
  3. Given DOB `YYMMDD`, then the century is resolved so that the DOB is not after the reference date and is the latest such date. Expiry is resolved to 20YY.
  4. Given any failed check digit, then no field from that MRZ is marked "confirmed".
  5. Given an MRZ ID that differs from the front ID (fixture), then the result is `conflict`, which is to be reviewed. Neither value wins silently.

### PD-016 — Bilingual front parser: label-anchored fields
- As an **agent**, I want name, ID and dates proposed from the front scan, so that I only confirm instead of typing.
- Ref: PLAN §4.C.1, `docs/card-layouts.md` (values below labels). Target: T-fields (CI measures parse time only; [PILOT] for end-to-end). Status: **Ready**. Owner: android-native-dev (ADR-0001). Deps: PD-010, PD-012, PD-013.
- AC
  1. Given Smart CNIC and Smart NICOP bilingual fixture blocks, then the parser returns `name`, `nameUrdu` (Unicode kept as-is), `relationName`, `gender`, `countryOfStay`, `identityNumber`, `dateOfBirth`, `dateOfIssue` and `dateOfExpiry`. Each field has a confidence in [0,1] and a status `proposed|uncertain|missing`.
  2. Given rotated/shuffled block order (same geometry), then results are unchanged (geometry-based, not order-based).
  3. Given a missing `Date of Birth` value, then that field is `missing` and the overall result is `blocked_essential_uncertain` (PLAN §4.C.5 blocking rule). Essential fields: ID, DOB (pending confirmation in OQ-15).
  4. Given a 5-digit ghost number near the bottom-left, then it is never assigned to any field.
  5. CI: parse of one fixture ≤ 50 ms p95 in Node (internal budget toward T-fields; lead-dev may adjust).
  6. Fully Urdu fronts are out of scope (see PD-050, OQ-8).

### PD-017 — Front parser: Father vs Husband relation
- As an **admin**, I want the relation label read as printed, so that "Wife of / Daughter of" display options are never wrong.
- Ref: PLAN §4.C.4, §1 (Affichage public), `docs/card-layouts.md`. Status: **Ready**. Owner: android-native-dev (ADR-0001). Deps: PD-016.
- AC
  1. Given the label `Father Name`, then `relationType = father`. Given `Husband Name`, then `relationType = husband`. Case-insensitive, with at most 1 character edit on the keyword.
  2. Given neither label, or both, then `relationType = unknown` and the field is `uncertain`. It is never defaulted to `father`.
  3. CI: 0 father/husband confusions on the PD-010 fixture set (bench metric "confusion père/mari" in PD-030).

---

## Epic V0.3 — Express registration and local security

### PD-018 — Exact age-of-majority check
- As an **agent**, I want the app to tell me instantly and exactly whether the participant is of age, so that I never have to calculate.
- Ref: PLAN §5.A.4, §4.C.5. Status: **Ready**. Owner: rn-dev (ADR-0001). Deps: PD-013.
- AC
  1. Given an event with `majorityAge = N` and reference date R, when DOB is exactly N years before R, then the result is `eligible`. One day later, it is `underage`.
  2. Given a DOB of 29 Feb, then the non-leap-year rule follows the event configuration `leapDayRule` (`feb28|mar1`). Event creation defaults it to `mar1` (proposed, D-6). Example (fictitious): `majorityAge = 18`, DOB 29.02.2008, R = 28.02.2026 gives `underage` and R = 01.03.2026 gives `eligible`.
  3. Given the event configuration, then `majorityAge` defaults to **16** at event creation (provisional, D-6) and is editable per event. `referenceDateRule` (`event_day|registration_day`) defaults to `event_day` (proposed, D-6). The pure function receives all three values explicitly and fails closed with `config_missing` if any is absent. It never applies a default itself.
  4. The result is `{ status, reasonCode }` plus `birthYear` only. The full DOB is not part of the returned or persisted object.
  5. A refusal produces a redacted log entry (reason code, ticket/attempt id) per PD-020.

### PD-019 — Duplicate lookup by per-event HMAC reference
- As an **agent**, I want to know before filling anything that this person is already registered, so that I don't waste time or issue two tickets.
- Ref: PLAN §5.A.1, §5.B.1, §5.C. Target: **T-dup < 200 ms**. Status: **Ready**. Owner: rn-dev (lookup) / android-native-dev (Keystore HMAC provider, PD-061) (ADR-0001). Deps: PD-011, PD-007.
- AC
  1. Given an injected `hmacProvider(eventId, canonicalId)` (Keystore-backed in the app, deterministic fake in CI), when an ID is looked up, then the index is queried by the reference only. The canonical ID is not stored in the index.
  2. Given `99999-1234567-1` registered, when `9999912345671` or the Urdu-digit form is looked up in the same event, then the result is `duplicate` with `{ ticketNumber, originDevice }` only (no name, ID or date).
  3. Given the same ID in a different event, then the result is `new` (per-event key gives a different reference).
  4. Given an index of 10,000 references, then CI lookup (excluding HMAC) is ≤ 20 ms p95 in Node (internal budget toward T-dup).
  5. [PILOT] On an entry-level phone, the time from stable ID to the duplicate verdict, including Keystore HMAC and SQLite, is < 200 ms p95.

### PD-020 — Redacted logger and PII pattern scanner
- As a **participant**, I want my number, name and birth date never written to logs or exports, so that a lost phone or shared log doesn't expose me.
- Ref: PLAN §5.B.4, §7 (Données minimales). Status: **Ready**. Owners: rn-dev (logger), qa-engineer (scanner). Deps: PD-002, PD-010.
- AC
  1. Given the domain logger, then it accepts only an allow-listed event schema (event code, reason code, ticket number, device code, counts, durations). Free-text fields are rejected at call time in dev/test.
  2. Given the scanner, when run on captured test logs and any export files, then it flags: 13-digit IDs in any digit script with or without separators, full dates (`DD.MM.YYYY` and variants), 30-character MRZ-like lines and any name from the PD-010 fictitious name list.
  3. Given seeded positive samples for each pattern, then the scanner reports each one (self-test).
  4. Given the full Jest suite run with log capture, then the scanner reports zero hits, and CI fails otherwise (PD-005 AC3).
  5. [PILOT] On a field build, `adb logcat` captured during 20 fictitious registrations yields zero hits.
  6. (Review M4) In the field build, the logger writes nothing to logcat. Native code logs only through the same allow-listed schema (PD-023).

### Next — V0.2 / V0.3 (Draft)
- **PD-030** Bench metrics schema and aggregator. As a lead dev acting for the agent, I want aggregated-only metrics: corners correct, per-field proposal, exact ID/DOB match, father/husband confusion, MRZ status, per-stage time and correction rate. Raw values never appear. §4.A.3.
- **PD-031** Corpus matrix (generation × family × face × language × condition, with a classification per row) and a synthetic scene set with annotated corners, including a held-out acceptance set. §4.A.1–2. Blocked by OQ-14 for official specimens.
- **PD-032** Debug-APK bench replays the corpus on device and exports PD-030 aggregates only. [PILOT]. §4.A.3, §9.1.
- **PD-033** CameraX analysis stream (~640 px YUV) + `ImageCapture` min-latency, `KEEP_ONLY_LATEST`, OpenCV `Mat` released in `finally`, torch button. T-mem [PILOT]. §4.B.1, §3.
- **PD-034** ID regex on the unwarped analysis frame. Stability over N consecutive frames triggers auto-capture even with an imperfect contour. Manual shutter always available. T-capture [PILOT]. §3, §4.B.5, §9.2.
- **PD-035** Convex ID-1 quad detection (ratio 1.586 ± 12 %, any rotation), overlay events ≤ 10/s, no false contour on patterned fabric. T-detect [PILOT]. §4.B.2, §9.3–4.
- **PD-036** Duplicate alert shown before the form, with ticket + origin device and no PII. T-dup [PILOT]. §5.A.1, §9.5.
- **PD-037** Keyboard-free confirmation screen: confidence highlighting, one-gesture validate, only uncertain fields editable, and essential-uncertain blocks validation. T-reg [PILOT]. §5.A.2, §9.5.
- **PD-038** Manual entry fallback reachable in one gesture, numeric keypad, `#####-#######-#` mask, same normalization/dup path. §5.A.5. Review M3/L3 additions: the ID is typed on an **in-app numeric keypad** (no system IME sees it); every other text field has autofill, autocorrect and personalized learning off (`importantForAutofill=no`, `autoCorrect=false`, IME no-personalized-learning flag). Manual duplicate lookups are rate-limited per agent session (threshold set by lead-dev, then locked until supervisor PIN), and the audit stores the count only, never the looked-up reference.
- **PD-025** App-wide `FLAG_SECURE` (review M3). As a **participant**, I want no screen of the app to be captured by screenshots, screen recording or the recents preview, so that my card and data never leave the app as an image. §5.B.2–3. Owner: android-native-dev. Deps: PD-001. Must be Done before PD-033 shows a camera preview. Draft AC:
  1. Given `MainActivity.onCreate`, then `FLAG_SECURE` is set before the first frame, for every screen.
  2. Given API 33+, then `setRecentsScreenshotEnabled(false)` is called. Given older APIs, the recents thumbnail is blank because of `FLAG_SECURE`.
  3. Given the Live screen (PD-073), then it is the only screen allowed to clear the flag, and only while it shows ticket numbers (or opted-in public names).
  4. Instrumented test asserts the window flag on the root activity. [PILOT] A screenshot and a screen recording on a field build show a black app window.
- **PD-024** ADR-0001 §6 amendment: QR pairing (review H3, OQ-16/P-1). As a **supervisor**, I want pairing that a rogue admin screen or a photographed QR cannot hijack, so that per-event keys reach only the devices I approve. §6.2. Owner: lead-dev (review: security-reviewer). Deps: PD-007. Gates PD-061, PD-071, PD-074. Draft AC:
  1. Given the amended ADR, then pairing runs fully native (no key, share or transcript crosses the bridge; JS receives state and the SAS digits only), and ADR-0001 §4 is amended to say so.
  2. It specifies P-256 ECDH + HKDF, a SAS derived from the transcript hash and confirmed on **both** devices, QR1 single-use with a 2-min TTL, and AEAD associated data binding transcript hash, event id, device code and expiry.
  3. It picks **one** import path and says why: `SecretKeyEntry` with zeroed buffers, or a real RSA `WrappedKeyEntry` secure import. It does not claim both.
  4. It states that the admin's retained wrapped copy is auth-bound, usable only inside an open pairing window, and destroyed at event close.
  5. It lists the key set from P-1 (K_ref, K_enc, per-device signing key, admin signing key, per-device DB key), each key's rotation rule, and that purge deletes all keys.
  6. Status of the ADR stays "Proposed" until the owner confirms P-1.
- **PD-039** i18n EN/UR, Urdu RTL, numbers and IDs rendered LTR. §1 (Langues).

### Later — V0.2 (Draft)
- **PD-050** Deskew to ~1712×1080 in memory + text-based orientation fallback + fully Urdu front (Tesseract `urd` conditional). Needs OQ-8. §4.B.2–3, §4.C.1.
- **PD-051** Conditional back with a guided flip (MRZ families, uncertain front, cities required) + 2–3 capture fusion. Letter/digit fixes only at documented positions, and they stay visible. §4.C.2–3.
- **PD-052** Card family resolution (generic "National Identity Card" title gives a manual choice when ambiguous). POC goes to manual review. Unknown QR fills nothing. Never claim authentication. §4.C.4. Needs OQ-6.
- **PD-053** V0.2 gate: airplane-mode first launch, fictitious CNIC/NICOP fully Urdu + bilingual, OCR time per face, 2 min memory. [PILOT]. §4.B.6, §4.C.5. (TFLite corner detector §4.B.4 is evaluated only if the bench shows OpenCV falls short.)

### Later — V0.3 (Draft)
- **PD-060** Queue mode (warm camera, big ticket number) + expired-card and per-person-cap rules with reason codes. Needs OQ-4 and OQ-13. §5.A.3–4.
- **PD-061** Per-event Keystore keys (StrongBox if available), encrypted DB, HMAC key never exported (except to paired devices of the same event per P-1, pending owner). §5.B.1. Deps: PD-024. Review H2 criteria (a leaked K_ref makes every reference reversible by brute force):
  1. Given key creation, then `KeyInfo` security level is TEE or StrongBox. A software-only Keystore blocks the event unless the admin records an exception (reason code, device code) in the audit log.
  2. Given `KeyguardManager.isDeviceSecure() == false`, then the app refuses to create or import event keys and tells the user to set a screen lock.
  3. Given K_ref, K_enc and the DB key, then each is created/imported with `setUnlockedDeviceRequired(true)` (API 28+) and is non-exportable.
  4. Spike, owner android-native-dev: benchmark PDv2 reference = slow-hash(HMAC) (PBKDF2 or Argon2id tuned to ~30–50 ms) on the PD-019 path. Adopt only if PD-019 AC5 (T-dup < 200 ms p95 on an entry-level phone) still holds [PILOT]. Decision recorded in an ADR.
- **PD-062** Memory-only buffers zeroed, no temp files, verified on a distributed build after a force-stop. [PILOT]. §5.B.2–3. (App-wide `FLAG_SECURE` and no recents preview moved to PD-025; PD-062 re-verifies them on the distributed build.)
- **PD-063** Agent PIN, inactivity auto-lock, screen wiped on background. Plus the V0.3 gate: 200 fictitious registrations (median/p95, corrections, dup with/without dashes, no plaintext in DB/logs/storage/backup). T-reg, T-rate [PILOT]. §5.B.5, §5.C.

---

## Epic V0.4 — Multi-device, draw, Live (Later, Draft)
Multi-device exchange is by encrypted file shared through any channel (D-5). Files transit third-party apps and servers, so every file is treated as hostile on import and as public in transit. Only PD-077 is blocked by OQ-2.

- **PD-070** Local auth for admin/agent/supervisor. One authoritative device per event. Admin registers as A01. Reasoned corrections/invalidations. §6.1.
- **PD-071** QR pairing (ephemeral key + fingerprint) shown on the admin device, up to 10 devices, revoke. Pairing establishes the event exchange keys (encryption + per-device signing) over the authenticated channel. HMAC key distribution: see OQ-16 / P-1. §6.2. Deps: PD-024 (implements its amended design: native only, mandatory two-sided SAS, single-use 2-min QR1, admin copy destroyed at close, revocation by sequence, re-pair to rotate K_enc, K_ref non-rotatable).
- **PD-074** Exchange batch format + import validator (pure, CI-testable with fake keys). As an **admin**, I want a batch format that carries only pseudonymized data and that my device validates before writing anything, so that files passing through WhatsApp or email expose nobody and cannot corrupt the event. §6.3–6.4, §7 (Données minimales). Deps: PD-007, PD-019. Draft criteria:
  1. Given a batch, then its payload holds only: event id, issuer device code, sequence range, operation ids, HMAC references, birth year, ticket numbers, reason codes and business fields. No full or partial ID (suffix excluded until OQ-7), no name (excluded even if the event opted into public names, until OQ-17), no full date, no MRZ/OCR text, no image.
  2. Given a batch, then it is encrypted and authenticated end-to-end (AEAD with the event key) and signed by the issuer device key from PD-071. The header readable without the key reveals nothing beyond a format version and an opaque id.
  3. Given an import, when event, issuer, signature, integrity or sequence fails, or the issuer is revoked, or the event is closed (late), then the batch is rejected as a whole with a reason code and nothing is written.
  4. Given the same batch imported twice, or an older batch after a newer one, then the second import has no effect and is reported as `replay`.
  5. Given a sequence gap, then the valid part is accepted only if the format allows it (lead-dev decides in ADR) and the gap is reported as `missing_sequence`.
  6. Given the PD-020 scanner run on generated batch plaintext and ciphertext, then it reports zero hits.
  Review M5 criteria (supersede AC2 where stricter; the crypto spec goes in an ADR reviewed by security-reviewer). Deps added: PD-024.
  7. Given a batch, then it is sign-then-encrypt: the issuer's per-device signing key signs version, message type, event id, device code, sequence range, operation ids and payload hash; the result is encrypted with AES-256-GCM using the cleartext header as associated data.
  8. Given the cleartext header, then it holds only the format version and a random file id: no event id, key id, device code or count. The importer finds the event by trial decryption.
  9. Given sequences, then each device's sequence is strictly monotonic. Re-importing an operation id with identical content is a no-op; the same operation id with different content rejects the batch and raises a flag for the supervisor.
  10. Given a revoked device, then revocation is by sequence: operations up to the last accepted sequence stay, anything later is rejected.
  11. Given an admin index batch, then it is signed by the admin signing key with an epoch number, and an agent device rejects an epoch lower than or equal to the one it holds (rollback protection).
  12. Given an incoming file, then its size is checked against a cap before any decryption, the format uses no compression, and references carry a format version so a PDv2 slow-hash reference (PD-061 AC4) can be introduced.
  13. (L1) Given batch files, then ciphertext length is padded to size buckets.
- **PD-075** Export via Android share sheet. As an **agent**, I want to send my new registrations to the admin device in one gesture through any app I have, so that duplicates across devices are caught without Internet in our app. `ACTION_SEND` through a `FileProvider` URI, no `INTERNET` permission. The file name is opaque (format prefix + random id, no event name, person data or date of birth). Exports cover everything since the last acknowledged sequence. The shared file is ciphertext only and is deleted per P-3 (OQ-18, pending owner): not on share return, but by a sweep at app start/resume, on the next export, after a 15-min TTL and at event close/purge. The admin device can export the consolidated HMAC reference index in the same format, so agents can detect duplicates registered on other devices. §6.3. Deps: PD-071, PD-074. Review additions: (L1) the share intent sets no `EXTRA_SUBJECT`/`EXTRA_TEXT` and uses a generic MIME type; the user guide documents that third-party apps may retain the file. (L5) The agent-side copy of the admin index holds only reference, ticket number and origin device. (P-3) File lives in `noBackupFilesDir/exports/<random>`, served by a non-exported `FileProvider` with a read-only grant; USB export uses `ACTION_CREATE_DOCUMENT`; QA test: export → force-stop → restart leaves no file after the sweep.
- **PD-076** Import via "open with" and file picker. As an **admin**, I want to open a received batch from WhatsApp, email, USB or Bluetooth and see what was accepted or rejected, so that I can merge without a network. The content URI is read as a stream, with no copy to disk. Validation is PD-074. The result screen shows counts and reason codes only. The intent filter declares the batch MIME type, never `*/*` (review M5). §6.3–6.4. Deps: PD-074.
- **PD-072** Merge and closure. A canonical ID maps to one participant (same HMAC reference). Conflicts, missing sequences and absent final batches are reported. The closure report and the supervisor-only closure exception have a logged reason. Gate: file-based exchange instead of the §6.7 isolated router: Android to Android via share sheet, replay by file, revoked device, two divergent records, absent agent, a duplicate registered on two devices at the same time, and a merge of 2,000 registrations from 10 devices [PILOT]. §6.4, §6.7. Deps: PD-076.
- **PD-073** Draw from a locked snapshot whose hash is shown before the draw. `SecureRandom`, per-person cap, prize stock, result saved before display. Read-only Live showing the ticket number only by default, on the admin screen or by HDMI mirroring. Serving Live to a browser over LAN is part of PD-077. §6.5–6.
- **PD-077** Continuous LAN sync (push on validation, resume from last ack, HMAC index rebroadcast) and LAN-served Live, on the same import path as PD-076. **Blocked by OQ-2.** §6.3, §6.6.

## Epic V1 — Field validation (Later, Draft)
- **PD-080** Data minimization audit, an independent witness recomputing the draw hash, encrypted backup restore, device loss, purge at end of retention, R8/signature check/root warning, native dependency audit. §7. Needs OQ-5. Review additions: (H1) the signature check pins the release certificate SHA-256 from PD-081; (L4) R8 enabled on the field build with keep rules verified by the full test suite; (L1) purge is crypto-shredding: deleting all event keys (P-1) makes every DB row and every batch copy left in third-party apps unreadable.
- **PD-081** Dress rehearsal (varied devices, indoor/outdoor light, no Internet), bilingual agent/admin manual, incident procedure, signed APKs (real field signing key, generated and held outside the repo and CI; custody procedure documented; required before any device sees a real card, see PD-008 AC5), replay of this backlog's acceptance criteria (T01–T26 do not exist, D-4) + the §7 additions, legal authorization. [PILOT]. §7. Needs OQ-3 (legal confirmation).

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

## Proposed decisions (security review) — awaiting owner confirmation
Not final. Stories that depend on them may be refined against them but cannot be marked Ready on that basis until the owner confirms.

- **P-1 (answers OQ-16)** Accept a shared per-event key distributed at QR pairing, with amendments:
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
| OQ-3 | *Partly answered by D-6 (16, provisional, configurable).* Still open: legal confirmation of the majority age; confirm or change the proposed defaults (reference date = event day, `leapDayRule = mar1`); participant information. | Owner / legal | PD-081 (PD-018 not blocked: it uses the defaults) |
| OQ-4 | Expired-card rule (refuse / warn / grace period) and the default per-person cap. | Owner | PD-060 |
| OQ-5 | Retention period and purge procedure for references, birth years and business fields. | Owner / legal | PD-080 |
| OQ-6 | POC identifier structure and dedup rules versus CNIC/NICOP. | Owner (NADRA source) | PD-052 |
| OQ-7 | What exactly is the "suffixe" stored per PLAN §7 (which digits, how many, what for)? | Owner | DATA_MODEL, PD-061 |
| OQ-8 | Label text and layout of fully Urdu fronts, and of older Teslin CNIC/NICOP/POC. Layout notes only, no images. | Owner | PD-050 |
| OQ-9 | Does the 13-digit ID carry a check digit or semantic digits that we may validate? Until a NADRA source is confirmed, we validate format only. | Owner (NADRA source) | PD-011 |
| OQ-10 | Is the 13-digit ID always in the TD1 line-1 optional field on Smart NICOP (observed on one card)? Do POC MRZs differ? | Owner | PD-015 |
| OQ-11 | ~~Reserved test ID range?~~ **Resolved by D-7**: prefix `99999-`. | — | — |
| OQ-12 | Which entry-level and mid-range phone models will the pilot use, and who runs pilot verification? | Owner / event-admin | All [PILOT] criteria |
| OQ-13 | Ticket number format (per-device prefix such as `A01-0001`?) and printing requirement. | Owner | PD-019 output, PD-060 |
| OQ-14 | Location and usage authorization of the 14 NADRA faces and of any "spécimen officiel autorisé" for emulated-camera tests. | Owner | PD-031, PD-032 |
| OQ-15 | Which fields are "essential" (blocking when uncertain)? Proposed: ID and DOB, plus relation and name if public display opt-in is used. | Owner | PD-016 AC3, PD-037 |
| OQ-16 | Cross-device duplicate detection needs the same per-event HMAC key on every paired device, otherwise references differ. PD-061 says "never exported". Do we transfer the HMAC key once at QR pairing (wrapped, Keystore-imported, never in a batch file), or use another scheme? **Security review recommends P-1; awaiting owner.** | Owner decides | PD-024, PD-061, PD-071, PD-074, PD-075 |
| OQ-17 | If an event opts into public names, may names ever travel in batch files (through third-party apps)? PO proposal: no. Names stay on the registering device, and the public display uses ticket numbers or names entered on the admin device. **Security review recommends P-2; awaiting owner.** | Owner | PD-074 AC1, PD-073 |
| OQ-18 | Writing the shared export file (ciphertext, no PII) to app-private storage for `FileProvider`: is that compatible with the "no temp files" invariant, given immediate deletion after sharing? **Security review recommends P-3 (15-min TTL sweep, invariant amendment); awaiting owner.** | Owner | PD-075 |
| OQ-19 | How many district/area prefixes does the 13-digit ID use, and are they public? Determines how fast a leaked K_ref can be brute-forced (review H2) and whether the PDv2 slow-hash reference is needed. Never guessed; NADRA source required. | Owner (NADRA source) | PD-061 AC4 |
| OQ-20 | Who generates and holds the real field signing key (PD-081), and when? It is needed before **any** device scans a real card, including the pilot (PD-008 AC5), so it may have to be pulled ahead of the rest of PD-081. | Owner + lead-dev | Pilot with real cards, PD-080 |
