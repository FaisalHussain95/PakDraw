# Security review — Sprint 0

Reviewer: security-reviewer. Recorded by: product-owner (2026-12-07). Scope: Sprint 0 commit `086b8e1` (scaffold, field variant, CI scripts, ADR-0001/0002/0003). Backlog mapping in `docs/backlog.md` (decision D-8).

## HIGH

### H1 — Field APK signed with the public debug keystore
- `mobile/android/app/build.gradle:42-48,73`, `mobile/android/app/debug.keystore` (password `android`, public RN template key).
- Anyone can sign a malicious "update" that installs over a field build. It inherits the DB and the use of the Keystore keys, and can add `INTERNET` back. This makes the PD-080 signature check meaningless.
- Fix: a Gradle check fails `assembleField` with the debug certificate unless an explicit CI-test flag is set and the output has a non-distributable name. A real signing key (PD-081) is required before any device sees real cards. PD-080 pins the release certificate SHA-256. CI stays artifact-free.
- Backlog: **PD-008** (Now), PD-080, PD-081.

### H2 — Leaked K_event makes all references reversible
- HMAC costs about 2 SHA-256 compressions. The full 10^13 space falls in about 15-20 min on one GPU, and in seconds if district prefixes are known.
- Fix (PD-061): require TEE/StrongBox (check `KeyInfo` security level) or a logged admin exception; require a secure lock screen (`isDeviceSecure`); `setUnlockedDeviceRequired(true)` on K_ref, K_enc and the DB key. Optional PDv2 reference = slow-hash(HMAC) (PBKDF2/Argon2id, ~30-50 ms), to benchmark against T-dup (< 200 ms).
- Backlog: PD-061, PD-074 AC (versioned reference), OQ-19.

### H3 — ADR-0001 §6 pairing design
- (a) Rogue-admin QR hijack: require a SAS derived from the transcript hash and confirmed on both devices; QR1 single-use with a 2-min TTL; AEAD associated data binds transcript, event, device and expiry.
- (b) `WrappedKeyEntry` cannot import an ECDH-derived key. Use `SecretKeyEntry` with zeroed buffers, or a real RSA secure import. Do not claim both.
- (c) The admin's retained wrapped copy must be auth-bound, usable only during a pairing window, and destroyed at event close.
- (d) Pairing runs fully native. ADR-0001 §4 must be amended.
- Backlog: **PD-024** (Next), PD-071, P-1.

## MEDIUM

### M1 — `scripts/check-field-manifest.js` is a denylist
- Switch to a permission allowlist (CAMERA, VIBRATE, USE_BIOMETRIC, ...). Enforce `device_*` domains in data-extraction rules. Check exported components (only `MainActivity`; providers `exported=false`). Assert no `testOnly` / `hasFragileUserData`. Check the final APK as well as the merged manifest.
- Backlog: **PD-021** (Now).

### M2 — `scripts/check-field-deps.js` precision
- Likely false positives on bundled ML Kit (`play-services-mlkit-text-recognition-common`, `firebase-components`); misses `com.google.android.datatransport` telemetry.
- Fix: exact-coordinate allowlist; remove datatransport components. Pilot: inspect the app data dir after 50 scans.
- Backlog: **PD-022** (Now).

### M3 — `FLAG_SECURE` not implemented
- Set it app-wide in `MainActivity.onCreate` plus `setRecentsScreenshotEnabled(false)` on API 33+. Live is the only exception, and it shows nothing private. In-app numeric keypad for ID entry; autofill, autocorrect and personalized learning off on other fields.
- Backlog: **PD-025** (Next), PD-038, PD-062.

### M4 — Console logging allowed
- `.eslintrc.js:47` allows `console.warn/error`. Ban all console in app code, route through the PD-020 logger, strip from the field bundle, lint-ban `android.util.Log` in `pk.pakdraw.*`, include logcat in the PD-020 scan.
- Backlog: **PD-023** (Now), PD-020.

### M5 — Batch crypto spec (D-5) for PD-074
- Per-device signing keys, sign-then-encrypt. The signature covers version, message type, event id, device code, sequence range, operation ids and payload hash.
- AES-256-GCM with the cleartext header as AD. Header = version + random file id only (no event or key id; trial decryption).
- Per-device monotonic sequence; idempotent per operation id; same operation id with different content gives reject + flag. Sequence-based revocation. Admin index signed with an epoch (rollback protection).
- Size cap before decryption, no compression, intent-filter MIME not `*/*`.
- Backlog: PD-074, PD-076.

## LOW
- L1 Batch metadata: pad sizes, no `EXTRA_SUBJECT`/`EXTRA_TEXT`, generic MIME, opaque name, document third-party retention; crypto-shredding at purge. Backlog: PD-075, PD-080.
- L2 Ban `Linking.openURL` with http(s) in app code. Backlog: PD-023.
- L3 The duplicate check is a membership oracle: rate-limit manual lookups, count-only audit. Backlog: PD-038.
- L4 R8 is off. Backlog: PD-080.
- L5 Agent-side index holds reference, ticket and origin device only. Backlog: PD-075.

## Sound (no action)
`INTERNET` removal; backups off including device transfer; field build non-debuggable; `release` disabled; network globals banned; CI publishes nothing; base64url references.

## Recommendations on open questions (awaiting owner)
Recorded in `docs/backlog.md` as proposed decisions P-1 (OQ-16), P-2 (OQ-17), P-3 (OQ-18), including the proposed invariant texts. Not final until the owner confirms.

## Not checked
- No build, APK or device was examined.
- ML Kit transitive dependencies were assessed from memory, not from a resolved graph.
- The number of NADRA district prefixes is unknown (affects the H2 estimate; OQ-19).
