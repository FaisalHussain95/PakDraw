# ADR-0001: Where parsing and HMAC run; the JS ↔ native bridge contract

- Status: **Accepted** (lead-dev). §6 OQ-16 is **superseded** by ADR-0004 (A2). §6 OQ-18 is still a **proposal** (answered by P-3, awaiting the owner).
- Date: 2026-12-07
- Amended: 2026-12-07, Amendment A1 (§8, owner decision A: ID and card-date normalization are Kotlin-only). Rows and sections touched by A1 are marked *(A1)*.
- Amended: 2026-12-08, Amendment A2 (§9: pairing superseded by ADR-0004, no key material on the bridge, D-20 key wording, `promise.reject` rule, `hmacReference` membership oracle, `proposed` fields and `relationType`). Rows and sections touched by A2 are marked *(A2)*.
- Amended: 2026-12-08, Amendment A3 (§10: `IdConsensus` caller contract; scanner file access and the open Tesseract datapath decision). Security review passed with follow-ups (applied).
- Amended: 2026-12-08, Amendment A4 (§11: `PakEvent`, `PakStore`, `PakAuth` modules, `onPairing`, `PakQrView` and `PakCameraView` props, new closed-list codes, final-batch receipt). **Accepted** (2026-12-08, security-reviewed), together with ADR-0004 rev 2, ADR-0005 and ADR-0006. It replaces the §9.1 rule that native exposes no pairing methods or codes.
- Amended: 2026-12-09, A4 clarifications (§11.9: `pins_pending` levels, first PINs, reuse-check cost, `verifyPin` results, windows, agent ≠ supervisor PIN; reuse-check budget). Signatures unchanged.
- Amended: 2026-12-09, owner decision D-44 (every phone Android 11+, minSdk 30): §11.2 `checkDevice`, §11.7 `E_DEVICE_UNSUPPORTED` and `E_DEVICE_LOCKED` rows. Signatures and the code list unchanged.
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
| HMAC reference *(A2)* | PD-061 | **Native** (Keystore `HmacSHA256`, non-exportable key) | android-native-dev | The per-event HMAC key leaves the admin device only through the pairing QR (ADR-0004) and is stored Keystore-wrapped on each device. It never enters JS. (Was: "The key never leaves the Keystore", §9.2.) |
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

*(A2)* **No key material and no pairing step crosses this bridge.** Event-key creation, pairing (QR render and scan, ECDH, unwrap, Keystore import) and every HMAC computation run in native code only (ADR-0004 §5, §8). JS passes `eventId` and the `idInput` of §8.3, and receives at most booleans, opaque state and status codes, device codes and the confirmation code. The pairing methods are specified by ADR-0004 §8 and PD-078 and will be added to §4.1 by a further amendment (§9.1). Until then native exposes neither the pairing methods nor their codes. Subject to SR-H1 / PD-078 AC3–AC4: `W` is released only in a third QR after two-sided confirmation, so ADR-0004 §5 steps 3–4 (unwrap before both sides confirm the code) must not be implemented as written.

### 4.1 JS → native

| Method | Returns | Notes |
|---|---|---|
| `getInfo()` (sync) | `{ moduleVersion: string, newArch: boolean }` | PD-003. Nothing else. |
| `preload()` | `Promise<{ latin: boolean, opencv: boolean, urdu: 'idle'\|'loading'\|'ready'\|'failed' }>` | Called from the Event screen (PLAN §3). Idempotent. |
| `ensureEventKey(eventId: string)` | `Promise<{ created: boolean, strongBox: boolean }>` | PD-061. Booleans only, never key bytes or aliases *(A2)*. On an agent device it never creates `K_ref` and rejects with `E_NO_EVENT_KEY` (ADR-0004 §8). |
| `startSession({ eventId: string, face: 'front'\|'back', autoCapture: boolean })` | `Promise<{ sessionId: string }>` | `eventId` selects the HMAC key. |
| `captureNow(sessionId)` / `stopSession(sessionId)` / `setTorch(on: boolean)` | `Promise<void>` | Manual shutter always available. |
| `hmacReference(eventId: string, idInput: string)` *(A1)* | `Promise<{ ref: string, canonicalId: string }>` | Manual entry and edited IDs. `idInput` is the **raw typed string**; native normalizes it (PD-011 vectors), then computes the ref (§4.4). Rejects with `E_INVALID_ID` if it cannot be normalized. Full contract in §8.2. Membership oracle: rate-limited, agent screens only (§9.4) *(A2)*. |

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
- *(A2)* Field `status` semantics: `proposed` is a **suggestion only**. A `proposed` value must be confirmed by the agent on the confirmation screen (PD-037) before any public use: Live, public display, export, or relation wording ("S/O", "W/O"). Native `confirmed` means a machine consistency check passed (MRZ check digits, multi-frame ID consensus); it does not authenticate the card and does not replace the agent's validation of the record (PD-037). The UI never labels a native `confirmed` field (or anything else from OCR) as "verified" or "authentic".
- *(A2)* `relationType` wire values are exactly `father` | `husband` | `unknown`. `unknown` is always emitted with status `uncertain` (never `proposed`, never defaulted to `father`). See §9.5.
- `onError`: `{ sessionId, code }`. A code only, never a value or a message that contains one. `code` is one of the closed list in §8.4 *(A1)*.

### 4.3 What may cross the bridge

| Data | Crosses? |
|---|---|
| Corners, state, quality, hints, timings | Yes |
| HMAC `ref` (base64url, no padding, 43 chars) | Yes |
| Raw typed ID string, JS → native, as the `idInput` argument of `hmacReference` only *(A1)* | Yes, under the conditions of §8.3 |
| Parsed fields above, including full ID, names and full dates | Yes, **only in `onResult`**, because the agent must see them to confirm (PLAN §5.A.2) |
| Images, frames, bitmaps, base64, image file paths/URIs | **Never** |
| Key material of any kind (`K_ref` raw or wrapped, Keystore aliases, ECDH keys), pairing QR payloads, transcripts, ciphertext *(A2)* | **Never** (ADR-0004 §8) |
| Exception messages, stack traces, `Throwable`s *(A2)* | **Never** (§9.3) |
| Raw OCR text or blocks, MRZ lines, document number, addresses, the 12-digit serial, the ghost number | **Never** |
| Cities (PD-051, later) | City names only, when the event requires them. Never the full address. |
| Bench (PD-032, debug variant only) | Aggregated metrics only, through a method that exists only in `src/debug` |

Any change to this section needs a new ADR or an amendment, plus security-reviewer approval. Reviewers block any spec method that accepts or returns `string` data whose meaning is an image, path or raw text.

### 4.4 HMAC reference format
`ref = base64url_nopad(HMAC-SHA256(K_event, "PDv1|" + canonicalId))`, where `canonicalId` is `#####-#######-#` in ASCII digits.
- The `PDv1|` prefix versions the scheme.
- base64url rather than hex: 64 hex characters often contain 13 consecutive decimal digits (about 10 % per reference), which would trip the PD-020 PII scanner. Base64url makes that negligible.

### 4.5 Memory-only handling
- **Native**: `ImageProxy.close()` and `Mat.release()` in `finally`, with `STRATEGY_KEEP_ONLY_LATEST`. Analysis runs on a dedicated single-thread executor and OCR/parse on a separate bounded executor, never on the UI or JS thread. OCR results are dropped after parsing. HMAC input `ByteArray`/`CharArray` buffers are zeroed after `doFinal`. No file I/O in the module (PD-003 AC4). Exceptions crossing the bridge carry codes only; native never passes a `Throwable` to `promise.reject` (§9.3) *(A2)*.
- **JS**: identity fields live only in the confirmation screen's state. They are never in navigation params, persisted stores or logs (ESLint `no-console`, PD-020 logger). State is cleared on validate, cancel and `AppState` background. Only `ref`, birth year, ticket and business fields are written to SQLite (suffix waits on OQ-7).
- **Residual risk (accepted, documented for security-reviewer)**: JS and Kotlin `String`s are immutable and cannot be zeroed. They are released to the GC. Mitigations: short lifetime, `FLAG_SECURE`, wipe on background, no persistence.

## 5. Multi-device (PD-007 AC3)

V0.4 exchange uses **encrypted, signed batch files** through the Android share sheet (`ACTION_SEND`) and "open with" / file picker (D-5). This needs **no `INTERNET` permission**. LAN sync and LAN-served Live are **out of scope** until OQ-2 is decided (PD-077).

## 6. Proposals for security-reviewer (not decisions)

### OQ-16: shared per-event HMAC key vs "never exported" (SUPERSEDED, A2)
> **Superseded** by [ADR-0004](0004-event-keys-and-device-pairing.md) (PD-078, which folds in PD-024) and owner decision D-20. The text below is kept as history only; where it differs, ADR-0004 wins (ADR-0004 §10 lists what was kept). Subject to SR-H1 / PD-078 AC3–AC4: `W` is released only in a third QR after two-sided confirmation, so ADR-0004 §5 steps 3–4 (unwrap before both sides confirm the code) must not be implemented as written. In particular the proposed invariant wording in option 3 was replaced by the D-20 `CLAUDE.md` invariant. See §9.1.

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
Every promise rejection from `PakScanner` and every `onError.code` is exactly one of these codes, with a fixed message and no `Throwable` (§9.3) *(A2)*. JS validates codes against this list (rn-dev replaces the open `E_[A-Z0-9_]+` regex in `logger.js` with it); anything else is reported as `E_UNKNOWN`. Adding a code needs an amendment to this ADR.

| Code | Raised by | Meaning |
|---|---|---|
| `E_INVALID_ARGUMENT` | any method | Malformed argument other than the ID: bad `eventId`/`sessionId` shape, unknown `face`, wrong type. |
| `E_INVALID_ID` | `hmacReference` | `idInput` cannot be normalized to a canonical ID (§8.2). Maps to dedup `invalid_id`. |
| `E_NO_EVENT_KEY` | `ensureEventKey` (agent device, ADR-0004 §8) *(A2)*, `hmacReference`, `startSession` | No HMAC key for `eventId` (call `ensureEventKey` first, or the event was purged). |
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

## 9. Amendment A2 (2026-12-08): keys, pairing and field-status rules

- Story: PD-007 AC4 (security review H3) and AC5 (pre-merge review lows, D-26), plus the PD-017 security review note. Recorded by: lead-dev.
- Review: security-reviewer, **passed with follow-ups (2026-12-08), applied** in this section and marked *(security review of A2)*.

### 9.1 Pairing is superseded by ADR-0004 (AC4)
- §6 OQ-16 (QR pairing proposal) is superseded by [ADR-0004](0004-event-keys-and-device-pairing.md), delivered by PD-078 (PD-024 is folded into it). Owner decisions D-16, D-18 and D-20 are final; the ADR-0004 crypto details follow its own review status.
- Pairing and key unwrapping are **native-only**. No key (raw or wrapped), Keystore alias, QR payload, transcript or ciphertext crosses the bridge (§4, §4.3). JS sees at most opaque pairing states, error codes, device codes and the 6-digit confirmation code (ADR-0004 §8).
- The pairing TurboModule methods and the `E_PAIR_*`, `E_DEVICE_NOT_SECURE` and `E_KEYSTORE_NOT_HARDWARE` codes are **not** added to §4.1 or §8.4 by this amendment. They will be added to §4.1 and §8.4 by a further amendment when ADR-0004 is accepted and the PD-078 spec is fixed. Until then native must not expose the pairing **methods** on `PakScanner` (or any other TurboModule) and must not emit the codes.
- *(security review of A2)* ADR-0004 wins over §6 subject to SR-H1 / PD-078 AC3–AC4: `W` is released only in a third QR after two-sided confirmation. ADR-0004 §5 steps 3–4 as currently written (unwrap `K_ref` before both sides confirm the code) must not be implemented.

### 9.2 HMAC key wording (AC5, D-20)
- Original §2 wording: "The key never leaves the Keystore." It contradicted the owner design (D-16), in which `K_ref` travels once, wrapped, in each pairing QR.
- Now: the per-event HMAC key leaves the admin device only through the pairing QR (ADR-0004) and is stored Keystore-wrapped on each device. It never enters JS. This matches the `CLAUDE.md` invariant (D-20) and ADR-0004 §3.

### 9.3 No `Throwable` in `promise.reject` (AC5)
- Native code calls only `promise.reject(code, message)` with a code from §8.4 and a **fixed** message (the code itself, or a constant string per code), plus at most the `reason` enum of §8.2 in `userInfo`. It never calls an overload that takes a `Throwable`, and never puts `e.message`, `e.toString()` or a stack trace in the message: exception text may carry values (an ID, a date, a key alias).
- Exceptions are caught at the module boundary and mapped to a code (§8.4, `E_INTERNAL` by default). The same applies to `onError`.
- *(security review of A2)* The module boundary includes each method's **synchronous body**. In the New Architecture a Kotlin exception thrown synchronously from a TurboModule method reaches JS with its message. So every method body (sync methods such as `getInfo()` included) catches everything (`Throwable`) and maps it to a code; nothing is allowed to `throw` out of a method.
- Review: block any `reject(` call with a `Throwable` argument or a non-constant message, and any exception that can escape a method body. qa-engineer adds a static check (grep or lint rule) on `mobile/android/app/src/main` that covers both: `reject` with a `Throwable` or non-constant message, and `throw` (or an uncaught call) escaping a TurboModule method body.

### 9.4 `hmacReference` is a membership oracle (AC5)
- Anyone who can call `hmacReference` for an event and look up the result can test whether a given ID is registered. Its output is not secret within the app, so the call itself must be limited.
- Limits: the PD-038 manual-lookup rate limit (threshold set by lead-dev), and it is reachable only from authenticated agent screens (manual entry and edit on the confirmation screen, behind the agent PIN, PD-063). No public, Live or debug screen calls it. The audit stores the lookup count only, never the reference.
- *(security review of A2)* The rate limit is enforced in JS at the call site (PD-038). Its counter is **persisted in SQLite per device and per event over a sliding window**, so it survives force-stop, restart and agent re-login. When the limit is hit, manual lookups lock, and **only the supervisor PIN** resets the counter; the agent PIN does not. A per-session counter is not acceptable, because anyone could reset it without privileges. A matching native counter inside `hmacReference` is optional defense-in-depth, not required. The scan path (`onIdStable`) is not rate-limited: it requires a physical card in front of the camera.

### 9.5 `proposed` fields and `relationType` (PD-017 security review)
- `proposed` means suggested by OCR/parsing; it is **not** a fact and is never used publicly until the agent confirms it on the confirmation screen (PD-037). This covers Live, public display, export and relation wording (S/O vs W/O). OCR and format checks do not authenticate a card (`CLAUDE.md`), so the UI never labels a native `confirmed` status as "verified" or "authentic" either.
- `relationType` wire values: `father` | `husband` | `unknown`. `father` and `husband` come only from a printed label read on the front (PD-017). `unknown` (no label, both labels, or untrusted label evidence) is always `uncertain`, so validation needs the agent's choice; it is never defaulted to `father`.

### 9.6 Consequences
- **android-native-dev**: audit `PakScanner` rejections and synchronous method bodies for §9.3; keep pairing native-only (PD-078); do not expose pairing methods or emit pairing codes until §4.1/§8.4 are amended; follow SR-H1 (third QR after two-sided confirmation), not ADR-0004 §5 steps 3–4 as written.
- **rn-dev**: implement the PD-038 rate limit around `hmacReference` with a SQLite-persisted per-device, per-event sliding-window counter that only the supervisor PIN resets (§9.4); gate every public use of a field on the agent's validation of the record (PD-037), not on the native `status` alone (§9.5).
- **qa-engineer**: static check for `Throwable` or non-constant messages in `reject` and for exceptions escaping a method body (§9.3); tests that `relationType: 'unknown'` is always `uncertain` and that unconfirmed fields never reach Live or export; rate-limit test for manual lookups, including that force-stop, restart and agent re-login do not reset the counter.
- **security-reviewer**: A2 passed with follow-ups (applied). SR-H1 (ADR-0004 §5 unwrap order, PD-078 AC3–AC4) stays open.

## 10. Amendment A3 (2026-12-08): `IdConsensus` caller contract; scanner file access

- Stories: D-27, PD-026, PD-027 AC9 (§10.1); security review of PD-003, PD-050 (§10.2). Recorded by: lead-dev.
- Review: security-reviewer, **passed with follow-ups (2026-12-08), applied** and marked *(security review of A3)*.
- Code: the frame-key API (`onRead(…, frame)`, `onMrz(identity, frame)`, `SEEN_KEYS = 64`) is on `feat/PD-012-evidence`, and `ScannerStorage` / `scripts/check-scanner-file-io.js` are on `feat/PD-003-evidence`. Neither is merged into `3ddfb52` yet. This section is the contract those branches and the future app-module caller must honour.

### 10.1 `IdConsensus` caller contract (normative)
Security asked for this because frame keys and source labels are **caller-controlled**: `scanner-core` cannot check them, so a wrong caller can turn one frame into N "agreeing" reads or one source into two.

- **Lifetime and threading.** One instance per card. Call `reset()` between cards and `clear(source)` when a face is re-taken. Single-threaded, used only on the analysis/OCR executor (§4.5), never on the UI or JS thread.
- **Frame keys.** The key is the camera frame sequence number (≥ 0, increasing within a card), assigned when the frame is acquired. Every parse and every re-delivery of that frame, and the one still capture taken from it, reuse that key. Negative keys are reserved for `scanner-core`. Within one source a frame counts once. A different ID for the same frame makes that frame ambiguous, so the window goes `uncertain`. Keys are remembered for the last 64 frames per source until `reset()`. *(security review of A3)* **Every app-module caller must pass a frame key.** The no-frame forms are for tests only, and they do not behave alike. `FrontParse.feed` and `onMrz` without a frame use the result object as the key, so the same result fed again is one read. Raw `onRead(source, …)` without a frame counts **one read per call**, so feeding the same result three times reaches `proposed`. Review blocks any production call without a frame key.
- **Source labels.**
  - `FRONT`: the printed ID on the front (`FrontParse.feed`).
  - `BACK`: the printed number at the top right of the back, found by `IdCandidateFinder`, which excludes MRZ-like lines. *(security review of A3)* That exclusion (`looksLikeMrzLine`) works on one line of text at a time. It fails on a whole ML Kit `TextBlock` (whose text contains `\n`) and on a broken-up MRZ line shorter than 25 characters. In either case MRZ digits could become a `BACK` read and give a false `confirmed`. So the caller must:
    - (a) give the candidate finder **one input per ML Kit `Text.Line`**, never a whole `TextBlock`;
    - (b) **drop any `BACK` candidate whose bounding box overlaps the MRZ area** found by the PD-027 locator.
  - `MRZ`: only through `onMrz(MrzIdentity, frame)`. `onRead(MRZ, …)` throws.
  - MRZ-derived digits are never fed as `FRONT` or `BACK`.
- **Statuses.**
  - N = 3 agreeing reads from one source (an exact MRZ included) → `proposed`. The agent still confirms (PD-026 AC7, §9.5).
  - Two sources agreeing → `confirmed`. A printed `BACK` read plus an exact MRZ from the same back image is accepted, because they are separately printed zones.
  - A repaired MRZ counts as the second source only beside a `FRONT` read. On its own it stays pending.
  - Any disagreement → `uncertain`, with no value.
  - `confirmed` means the sources agree. It is **never** authentication (D-27, §9.5, `CLAUDE.md`).
- **Bridge.** Only the `Snapshot` (status, agreeing count, sources) and `toField()` leave `IdConsensus`. A value is present only when the status is `proposed` or `confirmed`. On the bridge the ID still travels only as `onResult.fields.identityNumber` and as the `ref` (§4.2, §4.3). Frame keys and per-read values never cross.
- **Review.** Block any caller that derives frame keys from anything other than the acquisition sequence, re-labels a source, or feeds MRZ digits through `onRead`.

### 10.2 Scanner file access and model data (open decision for PD-050)
- **Rule.** All scanner file access goes through `ScannerStorage`. Its production implementation refuses every call (`E_INTERNAL`), and `scripts/check-scanner-file-io.js` enforces this in CI. That supports "no temp files" (PD-003 AC4, §4.5).
- **The one foreseen exception, still open.** Tesseract needs a `datapath` on disk for the `urd` traineddata (PD-050). The options must be decided before PD-050 starts:
  - **(a)** At first launch, copy the model from the APK assets into `noBackupFilesDir`. It is read-only model data with no identity content. The copy goes through one dedicated `ScannerStorage` method, with a guard exception for that single call.
  - **(b)** Use a Tesseract build that loads the model from memory, if that is feasible. Then there is no file and no exception.
- **Constraints for any option.**
  - No identity data is ever written. This covers images, OCR output and model caches built from user input.
  - The file is read-only after it is written.
  - It lives only in the no-backup directory.
  - Its hash is checked against a value compiled into the APK before every load. *(security review of A3)* The exact expected byte size is checked first, then the hash.
  - *(security review of A3)* On a size or hash mismatch, the app deletes the file and re-copies it **once only**. If the copy still fails, `preload()` reports `urdu: 'failed'`. There is never a retry loop.
  - *(security review of A3)* The file has a fixed name, ideally containing the hash, in a dedicated `noBackupFilesDir` subdirectory, with mode `0600`. Stale copies (other names in that directory) are deleted.
  - *(security review of A3)* `ScannerStorage` gets one method with no name, path or byte parameters (for example `ensureUrduModel()`). The `check-scanner-file-io` guard allows only that method.
  - *(security review of A3)* The path never crosses the bridge (§4.3).
  - *(security review of A3)* Tesseract runs with `debug_file=/dev/null`, and `tessedit_write_images` is never set. The static guard cannot see writes inside the native library, so these settings are required and checked in review.
  - It is the only file path.
- **Change control.** `ScannerStorage` and the `check-scanner-file-io` guard change only through an ADR amendment, never ad hoc in a feature diff. The PD-050 decision will be recorded as a further amendment.

### 10.3 Consequences
- **android-native-dev**: build the app-module caller to §10.1 (frame sequence from CameraX acquisition, `reset`/`clear` at card and face boundaries, OCR executor only). Prototype option (b) and measure option (a) for PD-050, then bring both to lead-dev.
- **qa-engineer**: caller tests showing that re-delivering a frame does not add reads, that MRZ through `onRead` throws, and that a repaired MRZ alone stays pending. Keep the `check-scanner-file-io` self-tests in `npm test`.
- **security-reviewer**: A3 passed with follow-ups (applied). The PD-050 option comes back for review.
- *(security review of A3)* **android-native-dev**: pass the CameraX frame sequence on every production `onRead`/`feed`/`onMrz` call; feed `IdCandidateFinder` per `Text.Line`; drop `BACK` candidates that overlap the MRZ area. **qa-engineer**: tests that a `TextBlock`-shaped input or a split MRZ line next to the MRZ area never yields a `BACK` read, and a check that app-module calls always pass a frame.

## 11. Amendment A4 (2026-12-08): admin-mode modules (PakEvent, PakStore, PakAuth)

- Stories: PD-078, PD-061, PD-070, PD-019, PD-038, PD-082…PD-085, PD-092. Recorded by: lead-dev.
- Status: **Accepted** (2026-12-08, security-reviewed). The review's changes are folded in (H1, M1, M3, M6, M11, L6, L7, L12, L13). It is in force together with [ADR-0004](0004-event-keys-and-device-pairing.md) rev 2, [ADR-0005](0005-encrypted-storage-pakstore.md) and [ADR-0006](0006-qr-and-camera-views.md), all Accepted the same day. §9.1's "no pairing methods or codes" rule is replaced by this section.
- §4 to §4.3 and §8.4 stay in force for `PakScanner`. This section adds three TurboModules, two Fabric views and their codes. Specs: `mobile/src/native/NativePakEvent.js`, `NativePakStore.js`, `NativePakAuth.js`, `PakQrViewNativeComponent.js`, `PakCameraViewNativeComponent.js` (Flow, codegen).

### 11.1 Common rules
- All rules of §8.3 (conditions), §8.4 (closed codes) and §9.3 (no `Throwable`, every method body catches everything) apply to the three modules.
- Every method runs off the JS thread: on the `PakStore` executor (ADR-0005 §4) or the pairing executor. None is synchronous, except `PakEvent.checkDevice`.
- `eventId` is the 22-char base64url id. Each method checks it against the device index and rejects others with `E_INVALID_ARGUMENT`. JS never chooses a file, alias or table.
- **Screen-lock guard (H1)**: every method of the three modules, and every key-using `PakScanner` method, rejects with `E_DEVICE_NOT_SECURE` while `isDeviceSecure()` is false (checked on resume and before every DB open, ADR-0004 §4.1).
- **Pins pending (M3)**: on an agent in `pins_pending`, every `PakStore` write, export and privileged call rejects with `E_PINS_PENDING`. Only `PakAuth.setPin` for the agent and supervisor roles works.
- **Privileged calls** need a native authorization window opened by `PakAuth.verifyPin` for the stated role, valid 30 s and for one call. JS never receives or passes a token. Without a window → `E_AUTH_REQUIRED`.

### 11.2 `PakEvent` (lifecycle and pairing)

| Method | Returns | Notes |
|---|---|---|
| `checkDevice()` (sync) | `{ secure: boolean, keystore: 'strongbox'\|'tee'\|'software', unlockedDeviceRequired: boolean }` | PD-061 preconditions. No model, serial or alias. `unlockedDeviceRequired` is always `true` since D-44 (2026-12-09, ADR-0004 §11); the field is kept for shape stability |
| `createEvent(config, adminPin: string, supervisorPin: string)` | `Promise<{ eventId, deviceCode: 'A01', fingerprint }>` | `config = { name, eventDate: 'YYYY-MM-DD', minAge, cap, display: 'ticket'\|'ticket_name', supervisorContact: string\|null }`. Atomic: index row, event DB, keys, signed `cfg`, both PIN verifiers, or nothing (PD-083 AC4). Native shows the device-credential prompt bound to the `K_wrap` encrypt `Cipher` (ADR-0004 §4.2, L7); cancel → `E_AUTH_REQUIRED`, nothing persisted. Admin needs API 30+ and a hardware Keystore with **no** software exception (ADR-0004 §4.3, L6, D-40). `E_EVENT_EXISTS`, `E_DEVICE_NOT_SECURE`, `E_DEVICE_UNSUPPORTED`, `E_KEYSTORE_NOT_HARDWARE`, `E_AUTH_REQUIRED`, `E_PIN_FORMAT`, `E_PIN_REUSED`, `E_STORE_INVALID_VALUE` |
| `updateEventInfo(eventId, { name, supervisorContact })` | `Promise<void>` | Admin only. Rules and the event date are not accepted here. After the lock, any rule or date change is refused with `E_RULES_LOCKED` (ADR-0004 §6, L10) |
| `startPairing(eventId)` | `Promise<{ sessionId }>` | Admin. Opens or reuses a pairing window: an `admin` PIN window, then the device-credential gate (ADR-0004 §4.2). A window allows 3 incomplete sessions and closes on admin "Codes differ" (§5.3). `E_AUTH_REQUIRED`, `E_KEY_INVALIDATED`, `E_PAIR_LIMIT`, `E_PAIR_WRONG_MODE` |
| `joinEvent()` | `Promise<{ sessionId }>` | Agent, device with no active event. `E_PAIR_WRONG_MODE`, `E_DEVICE_NOT_SECURE`, `E_KEYSTORE_NOT_HARDWARE` |
| `advancePairing(sessionId)` | `Promise<void>` | Admin: from `show_pairing_qr` to `scan_reveal` (the operator's "Next"). `E_PAIR_WRONG_STEP` |
| `confirmCode(sessionId, matches: boolean)` | `Promise<void>` | Both sides. `false` → `failed` with `E_PAIR_CODE_MISMATCH` (admin: window closed). Admin `true` → native device-credential prompt with a `CryptoObject` on the unwrap `Cipher` (ADR-0004 §4.2, M1); cancel → `failed` with `E_AUTH_REQUIRED`. Native refuses a `true` sent less than 1.5 s after the code was shown (`E_PAIR_WRONG_STEP`, L11) |
| `finishPairing(sessionId)` | `Promise<void>` | Admin "Done", only after the agent showed "Ready" and within 180 s of `W`: `pending` → `active`. Later → `unconfirmed` (ADR-0004 §5.4, M3) |
| `cancelPairing(sessionId)` | `Promise<void>` | Either side, any step |
| `getPairedDevices(eventId)` | `Promise<Array<{ deviceCode, state: 'pending'\|'active'\|'unconfirmed'\|'discarded'\|'revoked', deviceFingerprint: string, lastSeq: number, lastImportAt: number\|null }>>` | Admin (PD-071). `deviceFingerprint` is the `S_dev` display string (ADR-0004 §5.4). No key, no signature |
| `promoteDevice(eventId, deviceCode)` | `Promise<void>` | Admin, `supervisor` window, `unconfirmed` → `active` after the in-person fingerprint check (M11) |
| `discardDevice(eventId, deviceCode)` | `Promise<void>` | Admin, `supervisor` window, `unconfirmed` → `discarded`; the code returns to the pool, its `S_dev` stays denied (M11) |
| `getDeviceFingerprint(eventId)` | `Promise<string>` | Agent: its own `S_dev` display string, for the promote check |
| `revokeDevice(eventId, deviceCode, reasonCode)` | `Promise<void>` | Admin, `supervisor` window (PD-071). Later story; signature fixed here |
| `abandonEvent(eventId)` | `Promise<void>` | Agent, `supervisor` window (PD-092 AC1). Crypto-shredding order of ADR-0005 §4 |
| `finishEvent(eventId)` | `Promise<void>` | Agent, `supervisor` window, only after a verified final-batch receipt (`E_RECEIPT_REQUIRED` otherwise): same crypto-shredding, reason `finished` (ADR-0004 §10.1, M4, PD-093). The 7-day sweep on start or resume is native, with no method (D-38) |
| `showReceipt(eventId, deviceCode)` | `Promise<{ sessionId }>` | Admin. Renders the signed receipt `F` in `PakQrView` (ADR-0004 §10.2). `E_NO_FINAL_BATCH` if no complete final batch was imported for that device |
| `scanReceipt(eventId)` | `Promise<{ sessionId }>` | Agent, after "Send final batch". Scans `F` through `PakCameraView` `purpose: 'qr'`. Result in `onReceipt` |

**Event `onPairing`** (codegen `EventEmitter`):
```
{ sessionId: string,
  role: 'admin' | 'agent',
  state: 'authenticating' | 'scan_join' | 'show_pairing_qr' | 'scan_reveal'   // admin
       | 'show_join_qr' | 'scan_pairing_qr' | 'scan_w' | 'pins_pending' | 'ready' // agent
       | 'confirm_code' | 'show_w' | 'paired' | 'failed' | 'cancelled',
  code?: string,            // 6 ASCII digits, from confirm_code on
  eventName?: string,       // from confirm_code on (agent: from the verified cfg)
  fingerprint?: string,     // 'XXXX XXXX XXXX XXXX' (ADR-0004 §5.5)
  deviceCode?: string,      // 'A02'…'A11', from show_pairing_qr (admin) / pins_pending (agent)
  deviceFingerprint?: string, // S_dev display string, agent 'ready' only
  error?: string }          // only with state 'failed' (or a transient E_PAIR_INVALID_QR while scanning)
```
**Event `onReceipt`**: `{ sessionId, role: 'admin'|'agent', state: 'show_receipt' | 'scanning' | 'verified' | 'failed', error?: string }`. No field of the receipt crosses.

The agent's `confirm_code` state is the one that shows `R` in `PakQrView`. `show_w` is admin-only. The agent goes `scan_w` → `pins_pending` (after `W` import; PIN setup through `PakAuth`) → `ready`. The admin goes `show_w` → `paired` on `finishPairing`.

### 11.3 `PakStore` (typed repository, ADR-0005)

| Method | Returns | Notes |
|---|---|---|
| `getActiveEvent()` | `Promise<null \| { eventId, mode: 'admin'\|'agent', deviceCode, state, name, eventDate: 'YYYY-MM-DD', minAge, cap, display, expiredCards: 'refuse', rulesLocked: boolean, supervisorContact, fingerprint, pinsSet: { admin: boolean, agent: boolean, supervisor: boolean } }>` | Agent rules come from the verified signed `cfg` (ADR-0004 §6) |
| `listEvents()` | `Promise<Array<{ eventId, state, name: string\|null, eventDate: string\|null }>>` | Closed events read-only (PD-082 AC4). Name is `null` after purge |
| `findByRef(eventId, ref)` | `Promise<null \| { ticket, deviceCode }>` | T-dup lookup (ADR-0005 §9). `ref` must be 43-char base64url **and issued by native** in the last 10 min (ADR-0005 §7 provenance, M6), else `E_REF_NOT_ISSUED` |
| `commitRegistration(eventId, { ref, birthYear, presenceChecked: true })` | `Promise<{ ticket, seq }>` | Atomic: provenance check (`E_REF_NOT_ISSUED`), re-check `ref` (`E_STORE_DUPLICATE` if already accepted), allocate the ticket, append the op. `presenceChecked` must be `true` (D-28) |
| `recordRefusal(eventId, reasonCode)` | `Promise<{ seq }>` | Reason code only, closed list (PD-020 AC11) |
| `lastOutcome(eventId)` | `Promise<null \| { ticket, at }>` | PD-037 F-1a |
| `getCounts(eventId)` | `Promise<{ accepted, refusedByReason: {[code]: number}, perDevice: Array<{ deviceCode, accepted }> }>` | Dashboard (PD-086) |
| `getManualLookupState(eventId)` | `Promise<{ locked: boolean, remaining: number }>` | PD-038 counter in the native-only `lookup_limit` table, for display. **Enforcement is inside native `hmacReference`** (L12): every call consumes one lookup, and once the limit is reached it rejects with `E_LOOKUP_LOCKED`. This amends §4.1 and §9.4 (JS keeps its call-site check as UX only) |
| `resetManualLookup(eventId)` | `Promise<void>` | `supervisor` window (PD-091 AC1) |

Import, merge, closure, snapshot, draw and hand-over methods are added by a further amendment with PD-072…PD-088.

### 11.4 `PakAuth` (PIN verifiers, ADR-0004 §8)

| Method | Returns | Notes |
|---|---|---|
| `setPin(eventId, role: 'admin'\|'agent'\|'supervisor', pin: string)` | `Promise<void>` | Every role: 4–6 ASCII digits (`E_PIN_FORMAT`; D-39, ADR-0004 §8). `supervisor` ≠ `admin`, and on A01 `agent` ≠ `admin` (`E_PIN_REUSED`, L13). Setting a PIN that already exists needs the role's own window (change), or a `supervisor` window for the **agent** PIN only (PD-091 AC2). **Nothing ever resets the admin PIN** (M3) |
| `verifyPin(eventId, role, pin: string)` | `Promise<{ ok: boolean, locked: boolean, retryAfterSec: number }>` | A wrong PIN resolves `ok: false`, it does not reject. Backoff per ADR-0004 §8 (persisted count, monotonic, re-armed after reboot). On success, opens that role's native window (§11.1) |
| `lockSession(eventId)` | `Promise<void>` | Closes every open window (background, inactivity, PD-063) |

### 11.5 Views (ADR-0006)
- `PakQrView`: props `{ sessionId: string, active: boolean }`. No events, no commands.
- `PakCameraView`: props `{ sessionId: string, active: boolean, purpose: 'card' | 'qr', torch: boolean }`. This replaces the `active`/`torch` list of §4. In `qr` mode its results reach JS only as `onPairing`. In `card` mode they reach JS only as the §4.2 `PakScanner` events.

### 11.6 What may cross the bridge (additions to §4.3)

| Data | Crosses? |
|---|---|
| `eventId`, `sessionId`, device codes, state enums, booleans, counts, `seq`, epoch-ms times | Yes |
| The 6-digit code, event name, admin-key and `S_dev` fingerprint display strings (ADR-0004 §5.4, §5.5) | Yes, native → JS, for display. Event name and date are never logged (L15) |
| Event rules and supervisor contact | Yes, both ways (creation; `getActiveEvent`) |
| Ticket numbers, birth year, `ref` (as in §4.3), reason codes | Yes, under ADR-0005 §7 shapes. `ref` goes JS → native only in `findByRef`/`commitRegistration`, and no method lists references |
| PINs | **JS → native only**, in `createEvent`, `setPin` and `verifyPin`. Never returned, stored, echoed in an error or logged. JS clears its PIN state right after the call. Same handling as §8.3 conditions 2–4 |
| QR payloads (`J`, `P`, `R`, `W`, receipt `F`), batch hashes, `fileId`, decoded QR bytes, nonces, commitments, `tag`, transcripts, `cfg` bytes, signatures, public keys (`E_adm`, `S_adm`, `S_dev`) | **Never** |
| Keys of any kind, wrapped or not (`K_ref`, its copy, `K_wrap`, `K_dev`, `K_pin`, DB key), Keystore aliases | **Never** |
| PIN verifiers, salts, failure counters (only `locked`, `retryAfterSec`) | **Never** |
| SQL, file paths, row ids, the device index contents beyond §11.3 results | **Never** |
| Any authorization token | **Never**: windows stay native (§11.1) |

### 11.7 New codes for the §8.4 closed list
All match `^E_[A-Z_]+$`. rn-dev adds them to the logger's closed list (PD-020 AC11).

| Code | Raised by | Meaning |
|---|---|---|
| `E_PAIR_INVALID_QR` | `onPairing` | Not a PakDraw pairing QR, wrong version, bad signature, bad AEAD or commitment |
| `E_PAIR_WRONG_STEP` | `onPairing`, `advancePairing` | A valid QR or call for another step (e.g. `W` before "Codes match") |
| `E_PAIR_WRONG_SESSION` | `onPairing` | A `P`, `R` or `W` from another session (tag mismatch) |
| `E_PAIR_EXPIRED` | `onPairing` | The local 120 s deadline passed (ADR-0004 §5.3) |
| `E_PAIR_CODE_MISMATCH` | `onPairing` | An operator tapped "Codes differ" |
| `E_PAIR_WRONG_MODE` | `startPairing`, `joinEvent` | Wrong device mode, or the device already has an active event |
| `E_PAIR_LIMIT` | `startPairing` | 10 devices already `active` or `pending` (PD-084 AC4) |
| `E_DEVICE_NOT_SECURE` | every method of the three modules, key-using `PakScanner` methods | No secure lock screen, checked on resume and before every DB open (H1) |
| `E_DEVICE_UNSUPPORTED` | `createEvent` | Device below API 30 (ADR-0004 §4.3, D-40). Defensive only since D-44 (2026-12-09): minSdk 30 prevents installation below API 30 |
| `E_PINS_PENDING` | `PakStore` writes, exports, privileged calls | Agent PIN or supervisor PIN not yet set after pairing (M3) |
| `E_REF_NOT_ISSUED` | `findByRef`, `commitRegistration` | `ref` was not issued by native recently (M6) |
| `E_LOOKUP_LOCKED` | `PakScanner.hmacReference` | Manual-lookup limit reached; only the supervisor resets it (L12) |
| `E_RECEIPT_INVALID` | `onReceipt` | Not a receipt, bad signature, another event or device |
| `E_RECEIPT_MISMATCH` | `onReceipt` | A valid receipt for another batch or sequence than this device's final batch |
| `E_RECEIPT_REQUIRED` | `finishEvent` | No verified final-batch receipt yet |
| `E_NO_FINAL_BATCH` | `showReceipt` | No complete final batch imported for that device |
| `E_EVENT_FINISHING` | `PakStore` writes on an agent | Final batch sent; registration is closed on this device, irreversibly (ADR-0004 §10.2, B1) |
| `E_KEYSTORE_NOT_HARDWARE` | `createEvent`, `joinEvent` | Software-only Keystore. Admin: always refused (L6). Agent: refused unless an exception is logged |
| `E_DEVICE_LOCKED` | *none: not emitted by native since D-44 (2026-12-09)* | Was the API 24–27 software lock guard (ADR-0004 §11, removed). Row and logger entry kept for log-code stability; the Keystore's `setUnlockedDeviceRequired` now enforces this |
| `E_AUTH_REQUIRED` | privileged methods, `startPairing` | No PIN window, or the device-credential prompt was cancelled or failed |
| `E_KEY_INVALIDATED` | `startPairing`, `PakStore` open | A Keystore key of the event was permanently invalidated (screen lock removed, ADR-0004 §4.1). For `K_wrap`: no more pairing. For the DB wrapping key: the event's data on this phone is lost |
| `E_PIN_FORMAT` | `createEvent`, `setPin` | Not 4–6 ASCII digits |
| `E_PIN_REUSED` | `createEvent`, `setPin` | The new PIN equals a PIN it must differ from (supervisor ≠ admin; agent ≠ admin on A01; agent ≠ supervisor everywhere, §11.9 item 7) |
| `E_PIN_LOCKED` | `verifyPin` (as `locked: true`), privileged methods, `setPin` (that role's reuse-check budget has a wait in force, §11.9 item 3) | Backoff in force |
| `E_EVENT_EXISTS` | `createEvent` | An active event already exists (PD-082 AC4) |
| `E_EVENT_NOT_FOUND` | any method with `eventId` | Unknown or purged event |
| `E_RULES_LOCKED` | `updateEventInfo` | Rules are locked (D-37) |
| `E_STORE_INVALID_VALUE` | `PakStore` writes, `createEvent` | A value fails ADR-0005 §7 |
| `E_STORE_DUPLICATE` | `commitRegistration` | `ref` already accepted (race with another commit) |
| `E_STORE_UNAVAILABLE` | `PakStore` | The DB cannot be opened (key missing or invalidated, file damaged) |

The existing `E_INVALID_ARGUMENT`, `E_KEYSTORE`, `E_INTERNAL`, `E_CAMERA_PERMISSION` and `E_CAMERA_UNAVAILABLE` also apply to these modules.

### 11.8 Consequences
- **android-native-dev**: the three modules, two views and codes above. All three ADRs are Accepted; PD-008 field-distribution preconditions still apply before any field use.
- **rn-dev**: the five Flow specs exactly as above (reviewed by lead-dev); logger codes; screens use only these results.
- **qa-engineer**: spec-shape test (no method or prop outside §11.2–§11.5); the closed-code test extended; PD-020 log scans on creation, pairing and PIN flows.
- **security-reviewer**: sign off §11.6 (PINs JS → native) and §11.7.

### 11.9 Clarifications (2026-12-09, lead-dev review of PD-070 step 4)

These notes make §11.1 and §11.4 precise. The method signatures stay the same. ADR-0004 §8 carries the matching PIN rules.

1. **Two levels of `pins_pending`.** The state gate (`PakAuth.verifyPin`, native `requireWindow`) needs the PINs for the device mode: agent + supervisor on an agent device, admin + supervisor on A01. **Registration-path** `PakStore` writes (`commitRegistration`, `recordRefusal`, manual-lookup counting, `resetManualLookup`) also need A01's agent PIN on the admin device (D-33). **Admin-only** privileged writes added later (import, merge, closure, snapshot, draw, hand-over, `promoteDevice`, `discardDevice`, `revokeDevice`) use the **state gate plus the required window**. They do not need A01's agent PIN, because an admin who never registers on A01 must still be able to import and close.
2. **First PINs.** The first admin and supervisor PINs on A01 are set only by `createEvent`, through the native `setInitialAdminPins`, which is not on the bridge. `setPin('admin')` from JS only changes an existing admin PIN, and only under an `admin` window. Without an admin PIN it rejects with `E_AUTH_REQUIRED`, and nothing resets the admin PIN (M3). On an agent device, the first agent and supervisor PINs are set without a window during the in-person `pins_pending` step (D-37). **On A01 the first agent PIN needs an `admin` or `supervisor` window.** Without one, anyone holding the unlocked A01 could set it and register on the authoritative device.
3. **`E_PIN_REUSED` is not a free oracle.** Each role X has a separate, persisted **reuse-check budget** in `auth_pin`, distinct from X's login failure count. Every `setPin` comparison against X's verifier, match or not, is charged to that budget **before** it is made. The budget follows the §8 login backoff schedule of ADR-0004 (same waits, `elapsedRealtime`, re-armed after reboot) but never locks permanently. While it has a wait in force, a `setPin` that needs a comparison against X rejects with `E_PIN_LOCKED` and compares nothing. X's own successful `verifyPin` resets the budget. PIN changes never read or write any login counter, so a reuse check can neither lock a role out of login nor clear its failures. The budget is crypto-shredded with the event. A permanently locked agent PIN is not compared. *(2026-12-09: replaces this item's first wording, under which each comparison counted as a failed login guess against X.)*
   - *Accepted residual risk (2026-12-09, security review of PD-070).* The login count and the reuse-check budget are independent, so an attacker holding an unlocked phone can spend both against one role in parallel. Once both are saturated on the 1 h step, that is about **2 guesses per hour** against that role instead of about 1. This is accepted as within D-39's residual risk (ADR-0004 §8): the screen lock and the hardware Keystore remain the controls, and the PIN is not a cryptographic boundary.
   - *Usability.* Legitimate PIN changes are charged too. On A01, each admin PIN change compares against the supervisor and, once it is set, the A01 agent PIN, so it charges both of those budgets. After 5 changes with no successful `verifyPin` by those roles in between, the 5th charge has armed the 30 s step, and the next change is refused with `E_PIN_LOCKED` for the backoff wait (30 s, then 1 min, 5 min…). The same applies to any role whose changes compare against others. The UI must say that PIN changes are paused and must offer a retry. `setPin` resolves `Promise<void>` and its rejection carries only the code (§9.3), so it gives **no** `retryAfterSec`. The UI shows a generic "try again in a few minutes" until the contract carries a wait. Adding a `retryAfterSec` to `setPin` is a signature change and needs a new amendment.
4. **Pessimistic counting.** `verifyPin` writes the failure before it compares. A success then writes the cleared count and opens the window. If the process is killed between the two writes, the guess stays counted even when it was right. This is accepted.
5. **`verifyPin` results.** `locked: true, retryAfterSec: 0` means the agent PIN is locked until a `supervisor` window sets a new one (PD-091 AC2). Admin and supervisor PINs never return it. A malformed PIN (not 4–6 ASCII digits) is counted as a wrong guess and resolves `ok: false`; it does not reject with `E_PIN_FORMAT`. A role that has no PIN yet on that device rejects with `E_PINS_PENDING`.
6. **Windows.** At most one window is open per process. A new successful `verifyPin` replaces the open one, whatever its role or event. `lockSession` and app background close windows **before** anything else, including the event-id check, so `lockSession` with a bad id still closes them.
7. **Agent PIN ≠ supervisor PIN on every device** (`E_PIN_REUSED`, charged as in item 3). The supervisor PIN gates the safeguards against a lone agent: reset of the agent PIN, the lookup lock, abandon and finish. If the two PINs could be equal, PD-070's "one agent alone cannot…" would mean nothing. The `E_PIN_REUSED` row of §11.7 now reads: "the new PIN equals a PIN it must differ from (supervisor ≠ admin; agent ≠ admin on A01; agent ≠ supervisor everywhere)". *Implementation is a follow-up to PD-070.*
8. **Audit reasons** for the PIN rows are `locked_agent_pin` and `reset_agent_pin` (ADR-0005 §6). They hold the role and the count, never a value.
