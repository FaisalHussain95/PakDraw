# Architecture decision records

Format: `NNNN-title.md` with Context, Decision, Consequences. Owner: lead-dev. Security-relevant ADRs need security-reviewer sign-off.

| ADR | Title | Status |
|---|---|---|
| [0001](0001-parsing-hmac-location-and-bridge-contract.md) | Where parsing and HMAC run; JS ↔ native bridge contract | Accepted, amended 2026-12-07 (A1: normalization Kotlin-only) and 2026-12-08 (A2: §6 OQ-16 superseded by ADR-0004, key/bridge/error rules). §6 OQ-18 proposal awaiting owner; A2 security review passed with follow-ups (applied); A3 (2026-12-08: `IdConsensus` caller contract, scanner file access, open PD-050 datapath decision) security review passed with follow-ups (applied); A4 (2026-12-08: `PakEvent`/`PakStore`/`PakAuth`, `onPairing`, view props, new codes, receipt) **Accepted** 2026-12-08 (security-reviewed) |
| [0002](0002-monorepo-layout-and-toolchain.md) | Monorepo layout and JS toolchain | Accepted |
| [0003](0003-build-variants-debug-field.md) | Build variants `debug` / `field` | Accepted, amended 2026-12-07 (PD-008 field signing; security review passed with follow-ups) |
| [0004](0004-event-keys-and-device-pairing.md) | Event keys, admin/agent modes and device pairing | **Accepted** 2026-12-08 (security-reviewed), revision 2: four-QR pairing with commitment (SR-H1 closed), monotonic deadlines, device-credential `K_wrap`, signed config, PINs, snapshot hash, final-batch receipt (PD-093), owner decisions D-38…D-41 |
| [0005](0005-encrypted-storage-pakstore.md) | Encrypted storage: SQLCipher behind `PakStore` | **Accepted** 2026-12-08 (security-reviewed) |
| [0006](0006-qr-and-camera-views.md) | QR rendering and scanning; native camera and QR views | **Accepted** 2026-12-08 (security-reviewed); ML Kit telemetry kept (D-41) |

Upcoming: card-scanner CameraX pipeline details (PD-033; view props fixed by ADR-0006), batch file format (PD-074; crypto in ADR-0004 §9), admin import/merge/draw `PakStore` methods (PD-072…PD-088, ADR-0001 amendment), Tesseract `urd` packaging and model preloading (PD-050).
