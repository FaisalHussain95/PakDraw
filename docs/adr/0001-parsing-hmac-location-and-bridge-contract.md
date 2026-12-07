# ADR-0001: Where parsing and HMAC run; the JS ↔ native bridge contract

- Status: **Accepted** (lead-dev). §6 (OQ-16, OQ-18) holds **proposals** that wait on security-reviewer and an owner decision.
- Date: 2026-12-07
- Story: PD-007. Affects PD-003, PD-011…PD-020, PD-033…PD-038, PD-061, PD-071…PD-076.
- Review: security-reviewer (required: identity data, crypto, bridge).

## 1. Context

- PLAN §3 and CLAUDE.md: image processing stays native. React Native receives only "corners, state, quality score, extracted fields + confidences". No base64 and no frames. The lead-dev review rule also blocks **raw OCR text** going to JS.
- The backlog wrote the parsers (PD-011…PD-019) as provisional JS stories. Raw OCR blocks and MRZ lines are the parsers' *input*, so a JS parser would require raw OCR on the bridge.
- Targets: T-fields (< 1.5 s mid-range / < 3 s entry-level after capture), T-dup (< 200 ms from stable ID to verdict), T-detect (8–10 fps analysis).
- The HMAC key is per event and lives in the Android Keystore (PLAN §5.B.1), so the HMAC can only be computed in native code.
- CI must test all of this without a device.

## 2. Decision: where each function runs

| Function | Story | Runs in | Owner | Reason |
|---|---|---|---|---|
| ID candidate search in OCR text and stability across frames | PD-012, PD-034 | **Kotlin** `scanner-core` | android-native-dev | Runs at 8–10 fps on raw OCR from the analysis stream. Crossing the bridge per frame would put raw text in JS and add JS-thread load. |
| TD1 MRZ structural parse, check digits | PD-014 | **Kotlin** `scanner-core` | android-native-dev | MRZ lines must not cross the bridge. |
| NICOP MRZ to identity fields | PD-015 | **Kotlin** `scanner-core` | android-native-dev | Same reason. |
| Front parser (label-anchored, geometry) and Father/Husband | PD-016, PD-017 | **Kotlin** `scanner-core` | android-native-dev | Its input is raw OCR blocks with boxes. Parsing next to OCR avoids serializing blocks (T-fields) and keeps raw text native. |
| Canonical ID normalization | PD-011 | **JS reference** in `packages/domain` + **Kotlin port** in `scanner-core` | rn-dev (JS + vectors), android-native-dev (port) | JS needs it for manual entry (PD-038) and edits on the confirmation screen. Kotlin needs it inside the parsers. Both are tested against the same golden vectors (§3). |
| Card date normalization | PD-013 | **JS reference** + **Kotlin port** | rn-dev, android-native-dev | Same as PD-011: dates are edited in JS and parsed in Kotlin. |
| Exact age of majority | PD-018 | **JS** `packages/domain` | rn-dev | Runs on the *confirmed* DOB, which the agent may have edited, together with the event configuration, which is JS-side. Pure and trivially testable. |
| HMAC reference | PD-061 | **Native** (Keystore `HmacSHA256`, non-exportable key) | android-native-dev | The key never leaves the Keystore. |
| Duplicate lookup | PD-019 | **JS** `packages/domain` logic + SQLite index (app) | rn-dev | Operates on references only. `hmacProvider` is injected: Keystore-backed in the app, deterministic fake in CI. |
| Batch format and import validator | PD-074 | **JS** `packages/domain`, crypto injected | rn-dev (+ native crypto by android-native-dev) | Pure and CI-testable. AEAD and signatures are done natively with Keystore keys. |

`scanner-core` (`mobile/android/scanner-core/`) is a **standalone pure Kotlin/JVM Gradle build**: no Android imports, no I/O, no logging of values. Its tests run with a JDK only (`./gradlew -p scanner-core test`), so CI covers the parsers without an emulator. The app module consumes it through a Gradle composite build.

### Timing rationale
- **T-dup**: once the ID is stable, native computes the HMAC with the active event key and emits `idStable { ref }`. JS then does one indexed SQLite lookup by `ref`. The budget is Keystore HMAC (expected tens of ms on entry-level, **to measure**, PD-019 AC5) + lookup (< 20 ms CI proxy) + render. The duplicate alert can show *before* the full-resolution capture and its OCR finish (PLAN §5.A.1).
- **T-fields**: OCR → parse → fusion run back to back on the native OCR executor. Only the final proposal (a few hundred bytes) crosses the bridge once.

## 3. Keeping the two normalization implementations identical

- Golden vectors live in `packages/domain/test-vectors/*.json` (format in its README). The JS implementation is the reference.
- Jest and the `scanner-core` tests both run every vector. The `pakdraw.testVectorsDir` system property points Kotlin at the same folder. A case added on one side breaks the other until it is ported.
- PD-010 synthetic fixtures (`fixtures/synthetic/`, JSON only) are read by Kotlin parser tests through `pakdraw.fixturesDir`.

## 4. Bridge contract (normative)

TurboModule `PakScanner`, spec `mobile/src/native/NativePakScanner.js` (Flow, codegen). Camera preview: Fabric native component `PakCameraView`, which hosts CameraX `PreviewView`. It takes props only (`active: boolean`, `torch: boolean`) and carries **no data**. All data flows through the TurboModule, keyed by `sessionId`. The detailed camera ADR comes with PD-033 and must not change this section.

### 4.1 JS → native

| Method | Returns | Notes |
|---|---|---|
| `getInfo()` (sync) | `{ moduleVersion: string, newArch: boolean }` | PD-003. Nothing else. |
| `preload()` | `Promise<{ latin: boolean, opencv: boolean, urdu: 'idle'\|'loading'\|'ready'\|'failed' }>` | Called from the Event screen (PLAN §3). Idempotent. |
| `ensureEventKey(eventId: string)` | `Promise<{ created: boolean, strongBox: boolean }>` | PD-061. |
| `startSession({ eventId: string, face: 'front'\|'back', autoCapture: boolean })` | `Promise<{ sessionId: string }>` | `eventId` selects the HMAC key. |
| `captureNow(sessionId)` / `stopSession(sessionId)` / `setTorch(on: boolean)` | `Promise<void>` | Manual shutter always available. |
| `hmacReference(eventId: string, canonicalId: string)` | `Promise<string>` | Manual entry and edited IDs. Input must already be canonical (`#####-#######-#`), otherwise it rejects with `E_NOT_CANONICAL`. |

### 4.2 Native → JS events (codegen `EventEmitter`)

- `onFrame`, throttled to **≤ 10/s**:
  `{ sessionId, state: 'searching'|'card'|'stable'|'capturing'|'frozen', corners: [{x,y}×4] | null /* normalized 0..1 */, quality: number /* 0..1 */, hints: Array<'move_closer'|'hold_still'|'glare'|'tilt'|'too_dark'> }`
- `onIdStable`: `{ sessionId, ref: string, frames: number }`. **`ref` only: no ID digits.**
- `onResult`:
  ```
  { sessionId, face, family: 'cnic'|'nicop'|'poc'|'unknown',
    overall: 'ok'|'blocked_essential_uncertain'|'conflict'|'manual_review',
    ref: string | null,
    fields: { identityNumber, name, nameUrdu, relationType, relationName, gender,
              countryOfStay, dateOfBirth, dateOfIssue, dateOfExpiry }
      // each: { value: string|null, confidence: number, status: 'proposed'|'uncertain'|'missing'|'confirmed',
      //         source: 'front'|'mrz'|'fused', corrected: boolean }
      // dates as 'YYYY-MM-DD'; identityNumber canonical; relationType 'father'|'husband'|'unknown'
    mrz: { present: boolean, checks: { documentNumber, dateOfBirth, dateOfExpiry, composite: 'valid'|'invalid'|'absent' } },
    timings: { detectMs, captureMs, ocrMs, parseMs } }
  ```
- `onError`: `{ sessionId, code }`. A code only, never a value or a message that contains one.

### 4.3 What may cross the bridge

| Data | Crosses? |
|---|---|
| Corners, state, quality, hints, timings | Yes |
| HMAC `ref` (base64url, no padding, 43 chars) | Yes |
| Parsed fields above, including full ID, names and full dates | Yes, **only in `onResult`**, because the agent must see them to confirm (PLAN §5.A.2) |
| Images, frames, bitmaps, base64, image file paths/URIs | **Never** |
| Raw OCR text or blocks, MRZ lines, document number, addresses, the 12-digit serial, the ghost number | **Never** |
| Cities (PD-051, later) | City names only, when the event requires them. Never the full address. |
| Bench (PD-032, debug variant only) | Aggregated metrics only, through a method that exists only in `src/debug` |

Any change to this section needs a new ADR or an amendment, plus security-reviewer approval. Reviewers block any spec method that accepts or returns `string` data whose meaning is an image, path or raw text.

### 4.4 HMAC reference format
`ref = base64url_nopad(HMAC-SHA256(K_event, "PDv1|" + canonicalId))`, where `canonicalId` is `#####-#######-#` in ASCII digits.
- The `PDv1|` prefix versions the scheme.
- base64url rather than hex: 64 hex characters often contain 13 consecutive decimal digits (about 10 % per reference), which would trip the PD-020 PII scanner. Base64url makes that negligible.

### 4.5 Memory-only handling
- **Native**: `ImageProxy.close()` and `Mat.release()` in `finally`, with `STRATEGY_KEEP_ONLY_LATEST`. Analysis runs on a dedicated single-thread executor and OCR/parse on a separate bounded executor, never on the UI or JS thread. OCR results are dropped after parsing. HMAC input `ByteArray`/`CharArray` buffers are zeroed after `doFinal`. No file I/O in the module (PD-003 AC4). Exceptions crossing the bridge carry codes only.
- **JS**: identity fields live only in the confirmation screen's state. They are never in navigation params, persisted stores or logs (ESLint `no-console`, PD-020 logger). State is cleared on validate, cancel and `AppState` background. Only `ref`, birth year, ticket and business fields are written to SQLite (suffix waits on OQ-7).
- **Residual risk (accepted, documented for security-reviewer)**: JS and Kotlin `String`s are immutable and cannot be zeroed. They are released to the GC. Mitigations: short lifetime, `FLAG_SECURE`, wipe on background, no persistence.

## 5. Multi-device (PD-007 AC3)

V0.4 exchange uses **encrypted, signed batch files** through the Android share sheet (`ACTION_SEND`) and "open with" / file picker (D-5). This needs **no `INTERNET` permission**. LAN sync and LAN-served Live are **out of scope** until OQ-2 is decided (PD-077).

## 6. Proposals for security-reviewer (not decisions)

### OQ-16: shared per-event HMAC key vs "never exported" (PROPOSAL)
Cross-device duplicate detection needs identical references, so every device of an event must use the same `K_event`. Options:
1. **Plaintext IDs re-keyed on the admin device**: rejected, because full IDs would travel in batch files.
2. **Online/OPRF scheme**: rejected, because there is no network.
3. **Proposed: one key per event, distributed once at QR pairing, wrapped, never in a batch file.**
   - The admin device generates `K_event` (32 bytes, `SecureRandom`). It imports the key into its Keystore as a non-exportable HMAC key. It also keeps one copy wrapped under a non-exportable Keystore AES-GCM wrapping key, so that it can pair devices later (up to 10).
   - Pairing uses two QR codes. (a) The agent device shows its ephemeral X25519/P-256 public key. (b) The admin scans it, derives a shared key with ECDH + HKDF, and shows a QR with `K_event` and the event exchange keys AEAD-wrapped under that shared key, plus a fingerprint that both screens display. The agent unwraps the key, imports it into its Keystore as non-exportable (`WrappedKeyEntry` secure import on API 28+, `SecretKeyEntry` otherwise), and zeroes its buffers.
   - Rewrite the invariant as: *"The per-event HMAC key never leaves a device except once, wrapped, to a paired device of the same event, over the pairing channel. It is never in a batch file, log, export or backup."*
   - Risks to accept or mitigate: the 13-digit ID space is small, so anyone holding `K_event` can brute-force every reference. Secrecy of the key is therefore the whole protection, and each copy (≤ 11 devices) widens exposure. Revoking a device cannot rotate the key, because rotation would mean re-keying references without the plaintext. Mitigations: per-event keys deleted at event purge (OQ-5), StrongBox when available, the agent PIN (PD-063), and a short event lifetime.

### OQ-18: encrypted export file in private storage vs "no temp files" (PROPOSAL)
- **Preferred**: share without a file. A custom `ContentProvider` serves the ciphertext from memory through `ParcelFileDescriptor.createReliablePipe()` and reports `OpenableColumns.SIZE`. **To verify in the pilot**: some receiving apps (WhatsApp, Gmail) may need seekable input or may read twice.
- **Fallback, if a target app fails with the pipe**: write **ciphertext only** to `noBackupFilesDir/exports/<opaque-name>`, served by `FileProvider`. Delete it when the share returns, on the next app start (sweep) and after a TTL of 15 min. `ACTION_SEND` gives no reliable completion signal, hence the sweep and the TTL. USB/"save to" uses `ACTION_CREATE_DOCUMENT` and streams directly to the user-chosen location, with no private file.
- Amend the invariant to: *"No plaintext or PII temporary files. Ciphertext-only export files are allowed in no-backup private storage, with an opaque name and a bounded lifetime."* Ciphertext of a batch is already public in transit (D-5), so a local copy adds no exposure beyond what the share creates.

## 7. Consequences

- Parser stories PD-012, PD-014, PD-015, PD-016 and PD-017 move to **android-native-dev**, in Kotlin `scanner-core`. PD-011 and PD-013 become dual (JS reference + Kotlin port). PD-018 and PD-019 stay JS (**rn-dev**). `docs/backlog.md` owners are updated.
- PD-016 AC5 ("≤ 50 ms p95 in Node") becomes "≤ 50 ms p95 on the JVM (`scanner-core` test)". The PO should confirm the wording.
- qa-engineer's PD-010 generator writes JSON to `fixtures/synthetic/`. Both Jest and the Kotlin tests consume it.
- CI needs a JDK for `scanner-core` and the Android SDK for the app module (`.github/workflows/ci.yml`).
- The bridge stays narrow and versioned (`moduleVersion`). Changes require an ADR amendment.
