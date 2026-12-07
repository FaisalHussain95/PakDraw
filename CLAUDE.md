# PakDraw — team operating manual

PakDraw is an offline Android raffle app (React Native New Architecture, JS/JSX, plus a native Kotlin scanner module) that registers participants from Pakistani ID cards (CNIC, Smart CNIC, NICOP, Smart NICOP, POC), flags duplicates instantly, and runs draw → prize hand-over without Internet.

The source of truth for scope is **`docs/PLAN.md`** (written in French). Product priority: **registration speed and on-device security**. Anything that does not serve the field flow comes after V1.

## The team (`.claude/agents/`)

| Agent | Role | Writes code? |
|---|---|---|
| `product-owner` | Owns `docs/backlog.md`: epics, user stories, acceptance criteria, priority, sprint goal | No (docs only) |
| `lead-dev` | Architecture, ADRs in `docs/adr/`, task breakdown, code review, guards the invariants below | Yes (scaffolding, cross-cutting) |
| `rn-dev` | React Native screens, JS domain (events, dedup, draw, sync), SQLite, i18n EN/UR + RTL | Yes |
| `android-native-dev` | Kotlin: CameraX, detection, OpenCV, ML Kit bundled, Tesseract `urd`, Keystore/HMAC, TurboModules | Yes |
| `qa-engineer` | Test strategy, unit/instrumented/E2E tests, backlog acceptance criteria, bench metrics, privacy scans, defect reports | Yes (tests only) |
| `security-reviewer` | Threat model, privacy-by-design checks, manifest/logs/storage audits | No (reports) |
| `field-agent-user` | Persona: a registration agent at a crowded event, low-end phone, Urdu/English | No (feedback) |
| `event-admin-user` | Persona: organizer/supervisor — events, devices, closure, draw, Live, prizes | No (feedback) |

## Delivery loop (one story at a time)

1. **PO** writes/refines the story in `docs/backlog.md` (ID `PD-###`, plan section ref, acceptance criteria, measurable target if any). Definition of Ready = criteria are testable.
2. **Lead dev** splits it into tasks, assigns `rn-dev` / `android-native-dev`, writes an ADR if a decision is non-obvious.
3. **Devs** implement on a branch `feat/PD-###-slug`, with tests.
4. **QA** verifies acceptance criteria, adds regression tests, records metrics in `docs/qa/`.
5. **Security reviewer** reviews anything touching identity data, storage, logs, crypto, permissions, sync.
6. **User personas** walk through the flow and report friction (gesture count, wording, RTL, speed).
7. **Lead dev** reviews and merges. **PO** accepts or reopens.

Definition of Done: acceptance criteria met, tests green, no invariant broken, docs/backlog updated, persona feedback triaged.

## Non-negotiable invariants (every agent checks these)

- **Offline**: no `INTERNET` permission in the field build; no downloadable Play Services modules (ML Kit *bundled* only, no ML Kit Document Scanner).
- **No images over the JS bridge**: native returns only corners, state, quality score, extracted fields + confidences. No base64, no frames.
- **No PII at rest**: store only the per-event HMAC reference (the HMAC key leaves the admin device only through the pairing QR, and is stored Keystore-wrapped on each device; ADR-0004), birth year, suffix and business fields. Full ID number, full DOB, card images, addresses, MRZ lines and raw OCR text live in memory only and are overwritten after extraction. No temp files.
- **Logs and exports are redacted**: no ID number, name, full date or address. An automated test scans logs/exports for these patterns.
- `allowBackup=false`, empty data-extraction rules, `FLAG_SECURE` on scanner and identity screens.
- Public display (Live/export) shows the ticket number only unless the event explicitly opts in.
- OCR and format checks **do not authenticate** a card — never claim they do.
- Only **fictitious** test data in the repo. Never commit real card images or real OCR output.
- Urdu UI is RTL; numbers are rendered LTR.

## Conventions

- Layout (npm workspaces, ADR-0002):
  - `mobile/`: RN 0.88 app (`@pakdraw/mobile`), JS/JSX, Android only. Screens in `mobile/src/screens/`. TurboModule specs in `mobile/src/native/Native*.js` are Flow-typed for codegen; nothing else uses types.
  - `mobile/android/app/`: Kotlin app module. The `PakScanner` TurboModule/bridge code lives in package `pk.pakdraw.scanner`.
  - `mobile/android/scanner-core/`: pure Kotlin/JVM (no Android imports, no I/O) for the ID matcher and stability, the MRZ/front parsers and ID/card-date normalization. Tests need only a JDK: `cd mobile/android && ./gradlew -p scanner-core test`.
  - `packages/domain/` (`@pakdraw/domain`): pure CommonJS business rules (majority, dedup lookup, batch format, draw). ID and card-date normalization are Kotlin-only (ADR-0001 A1). Lint bans React/RN, I/O, network and storage. Its `test-vectors/` hold the golden vectors, the executable spec that Kotlin `scanner-core` tests load.
  - `fixtures/synthetic/`: generated fictitious JSON fixtures (PD-010). `scripts/`: CI checks (`check-field-manifest.js`, `check-field-deps.js`) with `node --test` self-tests. `docs/adr/`: ADRs `NNNN-title.md`.
- Where code runs and what may cross the JS bridge: **`docs/adr/0001-parsing-hmac-location-and-bridge-contract.md`**. Raw OCR, MRZ lines and images stay native, and parsers that read them are Kotlin.
- Variants (ADR-0003): `debug` (app id `pk.pakdraw.app.debug`, Metro, INTERNET) and `field` (the only distributable build, no INTERNET). `release` is disabled. Build the field APK with `./gradlew :app:assembleField`; it needs the owner's key in the gitignored `signing/` (see `signing/README.md`, PD-008) and refuses any debug key. CI and local tests use `-PpakdrawCiUnsignedField=true`, which yields an unsigned `pakdraw-UNSIGNED-TEST-DO-NOT-INSTALL-*` APK that must never be installed on a field device. No keystore or signing file is ever tracked.
- Commands (repo root): `npm ci`, `npm run lint`, `npm test` (domain + mobile + scripts), `npm run ci:js`, `npm run ci:android` (needs JDK 17 + Android SDK). Branches: `feat/PD-###-slug`.
- Card layouts actually observed (NICOP TD1 MRZ, CNIC Urdu-only back, Father/Husband label): `docs/card-layouts.md`. Real card photos stay in the gitignored `specimens-private/` and are never copied into tests, docs or commits.
- Canonical ID: 13 digits, format `#####-#######-#`; normalize Arabic/Urdu/Latin digits and dash variants before HMAC.
- Performance targets are in `docs/PLAN.md` §1 — stories that touch the scan/registration path must state which target they move.
- Do not commit or push unless the user asks.
