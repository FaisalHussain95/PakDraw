# Architecture decision records

Format: `NNNN-title.md` with Context, Decision, Consequences. Owner: lead-dev. Security-relevant ADRs need security-reviewer sign-off.

| ADR | Title | Status |
|---|---|---|
| [0001](0001-parsing-hmac-location-and-bridge-contract.md) | Where parsing and HMAC run; JS ↔ native bridge contract | Accepted, amended 2026-12-07 (A1: normalization Kotlin-only) and 2026-12-08 (A2: §6 OQ-16 superseded by ADR-0004, key/bridge/error rules). §6 OQ-18 proposal awaiting owner; A2 security review passed with follow-ups (applied); A3 (2026-12-08: `IdConsensus` caller contract, scanner file access, open PD-050 datapath decision) security review passed with follow-ups (applied) |
| [0002](0002-monorepo-layout-and-toolchain.md) | Monorepo layout and JS toolchain | Accepted |
| [0003](0003-build-variants-debug-field.md) | Build variants `debug` / `field` | Accepted, amended 2026-12-07 (PD-008 field signing; security review passed with follow-ups) |
| [0004](0004-event-keys-and-device-pairing.md) | Event keys, admin/agent modes and device pairing | Proposed, pending security-reviewer |

Upcoming: camera preview Fabric view + CameraX threading (PD-033), SQLite library and DB encryption (PD-061), Keystore keys and pairing crypto (PD-061/PD-071, after OQ-16), batch file format and signing (PD-074), Tesseract `urd` packaging and model preloading (PD-050).
