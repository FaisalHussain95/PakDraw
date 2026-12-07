# ADR-0001: Where parsing and HMAC run; the JS ↔ native bridge contract

- Status: **Accepted** (lead-dev). §6 (OQ-16, OQ-18) holds **proposals** that wait on security-reviewer and an owner decision.
- Date: 2026-12-07
- Amended: 2026-12-07, Amendment A1 (§8, owner decision A: ID and card-date normalization are Kotlin-only). Rows and sections touched by A1 are marked *(A1)*.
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
| Canonical ID normalization *(A1)* | PD-011 | **Kotlin only**, `scanner-core` | android-native-dev | One implementation, no drift. Manual entry and edited IDs (PD-038) send the raw typed string to `hmacReference` (§4.1), which normalizes natively. JS keeps only a display mask (`idInputMask.js`), never used for HMAC or dedup. Spec: golden vectors (§3). |
| Card date normalization *(A1)* | PD-013 | **Kotlin only**, `scanner-core` | android-native-dev | Native emits dates as ISO `YYYY-MM-DD` (§4.2). JS never parses card-format date text; it only does calendar checks on `{y,m,d}` (`dates.js`, PD-018). |
| Exact age of majority | PD-018 | **JS** `packages/domain` | rn-dev | Runs on the *confirmed* DOB, which the agent may have edited, together with the event configuration, which is JS-side. Pure and trivially testable. |
| HMAC reference | PD-061 | **Native** (Keystore `HmacSHA256`, non-exportable key) | android-native-dev | The key never leaves the Keystore. |
| Duplicate lookup | PD-019 | **JS** `packages/domain` logic + SQLite index (app) | rn-dev | Operates on references only. `hmacProvider` is injected: Keystore-backed in the app, deterministic fake in CI. |
| Batch format and import validator | PD-074 | **JS** `packages/domain`, crypto injected | rn-dev (+ native crypto by android-native-dev) | Pure and CI-testable. AEAD and signatures are done natively with Keystore keys. |

`scanner-core` (`mobile/android/scanner-core/`) is a **standalone pure Kotlin/JVM Gradle build**: no Android imports, no I/O, no logging of values. Its tests run with a JDK only (`./gradlew -p scanner-core test`), so CI covers the parsers without an emulator. The app module consumes it through a Gradle composite build.

### Timing rationale
- **T-dup**: once the ID is stable, native computes the HMAC with the active event key and emits `idStable { ref }`. JS then does one indexed SQLite lookup by `ref`. The budget is Keystore HMAC (expected tens of ms on entry-level, **to measure**, PD-019 AC5) + lookup (< 20 ms CI proxy) + render. The duplicate alert can show *before* the full-resolution capture and its OCR finish (PLAN §5.A.1).
- **T-fields**: OCR → parse → fusion run back to back on the native OCR executor. Only the final proposal (a few hundred bytes) crosses the bridge once.

## 3. Normalization spec: golden vectors *(A1)*

- `packages/domain/test-vectors/*.json` are the **single executable specification** of ID and card-date normalization. The normative rules and reason codes are in `packages/domain/test-vectors/README.md`. There is no JS implementation (A1).
- `scanner-core` tests load these files **directly from that folder** (`pakdraw.testVectorsDir`, or a Gradle `sourceSets`/copy task pointing at it). No checked-in copy anywhere else. A missing vector file fails the build; it is never skipped. Jest checks the schema only.
- To change a rule: README + vectors in the same change, then Kotlin.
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
| `hmacReference(eventId: string, idInput: string)` *(A1)* | `Promise<{ ref: string, canonicalId: string }>` | Manual entry and edited IDs. `idInput` is the **raw typed string**; native normalizes it (PD-011 vectors), then computes the ref (§4.4). Rejects with `E_INVALID_ID` if it cannot be normalized. Full contract in §8.2. |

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
- `onError`: `{ sessionId, code }`. A code only, never a value or a message that contains one. `code` is one of the closed list in §8.4 *(A1)*.

### 4.3 What may cross the bridge

| Data | Crosses? |
|---|---|
| Corners, state, quality, hints, timings | Yes |
| HMAC `ref` (base64url, no padding, 43 chars) | Yes |
| Raw typed ID string, JS → native, as the `idInput` argument of `hmacReference` only *(A1)* | Yes, under the conditions of §8.3 |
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

- Parser stories PD-012, PD-014, PD-015, PD-016 and PD-017 move to **android-native-dev**, in Kotlin `scanner-core`. PD-011 and PD-013 are **Kotlin-only** (A1, android-native-dev). PD-018 and PD-019 stay JS (**rn-dev**). `docs/backlog.md` owners are updated.
- PD-016 AC5 ("≤ 50 ms p95 in Node") becomes "≤ 50 ms p95 on the JVM (`scanner-core` test)". The PO should confirm the wording.
- qa-engineer's PD-010 generator writes JSON to `fixtures/synthetic/`. Both Jest and the Kotlin tests consume it.
- CI needs a JDK for `scanner-core` and the Android SDK for the app module (`.github/workflows/ci.yml`).
- The bridge stays narrow and versioned (`moduleVersion`). Changes require an ADR amendment.

## 8. Amendment A1 (2026-12-07): normalization is Kotlin-only

- Decision by: owner (decision A). Recorded by: lead-dev. Implemented in JS by commit `77b5ee5` (removes `canonicalId.js`, `digits.js`, `normalizeCardDate`; dedup passes raw input to the injected provider).
- Review: security-reviewer sign-off required on §8.3 (new data crossing the bridge).

### 8.1 Context
The original §2/§3 had two implementations of PD-011 and PD-013 (JS reference + Kotlin port) kept in line by shared vectors. That doubles the code that touches full IDs and dates, and every rule change has to land twice. The JS side only needed normalization for manual entry and edits, and those must call native anyway to get the HMAC ref (the key is in the Keystore). So native can normalize at the same call.

### 8.2 Decision: bridge signature
```
hmacReference(eventId: string, idInput: string): Promise<{ ref: string, canonicalId: string }>
```
- `idInput`: the raw string from the manual-entry or edit field. Any digit script, dash variant, spaces and bidi marks allowed, as in `test-vectors/README.md`. JS checks only `typeof === 'string'`, non-empty and `length <= 64` (UTF-16 units), then sends it unchanged. JS does **not** strip, map digits or reformat it. The display mask is cosmetic only.
- Native: normalize with the `scanner-core` canonical-ID normalizer → `"PDv1|" + canonicalId` → Keystore `HmacSHA256` for `eventId` → `ref` (§4.4).
- Resolves with `ref` (43-char base64url) and `canonicalId` (`#####-#######-#`, ASCII digits). The confirmation screen uses `canonicalId` to replace the typed value it shows, so what the agent sees is what was hashed. `canonicalId` is held under the same rules as `onResult.fields.identityNumber` (§4.5) and is never persisted.
- The app adapter given to `createDuplicateChecker` is `(eventId, idInput) => PakScanner.hmacReference(eventId, idInput).then(r => r.ref)`, so `packages/domain` keeps its `Promise<string>` provider contract.
- Normalization fails → reject with code **`E_INVALID_ID`**. Optional `userInfo.reason` is one of the vector reason codes `empty` | `invalid_character` | `wrong_length` | `misplaced_separator`, for the UI hint. Neither code nor message contains the input; the message is the code.
- **`E_NOT_CANONICAL` is retired.** Native never emits it. rn-dev removes it from `INVALID_ID_ERROR_CODES` in `dedup.js` (only `E_INVALID_ID` maps to `invalid_id`).

### 8.3 Raw input crossing JS → native: acceptable
The raw typed ID crossing JS → native **is acceptable** under "no PII at rest; full ID in memory only". Reasoning:
- It is not new exposure. JS already holds the typed string in the input state, and the full canonical ID already crosses native → JS in `onResult` (§4.3). Before A1, JS sent the canonical ID across this same call. The raw form contains the same 13 digits plus formatting.
- A TurboModule call is in-process (JSI → JNI). There is no IPC, file, intent, or serialization to disk.
- It does not change "at rest": nothing in this path writes to disk.

Conditions (block the diff if any is missing):
1. Only `hmacReference` takes `idInput`. No other method, event or `userInfo` carries the ID (raw or canonical) JS → native.
2. Native does not log it, does not hold it beyond the call, does not cache input → ref, and converts it to a `CharArray`/`ByteArray` that is zeroed after `doFinal`, as in §4.5. The JNI `String` copy is the accepted residual risk in §4.5.
3. Errors carry a code (and at most the reason enum), never the input or a message built from it. `toString()` of normalizer results stays redacted.
4. JS does not log the argument, put it in navigation params, a retry queue or any store, and drops it when the screen state is cleared (§4.5).
5. Both sides cap the input at 64 UTF-16 units. Native rejects longer input with `E_INVALID_ID` (`wrong_length`) before any processing.

### 8.4 Native error codes (closed list, normative)
Every promise rejection from `PakScanner` and every `onError.code` is exactly one of these codes. JS validates codes against this list (rn-dev replaces the open `E_[A-Z0-9_]+` regex in `logger.js` with it); anything else is reported as `E_UNKNOWN`. Adding a code needs an amendment to this ADR.

| Code | Raised by | Meaning |
|---|---|---|
| `E_INVALID_ARGUMENT` | any method | Malformed argument other than the ID: bad `eventId`/`sessionId` shape, unknown `face`, wrong type. |
| `E_INVALID_ID` | `hmacReference` | `idInput` cannot be normalized to a canonical ID (§8.2). Maps to dedup `invalid_id`. |
| `E_NO_EVENT_KEY` | `hmacReference`, `startSession` | No HMAC key for `eventId` (call `ensureEventKey` first, or the event was purged). |
| `E_KEYSTORE` | `ensureEventKey`, `hmacReference`, `onError` | Keystore failure: key generation, import or HMAC computation. |
| `E_CAMERA_PERMISSION` | `startSession`, `onError` | Camera permission not granted or revoked mid-session. |
| `E_CAMERA_UNAVAILABLE` | `startSession`, `onError` | Camera cannot be opened or bound (in use, hardware error, disconnected). |
| `E_SESSION_NOT_FOUND` | `captureNow`, `stopSession` | Unknown or already stopped `sessionId`. |
| `E_SESSION_BUSY` | `startSession`, `captureNow` | A session is already active, or a capture is already in progress. |
| `E_CAPTURE_FAILED` | `captureNow`, `onError` | Full-resolution capture failed. |
| `E_OCR_FAILED` | `onError` | OCR or parse failed on the captured frame (including a model not loaded). |
| `E_INTERNAL` | any | Unexpected native exception. The native side catches it at the module boundary and maps it here. |
| `E_UNKNOWN` | JS only | Produced by `toErrorCode` when a rejection has no code from this list. Native never emits it. |

All codes match `^E_[A-Z_]+$` (no digits). `preload()` reports load failures in its result (`urdu: 'failed'`) and does not reject, except with `E_INTERNAL`. `getInfo()` does not throw.

### 8.5 Consequences
- **android-native-dev**: `hmacReference` takes `idInput` and returns `{ ref, canonicalId }`. Update `NativePakScanner.js` spec when the method is added. Map every failure to §8.4 at the module boundary. Load vectors directly from `packages/domain/test-vectors/` (Gradle `sourceSets` test resources or a copy task in `scanner-core/build.gradle.kts`). After `feat/sprint1-android` merges, **delete** `scanner-core/src/test/resources/vectors/` and the `Vectors.fromResource` path; `Vectors.shared` must fail, not return `null`, when the folder or file is missing. Align `CardDate.Reason` with the vector reason codes (`empty`, `invalid_character`, `invalid_format`, `year_out_of_range`, `invalid_date`); the branch currently has `format` / `impossible_date`.
- **rn-dev**: drop `E_NOT_CANONICAL` from `INVALID_ID_ERROR_CODES`; replace `ERROR_CODE_PATTERN` with the §8.4 list; write the provider adapter in §8.2; show `canonicalId` after a successful `hmacReference`.
- **qa-engineer**: a test that each code in §8.4 is accepted by the logger and any other `E_*` string becomes `E_UNKNOWN`; an instrumented test that `hmacReference` with each `canonical-id.json` case returns the expected `canonicalId` or `E_INVALID_ID` with the right reason; PD-020 log scan covers the manual-entry path.
- **security-reviewer**: sign off §8.3 and §8.4.
