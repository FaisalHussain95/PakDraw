# ADR-0004: Event keys, admin/agent modes and device pairing

- Status: **Accepted** (2026-12-08, security-reviewed), revision 2. The security review of rev 2 returned "accept with changes". SR-H1 is closed by design, and the four-QR protocol is accepted as the minimum. The review's changes are folded in (marked *(SR rev 2)* in §0), and the re-check's B1/B2 fixes are in §10.1–§10.2. Owner answers are recorded as **D-38** (agent sweep 7 days after the event date, §10.1), **D-39** (PINs stay 4–6 digits, §8), **D-40** (admin Android 11+, §4.3) and **D-41** (ML Kit telemetry kept, ADR-0006 §5). The owner decisions it records (D-16, D-18, D-20, D-32…D-41) are final. The admin API floor is still subject to the pilot phone list (OQ-12). **D-44** (2026-12-09) extends the Android 11+ floor to every PakDraw phone (§1, §4.3, §11).
- Date: 2026-12-07 (rev 1), 2026-12-08 (rev 2); notes 2026-12-09 in §8 (PIN rules clarified at the PD-070 review) and for **D-44** (every phone Android 11+, minSdk 30: R5, R14, §1, §4, §4.1–§4.3, §5.7, §11, §16)
- Stories: PD-078 (main), PD-024 (folded in), PD-061, PD-070, PD-071, PD-073 (snapshot hash, §12), PD-074, PD-075, PD-076, PD-080, PD-082…PD-085, PD-092.
- Decisions recorded: D-5, D-16, D-18, D-20, D-24, D-25, D-32 (first device is admin, A01), D-33 (admin registers as A01), D-34 (no Live in V1), D-36 (expired cards always refused), D-37 (A02–A11, supervisor PIN typed on each agent, rules locked at first pairing or registration, pairing needs screen lock + admin PIN).
- Related: [ADR-0001](0001-parsing-hmac-location-and-bridge-contract.md) A4 (bridge methods and codes), [ADR-0005](0005-encrypted-storage-pakstore.md) (DB key, native-only tables), [ADR-0006](0006-qr-and-camera-views.md) (QR render and scan).

## 0. Revision 2: what changed

| # | Change | Why |
|---|---|---|
| R1 | `W` (the wrapped `K_ref`) is no longer in the pairing QR. It is a **separate final QR**, shown only after the admin approves the code, and imported only after the agent confirms it (§5) | SR-H1 |
| R2 | The agent **commits** to a secret nonce in its join QR and reveals it in a short **reveal QR** after it has seen the admin's keys. The code covers that nonce. Pairing is therefore **four** QRs (J, P, R, W), not three | Rev 1's code could be forced by a two-sided relay (§5.6). SR-H1's three-QR flow keeps that flaw |
| R3 | The device code is **pending** from the moment `W` is shown until the admin taps Done; it is never reused (§5.4) | SR-H1, PD-084 AC2 |
| R4 | Local **monotonic** 120 s deadlines replace the `expiry` field and its ±10 min wall-clock check (§5.3) | D-26 low |
| R5 | `setUnlockedDeviceRequired` fallback on API 24–27 (§11). *Superseded by D-44 (2026-12-09): minSdk 30, the flag is always set, no fallback* | D-26 low, PD-061 AC3 |
| R6 | `K_wrap` is bound to the **Android device credential**: a pairing window needs the screen lock and the admin PIN (§4, §5.1) | D-37 (PD-070 AC2b), owner-accepted |
| R7 | The **event config** travels in `P`, signed by `S_adm`, and the rules lock at the first pairing or registration (§6) | PD-085 AC3, D-37 |
| R8 | Device codes: A01 is the admin device, which registers too; agents are A02–A11 (§7) | D-32, D-33, D-37 |
| R9 | The supervisor PIN is typed on each agent after pairing and kept as a Keystore-bound verifier, never in a QR (§8) | D-37 |
| R10 | "Revocation takes effect at once" is reworded: a revoked device keeps what it already holds (§10) | D-26 low |
| R11 | Draw snapshot hash format (§12) | PD-073 AC1 (PO flag) |
| R12 | No Live device in V1 (§13) | D-34 |
| R13 | Screen-lock removal can destroy keys; native `isDeviceSecure` guard on resume and DB open; pilot matrix; warning text (§4.1) | *(SR rev 2)* H1 |
| R14 | `K_wrap` per-use on API 30+ (`CryptoObject` at approve and at creation); 24–29 documented (§4.2). *Since D-44 (2026-12-09) only the API 30+ path exists* | *(SR rev 2)* M1, L7 |
| R15 | No automatic session restart; 3 incomplete sessions per window; admin "Codes differ" closes the window; audit (§5.3) | *(SR rev 2)* M2 |
| R16 | `pins_pending` state; Done only after the agent shows "Ready"; supervisor never resets the admin PIN (§5.2, §8) | *(SR rev 2)* M3 |
| R17 | Agent "Finish event" gated by a signed final-batch receipt, and the 7-day sweep (§10.1, §10.2) | *(SR rev 2)* M4, D-38, PD-093 |
| R18 | PIN backoff schedule, PIN is not a crypto boundary; PINs stay 4–6 digits on every role, an owner-accepted residual risk (§8) | *(SR rev 2)* M8 |
| R19 | `unconfirmed`: promote by `S_dev` fingerprint or discard; codes not used up (§5.4) | *(SR rev 2)* M11 |
| R20 | StrongBox preferred, rollback limit (§4); strict peer-key validation (§5.1); one `S_dev` per attempt (§4); `eventDate` locked and kept out of logs (§6); "Codes match" delay (§5.2); A01 agent PIN ≠ admin PIN (§7); admin API 30+ (§4.3) | *(SR rev 2)* L3, L8, L9, L10, L11, L13, L15, L6 |

## 1. Context

- PakDraw runs without Internet. Multi-device exchange is by **encrypted, signed batch files** sent through any channel (D-5, D-35). Every file is hostile on import and public in transit.
- Cross-device duplicate detection needs **identical references on every device**: `ref = HMAC(K_ref, "PDv1|" + canonicalId)` (ADR-0001 §4.4), so every device of an event needs the same `K_ref`.
- Review H2: the ID space is small (10^13). Whoever holds `K_ref` can recover the ID behind every reference by enumeration, in about 15–20 minutes on one GPU. The whole protection is that `K_ref` stays secret.
- Review H3: the pairing must resist a rogue admin screen and a photographed QR, run fully native, and use one Keystore import path. SR-H1 (D-26): `W` must not be released before both operators have confirmed the code.
- Owner design (D-16): admin and agent modes. The admin device creates the event and its encryption key pair, and the private key never leaves it. Pairing is by a short-lived QR on a `FLAG_SECURE` screen, with a one-time code. Agents sign and encrypt their records to the admin. No admin key recovery (D-18).
- Invariant (`CLAUDE.md`, D-20): *"store only the per-event HMAC reference (the HMAC key leaves the admin device only through the pairing QR, and is stored Keystore-wrapped on each device; ADR-0004)"*.
- `minSdkVersion` is **30** on every PakDraw phone, admin and agent (*owner decision D-44, 2026-12-09*; it was 24, with admin-only API 30 under D-40). Keystore ECDH needs API 31. Keystore RSA-OAEP decryption, ECDSA P-256, HMAC and AES-GCM work from API 23. `setUnlockedDeviceRequired` needs API 28. `setUserAuthenticationParameters` needs API 30.

## 2. Decision summary

1. One **admin device** per event (the authoritative device, PLAN §6.1): the first device, which creates the event, is **A01** and also registers participants (D-32, D-33). Up to 10 **agent devices**, A02–A11, join by pairing (D-37).
2. **Pairing** is four QR scans in person (§5): the agent's join QR `J` (with a commitment), the admin's pairing QR `P` (keys and signed event config, **no secret**), the agent's reveal QR `R`, then, only after both operators confirm the same 6-digit code, the admin's key QR `W`. The admin opens a pairing window with the **admin PIN plus the Android device credential**.
3. **Agent → admin**: hybrid encryption to the admin's RSA-3072 key, signed with the agent's Keystore ECDSA P-256 key (§9.1). **Admin → agents** (index, after V1): per-agent wrapped DEK, signed by `S_adm`, monotonic epoch (§9.2).
4. **Storage**: every long-lived key is in the Android Keystore, non-exportable, hardware-backed (TEE or StrongBox, PD-061). The event DB is SQLCipher under a Keystore-wrapped key (ADR-0005).
5. **No admin key recovery** (D-18, §14).
6. All of this is **native**. JS sees states, codes, the device code, the event name, a key fingerprint and the 6-digit code (ADR-0001 A4).

## 3. Exact invariant rule

This ADR implements the `CLAUDE.md` rule word for word:

> store only the per-event HMAC reference (the HMAC key leaves the admin device only through the pairing QR, and is stored Keystore-wrapped on each device; ADR-0004)

- **"leaves the admin device only through the pairing QR"**: `K_ref` is generated on the admin device. Its bytes leave that device only inside the final pairing QR `W` (§5), AEAD-wrapped for one agent, after both operators confirmed the code. Never in a batch file, index, export, log, backup, screenshot (`FLAG_SECURE`), JS value or crash report.
- **"stored Keystore-wrapped on each device"**: on every device `K_ref` is an Android Keystore key, non-exportable. One exception, on the admin only: a copy encrypted under `K_wrap`, needed to build later `W` QRs, destroyed at event close. Raw `K_ref` bytes exist only briefly in native memory (creation on the admin; building or opening `W`) and are zeroed right after use.

## 4. Key set

| Key | Where | Type and Keystore flags | Created | Leaves the device? | End |
|---|---|---|---|---|---|
| `K_ref` | Admin + every agent | HMAC-SHA256, 256-bit, `SecretKeyEntry` import, non-exportable, `setUnlockedDeviceRequired(true)` (always, D-44), **StrongBox preferred** (`setIsStrongBoxBacked`, TEE if StrongBox is absent or refuses the key) | Admin, at event creation (`SecureRandom`) | Only in `W`, wrapped (§5) | Not rotatable within an event. Deleted at event close (admin), finish or abandon (agents, §10.1) |
| `K_ref` admin copy | Admin | AES-256-GCM ciphertext under `K_wrap`, in the event DB native-only `keys_meta` table (ADR-0005 §6) | Event creation | No | Deleted at event close |
| `K_wrap` | Admin | AES-256-GCM, non-exportable, `setUserAuthenticationRequired(true)`, `setInvalidatedByBiometricEnrollment(false)`. `setUserAuthenticationParameters(0, AUTH_DEVICE_CREDENTIAL)`, so **every** use needs a fresh credential bound to that `Cipher` (§4.2). (The API 24–29 validity-duration variant is gone since D-44.) | Event creation | No | Deleted at event close |
| `E_adm` | Admin (private), agents (public) | RSA-3072 `PURPOSE_DECRYPT`, OAEP SHA-256 / MGF1-SHA-1 | Event creation | Private never (D-16, D-18). Public in `P` | Deleted at purge |
| `S_adm` | Admin (private), agents (public) | ECDSA P-256 | Event creation | Public only, in `P` | Deleted at purge |
| `S_dev` | Each agent (private), admin (public, per device code) | ECDSA P-256, non-exportable, `setUnlockedDeviceRequired(true)`. **One key per join attempt** (alias `pd.join.<random>`), deleted when that attempt aborts or expires; orphan `pd.join.*` aliases are swept at launch | Agent, when it builds `J` | Public only, in `J` | Deleted at finish or abandon. Re-pairing = new key = new device code |
| `K_dev` | Admin + that agent | AES-256-GCM from the pairing HKDF. Agent: Keystore import. Admin: wrapped under a non-auth-bound Keystore AES key | Pairing | Never transmitted | Replaced by re-pairing, dropped on revocation |
| `K_pin` | Each device | HMAC-SHA256 Keystore key for the PIN verifiers (§8) | Event creation (admin) or pairing (agent) | Never | Deleted with the event DB key |
| DB key | Each device | 32 random bytes, wrapped by a Keystore AES-256-GCM key (ADR-0005 §4) | Event creation or pairing | Never | Wrapping key deleted at purge, finish or abandon (crypto-shredding) |

**Lifecycle words.** *Close registration* (PD-072) ends registration and imports. The admin keeps every key it needs for the draw and hand-over. *Event close* is the end of the event on the admin, after hand-over: pairing and exchange keys are deleted (`K_ref`, its copy, `K_wrap`, `K_dev` copies), and the DB stays readable as history. *Finish* (agent, §10.1), *purge* (retention, OQ-5) and *abandon* (PD-092) delete the DB wrapping key and every remaining key of the event: crypto-shredding (ADR-0005 §4).

**Limit of crypto-shredding (rollback).** Deleting a Keystore key destroys the data only if the deleted key blob cannot be brought back. On devices whose Keystore does not offer rollback resistance, an attacker who imaged the phone's `/data` **before** the deletion and still has the phone can restore the old blob. StrongBox keys, and TEEs with rollback-resistant storage, prevent this. `PakEvent.checkDevice()` reports the Keystore level, and the residual risk is accepted for TEE-only phones.

Ephemeral ECDH P-256 key pairs `e_dev`, `e_adm` are software keys in native memory only, single-use, dropped at the end of the session (§5.3). Keystore ECDH needs API 31 and these keys protect one 2-minute session.

RSA-3072 for `E_adm` (unchanged from rev 1): Keystore RSA-OAEP decryption works on every supported API, so there is one code path. Before API 34 the Keystore supports MGF1-SHA-1 only, so the agent's software encryptor sets `OAEPParameterSpec("SHA-256", "MGF1", MGF1ParameterSpec.SHA1, PSpecified.DEFAULT)` explicitly. RSA-3072 key generation can take seconds on a low-end TEE: once per event, behind a progress screen. Revisit P-256 ECIES when `minSdk` reaches 31.

### 4.1 Screen lock removal (security review H1)
- **What can happen.** Removing the screen lock permanently invalidates `K_wrap`. On some Android 12+ builds it can also make keys created with `setUnlockedDeviceRequired(true)` **permanently unusable**: `K_ref`, `S_dev`, `K_dev`, `K_pin` and the DB wrapping key. On the admin that loses the event (no recovery, D-18). On an agent it loses the device's unsent registrations. Rev 2's claim that "paired devices, registration and the draw are not affected" is withdrawn: what survives is device- and version-dependent until the pilot matrix below is run.
- **Native guard.** On every app resume and before every DB open, native checks `KeyguardManager.isDeviceSecure()`. If false, every `PakEvent`, `PakStore`, `PakAuth` and key-using `PakScanner` call rejects with `E_DEVICE_NOT_SECURE`, and the UI shows "Set your screen lock again to continue" until the lock is back. The guard stops use. It cannot undo an invalidation that the OS already applied.
- **Warning.** The creation warning (PD-083 AC3), the pairing screens and the field guide say, in EN/UR: "Never remove or turn off this phone's screen lock during the event. Doing so can make the event's data unreadable on this phone." The PO adds this text to PD-083 AC3 and PD-085.
- **Pilot test matrix** (android-native-dev with qa-engineer, before any field use): on API 30, 31, 33, 34 and 35 emulators (28 and 29 dropped by D-44, 2026-12-09) and on every pilot phone, for each key of this table, record usable / invalidated after (a) changing the lock PIN, (b) switching PIN → pattern, (c) removing the lock then re-adding it, (d) removing it and rebooting. Results in `docs/qa/`. Any key that does not survive (a) or (b) blocks field use on that phone model.

### 4.2 `K_wrap` and the device credential (security review M1, L7)
- **API 30+ (per-use).** The timeout is 0, so `K_wrap` works only through a `Cipher` authorized by `BiometricPrompt` with `DEVICE_CREDENTIAL` and a `CryptoObject`. Native shows that prompt at exactly two moments:
  - at **"Codes match — approve"** (§5.2 step 6), on the `DECRYPT` cipher that unwraps the `K_ref` copy for that one `W`;
  - at **`createEvent`** (L7), on the `ENCRYPT` cipher that wraps the first `K_ref` copy. If the admin cancels, creation is rolled back (PD-083 AC4) and nothing is persisted.
  A normal phone unlock does not authorize `K_wrap`, and an earlier prompt cannot be reused.
- **Opening a pairing window**: the admin PIN (PakAuth), then a device-credential confirmation (`BiometricPrompt` `DEVICE_CREDENTIAL`, no `CryptoObject`: a UI gate, D-37). The window ends after 3 incomplete sessions, on "Codes differ" at the admin, when the admin leaves the pairing screen, or on background (§5.3).
- *(API 24–29 validity-duration branch: removed by D-44, 2026-12-09. minSdk is 30, so only the per-use path above exists.)*
- Removing the screen lock invalidates `K_wrap` (§4.1): `startPairing` then rejects with `E_KEY_INVALIDATED`.

### 4.3 Admin device API floor (security review L6, D-40)
- The **admin** device needs API 30+ (for §4.2's per-use credential) and a **hardware-backed Keystore with no software exception**. `createEvent` rejects a software Keystore with `E_KEYSTORE_NOT_HARDWARE`. `E_DEVICE_UNSUPPORTED` stays in the code list as a defensive check; with minSdk 30 the app cannot be installed below API 30.
- **Agents**: also API 30+ (D-44). The PD-061 AC1 logged exception for a software Keystore stays available to agents only.
- **Owner decision D-40**: admin Android 11 (API 30)+, hardware Keystore, no exception.
- **Owner decision D-44 (2026-12-09)**: **every** PakDraw phone, admin and agent, needs Android 11+ (`minSdkVersion 30` in `mobile/android/build.gradle`). This supersedes the agents' `minSdk` 24, the §11 fallback and the Android 7–8 "reduced protection" notice (PD-085 AC1b). The pilot phone list (OQ-12) is checked against API 30.

## 5. Pairing protocol (native, in person), rev 2

### 5.1 Preconditions and authorization
- Both devices: secure lock screen (`isDeviceSecure`, else `E_DEVICE_NOT_SECURE`), checked again on every resume (§4.1). Hardware-backed Keystore (else `E_KEYSTORE_NOT_HARDWARE`; agents may have a logged exception, §4.3). All pairing screens are `FLAG_SECURE`.
- Admin: the event exists, fewer than 10 devices are `pending`, `active` or `unconfirmed` (else `E_PAIR_LIMIT`), and a pairing window is open (§4.2, else `E_AUTH_REQUIRED`).
- Agent: the device has no active event (else `E_PAIR_WRONG_MODE`).
- **Peer-key validation (L8)**, on every key read from a QR, before any use: P-256 points are 65-byte uncompressed, on the curve, not the point at infinity (`e_*`, `S_dev`, `S_adm`); `E_adm.pub` is a well-formed SPKI with a modulus of exactly 3072 bits and exponent 65537; ECDSA signatures are strict DER with `0 < r, s < n`. Anything else → `E_PAIR_INVALID_QR`.

### 5.2 Messages
All QR payloads are binary (QR byte mode), built and parsed in Kotlin only: magic `PD`, version `0x02`, a type byte, then fixed-order fields, each length-prefixed (u16, big-endian). Unknown version or type, a wrong length, or trailing bytes → `E_PAIR_INVALID_QR`. Notation: `‖` is concatenation of length-prefixed fields.

1. **Agent shows `J`.** It generates a new `S_dev` for this attempt (Keystore alias `pd.join.<random>`, §4), `e_dev`, a 16-byte `nonce_dev` and a 16-byte secret `r_dev`.
   `J = {type J, nonce_dev, C = SHA-256("PDPAIR2|commit" ‖ r_dev), S_dev.pub, e_dev.pub}` (about 190 bytes). Only public values and a commitment.
2. **Admin scans `J`, shows `P`.** It generates `e_adm` and a 16-byte `nonce_adm`, and reserves the next never-used device code (A02…A11).
   - `tag = first 8 bytes of SHA-256("PDPAIR2|tag" ‖ nonce_dev ‖ nonce_adm)` labels the session in `P`, `R` and `W`.
   - `P_body = {type P, tag, nonce_adm, eventId, deviceCode, E_adm.pub, S_adm.pub, e_adm.pub, cfg, cfgSig}` (cfg and `cfgSig`: §6).
   - `TH = SHA-256("PDPAIR2|th" ‖ J ‖ P_body)`; `Z = ECDH(e_adm, e_dev)`.
   - `(KEK, K_dev, K_sas) = HKDF-SHA256(IKM = Z, salt = TH, info = "PDPAIR2|kek" / "PDPAIR2|kdev" / "PDPAIR2|sas")`, 32 bytes each.
   - `P = P_body ‖ sig`, with `sig = ECDSA(S_adm, TH)`. `P` carries **no secret** and no `W`.
3. **Agent scans `P`.** It checks the tag, recomputes `TH` from its own `J`, validates every key (§5.1), verifies `sig` and `cfgSig` with `S_adm.pub`, derives `Z` and the keys, and shows `R = {type R, tag, r_dev}` together with the event name, the admin-key fingerprint (§5.5) and the code. Any failure → `E_PAIR_INVALID_QR`, nothing kept.
4. **Admin scans `R`.** It checks the tag and that `SHA-256("PDPAIR2|commit" ‖ r_dev) = C` (else `E_PAIR_INVALID_QR`), validates `S_dev.pub` and `e_dev.pub` (§5.1, done at `J` scan), then shows the code, the event name and its own fingerprint.
   `code = 6 digits = (31-bit dynamic truncation of HMAC-SHA256(K_sas, "PDPAIR2|sas" ‖ r_dev ‖ nonce_adm)) mod 10^6`, zero-padded, shown LTR as `123 456`.
5. **Both operators compare.** Each taps "Codes match" or "Codes differ". "Codes match" is enabled only after the code has been on screen for 1.5 s, and is placed away from where the previous step's button ("Next") was, so a double tap cannot carry through (L11). "Differ" on either side aborts that side (`E_PAIR_CODE_MISMATCH`, audit `pair_code_mismatch`); on the admin it also closes the pairing window (§5.3). The other side then times out or is cancelled. The agent now waits for `W`. It refuses any `W` before its own operator tapped "Codes match" (`E_PAIR_WRONG_STEP`).
6. **Admin approves → shows `W`.** Only after the admin's "Codes match — approve" and the device-credential prompt bound to the unwrap `Cipher` (§4.2): unwrap the `K_ref` copy with `K_wrap`, then
   `W = {type W, tag, iv(12), AES-256-GCM(KEK, K_ref, AAD = "PDPAIR2|w" ‖ TH ‖ deviceCode)}` (about 80 bytes). Zero `K_ref` at once. The device code becomes `pending` with `S_dev.pub` (§5.4).
7. **Agent scans `W`.** Tag check (another session → `E_PAIR_WRONG_SESSION`), AEAD open (failure → `E_PAIR_INVALID_QR`), then in one native transaction: import `K_ref` and `K_dev` (`SecretKeyEntry`, non-exportable), create the DB key and `K_pin` (ADR-0005), store `eventId`, `deviceCode`, `E_adm.pub`, `S_adm.pub`, `cfg`, `cfgSig` and the fingerprint, and zero every raw buffer (`K_ref`, `KEK`, `K_dev`, `K_sas`, `Z`, `r_dev`, the `e_*` private keys). The event is now in the native `pins_pending` state (§8): no registration, export or privileged call works yet. A kill during this step leaves a `joining` row that the next launch purges with its aliases (PD-082 AC2).
8. **Agent PINs, then "Ready".** The agent sets its agent PIN and the supervisor types the supervisor PIN twice (§8, PD-085 AC4). Only then does the agent leave `pins_pending` and show **"Ready — A0x"** with its `S_dev` fingerprint (§5.4).
9. **Admin taps Done** after seeing "Ready — A0x" on the agent, within 180 s of showing `W` (§5.3) → the device code is `active`, `lastAcceptedSeq = 0`. Without Done in time it becomes `unconfirmed` (§5.4).

### 5.3 Deadlines and session limits (monotonic, no wall clock)
- No timestamp is carried in any QR. Each device runs its own deadlines on `SystemClock.elapsedRealtime()` (monotonic, counts deep sleep, immune to clock changes):
  - agent: `J` is valid for 120 s; then the session ends 120 s after it scanned `P`;
  - admin: the session ends 120 s after it scanned `J`, except the final wait for "Ready" (§5.2 step 8), which has its own 180 s deadline from the moment `W` is shown.
- At a deadline a device drops its ephemeral keys, `r_dev`/`nonce_*`, derived keys and (agent) the attempt's `S_dev` alias, blanks the QR view and reports `E_PAIR_EXPIRED`. A `P`, `R` or `W` from that session then fails the tag check or the AEAD on every device.
- **No automatic restart (M2).** Neither device starts a new session by itself: an expired `J` is not regenerated. The operator taps "Try again", which is a new session.
- **Limits per pairing window (M2).** At most **3 incomplete sessions** (expired, cancelled or mismatched) per window. Then the window closes, and the admin needs the admin PIN and the device credential again. **"Codes differ" on the admin closes the window at once.**
- **Audit (M2)**: `pair_code_mismatch` and `pair_abandoned` (expired or cancelled after `J` was scanned), with the device code only (ADR-0005 §6).
- Why monotonic and not ±10 min: the two clocks are never compared, so skew and wrong time zones cannot break pairing, and a device clock set back cannot stretch a session.

### 5.4 Device code states
| State | Entered when | Batches accepted? | Code reusable? |
|---|---|---|---|
| (reserved) | Admin scanned `J` | — | Released on abort before `W`; no code consumed (PD-084 AC2) |
| `pending` | `W` shown | No | — |
| `active` | Admin tapped Done after the agent showed "Ready" (§5.2 step 8) | Yes (PD-074) | Never |
| `unconfirmed` | `W` was shown but Done was not tapped before the 180 s deadline | No | See below |
| `discarded` | Supervisor discarded an `unconfirmed` device | No, ever (its `S_dev` is kept on a deny list) | **Yes**: no batch was ever accepted under it |
| `revoked` | Supervisor revoke (§10) | Up to the last accepted sequence | Never (PD-071 AC3) |

**`unconfirmed` (M11).** `K_ref` may have reached a device the admin did not confirm, so:
- The admin shows it **prominently**: a red banner on the dashboard and at the top of the device list, "A0x not confirmed: check or discard", until resolved. Audit `pair_unconfirmed`.
- **Promote in person**: with the supervisor PIN, the admin shows the `S_dev` fingerprint it stored (`first 8 bytes of SHA-256("PDPAIR2|devfp" ‖ S_dev.pub)`, same display as §5.5) and the agent shows its own on its Start screen. If they match, the supervisor taps Promote → `active`.
- **Or discard**: the supervisor abandons the event on that phone (PD-092, crypto-shredding), and the admin, with the supervisor PIN, marks the code `discarded`. The phone then re-pairs as a new session.
- **Codes are not used up.** A `discarded` code goes back to the pool because nothing was ever accepted under it, and its old `S_dev` stays on a deny list, so an old batch claiming that code is still rejected. The limit of 10 counts `pending`, `active` and `unconfirmed` devices, not codes ever issued. Revoked codes stay consumed (PD-071 AC3).

### 5.5 Fingerprint
`fp = first 8 bytes of SHA-256("PDPAIR2|fp" ‖ E_adm.pub ‖ S_adm.pub)`, shown as 16 uppercase hex characters in four groups of four (`3F2A 9C01 B7E4 0D5C`), on the admin's pairing and event screens and on the agent at the code step (PD-078 AC3a, SR-M7). It is a second check for the operators. The code (§5.6) is the primary one.

### 5.6 What it protects against
- **Photographed QRs (PD-078 AC8).** `J`, `P` and `R` carry public values only. `W` opens only with `KEK`, which needs `e_dev` or `e_adm`. Both existed only in memory for this session. A photo of any or all four QRs gives neither `K_ref` nor a paired device.
- **Rogue agent / attacker join QR (SR-H1 test).** The admin learns `S_dev.pub` only by scanning `J` in person. Without the admin's "Codes match — approve", `W` is never built. Test: scanning an attacker `J` and never approving yields no `W`, and the reserved code is released.
- **Rogue admin screen (H3a) and two-sided relay.** With rev 1's two messages, an attacker device placed between the phones (showing its own `J'` to the admin and its own `P'` to the agent) can choose its second ephemeral key *after* seeing everything else, and try about 10^6 keys in seconds until both codes match. SR-H1's third QR does not change this, since `W` would then go to the attacker. Rev 2 adds the commitment `C` in `J`. The attacker must give the agent `P'` before the agent reveals `r_dev`, and gave the admin `C'` before seeing `nonce_adm`. So it cannot aim either code: a match is a 10^-6 chance per attempt, and every mismatch aborts. This is the standard commit-then-reveal numeric comparison (as in Bluetooth Secure Simple Pairing).
- **Replay.** Ephemeral keys are single-use, deadlines are local (§5.3), the tag binds `P`, `R`, `W` to one session, and the AAD of `W` binds `TH` and the device code.

### 5.7 Import path
`SecretKeyEntry` import with zeroed buffers, not `WrappedKeyEntry` (unchanged from rev 1: secure import has uneven vendor support; the API 28 floor it needed is moot since D-44). `K_ref` passes through native memory for milliseconds, as on the admin at creation. One path only.

### 5.8 QR sizes
`J` ≈ 190 B, `R` ≈ 40 B, `W` ≈ 80 B. `P` ≈ 1.0–1.2 KB (RSA-3072 SPKI ≈ 420 B, signed cfg ≈ 300–500 B with an Urdu event name). Rendered at error-correction **L** (screen to camera, no print damage), that is about QR version 25–28 (ADR-0006). PD-078 measures scan time on the pilot low-end phones. Fallback if too slow: move `cfg` and `cfgSig` into the `W` plaintext and keep only the event name in `P` (the name stays bound by `sig`). `E_adm.pub` is never dropped from `P`.

## 6. Event config: signed in `P`, locked at first use

- `cfg` is canonical bytes built in Kotlin: `{v:1, eventId, name (UTF-8 NFC, ≤ 60 chars), eventDate (YYYY-MM-DD, the event day, not a person's date), minAge, cap, display: 'ticket'|'ticket_name', expiredCards: 'refuse' (fixed, D-36), referenceDateRule: 'event_day', leapDayRule: 'mar1', supervisorContact (optional, ≤ 40 chars)}`.
- `cfgSig = ECDSA(S_adm, "PDCFG1" ‖ cfg)`. The agent stores `cfg` and `cfgSig` and re-verifies them with the stored `S_adm.pub` each time it loads the event. JS gets the decoded rules from `PakStore.getActiveEvent()` (ADR-0005), never the bytes or the signature.
- **Lock (D-37, PD-083 AC5).** The rules (minimum age, cap, display) and the **event date** (L10: it drives the majority reference date and the §10.1 sweep) become read-only natively when the first pairing session reaches `show_pairing_qr` (a signed copy has then left the device) or at the first committed registration, whichever comes first. A later edit attempt → `E_RULES_LOCKED`. Changing a rule means a new event.
- The event name and the event date are never logged (L15; PD-083 AC6 for the name). Name and supervisor contact stay editable on the admin (PD-083 AC5). In V1 agents keep the values from pairing. After V1 the signed index (PD-075) carries updates under a new `cfg` with the same rules and a higher version.
- This answers PD-085 AC3: the rules reach the agent **in `P`, signed by the admin**.

## 7. Device codes and roles

- **A01** is the admin device. It is the authoritative device and also registers participants through "Register as A01" under the agent PIN, never during a draw or a hand-over (D-32, D-33, PD-086 AC6). Its registrations go straight into the event DB, and it has no batch export. A01's agent PIN must differ from the admin PIN (`E_PIN_REUSED`, L13).
- **A02–A11** are agent devices, assigned lowest free code first (§5.4). Revoked codes are never reassigned. Discarded `unconfirmed` codes are (§5.4).
- Ticket numbering per device is OQ-13; nothing here depends on it.

## 8. PINs: Keystore-bound verifiers, never in a QR

- Roles (PD-070): **admin** PIN (admin device), **agent** PIN (every device, A01 included), **supervisor** PIN (every device).
- **Length (owner decision D-39)**: every PIN (admin, agent, supervisor) is **4–6 digits** (PD-063). The owner declined 6-digit admin and supervisor PINs. **Owner-accepted residual risk**: a 4-digit admin or supervisor PIN falls in minutes to the rooted, unlocked-phone attacker below, and in at most about 10^4 tries against the in-app backoff. The backoff and the screen lock are the controls.
- Each device stores per role `verifier = HMAC-SHA256(K_pin, "PDPIN1" ‖ eventId ‖ role ‖ salt ‖ pin)` with a random 16-byte salt, in the native-only `auth_pin` table (ADR-0005 §6).
- **The PIN is an authorization control, not a cryptographic boundary.** It gates actions in the app. It protects no key: `K_pin` and the event keys are usable on an unlocked phone without it. On a rooted, unlocked phone, an attacker can call the Keystore HMAC directly and try every PIN: about 10^4 tries for 4 digits (minutes) and 10^6 for 6 digits (one to a few hours at 5–20 ms per Keystore call). The protection against that attacker is the screen lock and the hardware Keystore, not the PIN.
- **Backoff schedule (M8)**, computed only from the **persisted failure count** for that role:

  | Consecutive failures | Wait before the next try |
  |---|---|
  | 1–4 | none |
  | 5 | 30 s |
  | 6 | 1 min |
  | 7 | 5 min |
  | 8 | 15 min |
  | 9 and more | 1 h each |

  - The wait is timed with `SystemClock.elapsedRealtime()` from the last failure, never with the wall clock, so a clock change cannot shorten it.
  - After a reboot (detected with `Settings.Global.BOOT_COUNT`), the **full** wait for the current count re-arms from boot.
  - A success resets the count. Failures are written before the result is returned, so a kill cannot skip one.
  - Agent PIN: after 10 failures it is locked until the supervisor resets it (PD-091 AC2). Admin and supervisor PINs have no reset path, so they stay on the 1 h schedule and never lock permanently.
- The supervisor sets the supervisor PIN on the admin at creation. On each agent, right after pairing, the supervisor **types it again** (D-37), twice, since the agent cannot check it against the admin's (no verifier travels). The PIN, its verifier and its salt never appear in a QR, batch, index, log or export.
- **The supervisor can never reset the admin PIN** (M3). A forgotten admin PIN means no more admin actions on that event. The phone itself keeps its data until purge (D-18 applies).
- **Pins pending (M3).** On an agent, the event is in a native `pins_pending` state from the import of `W` until both the agent and the supervisor PINs are set. In that state every registration, export and privileged call rejects with `E_PINS_PENDING`.
- Privileged native calls (revoke, discard, promote, reset the lookup lock, finish, abandon, closure exception, cancel a draw result) check a short native authorization window opened by a successful `verifyPin` for the required role. JS never holds a token (ADR-0001 A4).
- **Note (2026-12-09, lead-dev review of PD-070).** The bridge-level details are in ADR-0001 §11.9.
  - *Distinct PINs.* Agent ≠ supervisor on every device, in addition to supervisor ≠ admin and agent ≠ admin on A01. A device can check this because both verifiers are local. Reuse comparisons are rate-limited by a separate, persisted per-role reuse-check budget, not by the login counters: see ADR-0001 §11.9 item 3 (same backoff schedule as logins, no permanent lock, reset by that role's own successful `verifyPin`; PIN changes never touch login counters). *2026-12-09: this replaces the earlier rule that each comparison counted as a failed login guess against the other role.* Because the two budgets are independent, a saturated attacker gets about 2 guesses per hour against one role instead of about 1. This is accepted under D-39 (above). Frequent PIN changes can also be paused by `E_PIN_LOCKED` (ADR-0001 §11.9 item 3).
  - *Counting.* "Failures are written before the result is returned" is tightened: the failure is written **before the comparison**. A success then clears the count. A malformed PIN counts as a wrong guess.
  - *Pins pending on A01.* A01 is never in `pins_pending` once `createEvent` has set the admin and supervisor PINs. Its registration path still needs A01's agent PIN (§7, D-33). Admin-only actions do not.
  - *A01 agent PIN.* The first one is set under an `admin` or `supervisor` window. Later the agent changes it under its own window, or a supervisor resets it.

## 9. Batch crypto envelope (file-based, D-5, D-35)

Unchanged from rev 1 except §9.2's revocation wording. The batch format and validator are PD-074.

### 9.1 Agent → admin
- Inner payload: the PD-074 AC1 fields only (references, birth year, ticket numbers, reason codes, business fields). No ID, no name, no full date.
- **Sign**: `σ = ECDSA-P256(S_dev, "PDBATCH1" ‖ eventId ‖ deviceCode ‖ seqFrom ‖ seqTo ‖ SHA-256(opIds) ‖ SHA-256(payload))`.
- **Encrypt** (sign-then-encrypt): a random 256-bit DEK, `wrappedDEK = RSA-OAEP(E_adm.pub, DEK)`, then `AES-256-GCM(DEK, signedPayload, AAD = header ‖ wrappedDEK)`.
- **Cleartext header**: format version and a random 16-byte file id only (PD-074 AC8). The admin finds the event by trial OAEP unwrap with each of its events' private keys.
- Padding to size buckets (PD-074 AC13), a size cap before any decryption (AC12), no compression.
- The agent cannot decrypt its own exported batches.

### 9.2 Admin → agents (HMAC index, PD-075, after Admin V1)
- Inner payload: reference, ticket number and origin device code only (review L5), plus `epoch`, `closed` and, when changed, the new `cfg` (§6).
- Signed by `S_adm` over `"PDINDEX1" ‖ eventId ‖ epoch ‖ SHA-256(payload)`.
- Encrypted under a random DEK (AES-256-GCM). The DEK is wrapped once per **active** agent under its `K_dev` (at most 10 entries, no device codes in clear). Agents trial-unwrap.
- An agent rejects an `epoch` ≤ the one it holds (PD-074 AC11).

### 9.3 Replay protection
- Agent batches: strictly monotonic signed sequence per device; `lastAcceptedSeq` per device code on the admin; identical re-import = `replay` no-op; same op id with different content rejects the batch and flags it (PD-074 AC4, AC9). The signature binds `eventId` and `deviceCode`.
- Index: monotonic signed `epoch`. Pairing: §5.3. Late batches after closure: rejected (PD-074 AC3).

## 10. Revoking a lost agent device (reworded, R10)

- The supervisor revokes a device code **at its last accepted sequence** (PD-071 AC2, PD-074 AC10). Earlier operations stay. Later batches signed by that `S_dev` are rejected as `revoked`.
- Revocation stops what the admin accepts and sends **from now on**: the device's batches, and new index epochs (it is no longer a recipient). It does **not** take back what the device already holds: `K_ref`, `S_dev`, its own registrations and any index copy it received. Using those requires unlocking that phone (mandatory screen lock, §11, agent PIN, hardware-backed keys).
- `K_ref` cannot be rotated within the event. If the lost phone is unlocked and its Keystore broken, every reference of the event is exposed to brute force (H2). Accepted residual risk with these mitigations: hardware-backed Keystore, mandatory screen lock, short event lifetime, crypto-shredding (§10.1), PDv2 slow-hash references if PD-061 AC4 allows.
- Registrations never exported from a lost device are lost. The field guide tells agents to export often.

### 10.1 Agents delete their keys in V1 (security review M4; D-38, PD-093)
V1 has no index broadcast, so an agent never learns that the event closed. Two mechanisms:
- **"Finish event on this phone"** (PD-093 AC1): enabled on an agent only after it has verified a **signed final-batch receipt** from the admin (§10.2). It then runs under the **supervisor PIN** and crypto-shreds `K_ref`, `S_dev`, `K_dev`, `K_pin` and the DB wrapping key, in ADR-0005 §4 order, plus pending export files, then shows "Create / Join" again. Same code path as abandon (PD-092), with reason `finished`. Without a verified receipt the action is not offered and native rejects it with `E_RECEIPT_REQUIRED`.
- **Automatic sweep (D-38)**: the sweep is due at the next app start **or resume** once `effectiveNow > eventDate + 7 days`. `effectiveNow = max(wall clock, persisted high-water mark of every wall-clock time seen)`, so setting the clock back never postpones it. When it is due:
  - if the phone holds **no operation that was never exported**, or holds a **verified receipt** (§10.2), the event is crypto-shredded at once, with an EN/UR notice afterwards;
  - otherwise native first shows a **blocking "Export final batch now"** step: one gesture builds and shares the final batch (§10.2 step 1). Erasure happens only after that export completes or a verified receipt is scanned. Nothing else in the app is reachable meanwhile, except abandon (PD-092, supervisor PIN).
  - So a wrong clock (set forward by mistake) can trigger the sweep early, but it cannot erase operations that were never exported. D-38 accepts loss after 7 days for data the agent failed to hand over. It does not accept early loss from a clock error, and this design does not cause any.
  - The admin is not swept in V1 (retention, OQ-5).

### 10.2 Final-batch receipt (PD-093 AC1)
The receipt proves to the agent that **the admin imported exactly the agent's final batch, with nothing missing**, before the agent may erase. It works offline and holds no identity data.
1. **Agent, "Send final batch"** (PD-075): native builds the final batch (PD-074 flag `final = true`, covering every operation up to `lastSeq`), then blocks further registration on that device (`E_EVENT_FINISHING`). It stores in its native-only `final_batch` table: `lastSeq`, `fileId` (the random 16-byte id of the cleartext header, §9.1) and `batchHash = SHA-256(the exact exported file bytes)`.
   - **Irreversible (B1).** Native offers no way to leave the finishing state: no method, flag or supervisor action re-opens registration on that device for this event. The only ways out are finish, abandon or the sweep.
   - **If it is ever made reversible** (a later amendment), re-opening must delete the `final_batch` row, `receiptVerified` included, in the same transaction, so a receipt can never cover operations added afterwards.
   - **Re-sending the final batch** (for example, the first share failed) re-exports the **identical stored bytes**: same `fileId`, same `batchHash`, so an earlier receipt stays valid for exactly that file. If native must rebuild the file instead (the stored ciphertext is gone), it writes a new `final_batch` row with a new `fileId` and hash and clears `receiptVerified`, which invalidates any earlier receipt.
   - **Test (qa-engineer)**: after "Send final batch", every registration call returns `E_EVENT_FINISHING` and no API re-opens it. A re-send gives byte-identical output and the earlier receipt still verifies. A forced rebuild yields a new `fileId`, `receiptVerified = false`, and the earlier receipt then fails with `E_RECEIPT_MISMATCH`.
2. **Admin, import** (PD-076): after a successful import of a batch with `final = true` from device `A0x`, and **only if** that device has no missing sequence up to `lastSeq` (PD-072 AC2), the device list offers "Show receipt". Native builds:
   `F = {type F (0x05), eventId, deviceCode, lastSeq, fileId, batchHash, sig}`, with
   `sig = ECDSA(S_adm, "PDRECEIPT1" ‖ eventId ‖ deviceCode ‖ lastSeq ‖ fileId ‖ batchHash)`,
   where `batchHash` is SHA-256 of the file bytes the admin imported. Binary, same framing as §5.2, about 170 bytes. It is shown in `PakQrView` on a `FLAG_SECURE` screen. It is public data: device code, a counter, a random id and hashes.
3. **Agent, scan**: in `PakCameraView` `purpose: 'qr'`, native checks the framing, then `sig` with the stored `S_adm.pub`, then that `eventId`, `deviceCode`, `lastSeq`, `fileId` and `batchHash` all equal its `final_batch` row.
   - Bad format or signature, another event or another device → `E_RECEIPT_INVALID`.
   - A valid receipt for a different batch or sequence (for example an earlier, non-final file) → `E_RECEIPT_MISMATCH`, and "Finish event" stays off.
   - Success: `final_batch.receiptVerified = true` (native-only), audit `final_receipt` (device code only), and "Finish event on this phone" is enabled.
- **Why a signed QR, not a short code**: a code typed or compared on both phones cannot be checked against `S_adm`. Anyone could read out "a code" and get an agent to erase unsent data. The signature binds the admin's key, the device and the exact file. Replays fail because the receipt matches only this device's final batch.
- **Order of trust**: the supervisor still looks at the admin dashboard, but the device-side gate is the verified receipt, not the supervisor's word.
- **Lost receipt path**: if the admin phone is lost (D-18), no receipt can exist. The agent uses abandon (PD-092) or waits for the 7-day sweep.

## 11. `setUnlockedDeviceRequired` on every key (D-44)

*2026-12-09, owner decision D-44: superseded. Rev 2's API 24–27 fallback (native `KeyguardManager.isDeviceLocked()` guard with `E_DEVICE_LOCKED`, `checkDevice().unlockedDeviceRequired: false`, "reduced protection" notice and audit entry) is removed, because minSdk is 30.*

- `K_ref`, `S_dev`, `K_dev`, `K_pin` and the DB wrapping key are **always** created with `setUnlockedDeviceRequired(true)`: the Keystore refuses them while the device is locked. StrongBox is preferred with TEE fallback (§4).
- Native no longer emits `E_DEVICE_LOCKED`. The code stays in the JS logger's closed list and in ADR-0001 §11.7 for log-code stability.
- `PakEvent.checkDevice()` keeps its signature. `unlockedDeviceRequired` is always `true` on a supported device.
- Still applies: the event DB is closed and its in-memory key zeroed on background or screen off (ADR-0005 §4); `isDeviceSecure` on every resume and DB open (§4.1); the hardware-backed Keystore check.

## 12. Draw snapshot hash format (PD-073 AC1)

- The snapshot is built on the admin from the closed, deduplicated event (PD-072). It holds **no ID, name, date of birth or reference** (PD-073 AC4), so a witness can recompute it from a non-personal export (PD-080).
- Canonical text, UTF-8, `\n` line ends, no trailing spaces, no BOM:
  ```
  PDSNAP1
  event <eventId>
  date <YYYY-MM-DD>
  rules minAge=<n>;cap=<n>;expired=refuse;ref=event_day;leap=mar1
  prizes <count>
  prize <order>|<quantity>|<label>        (one line per prize, by order ascending)
  tickets <count>
  <ticket>                                (one line per eligible ticket, sorted by byte order)
  ```
  - `eventId`: the event's base64url id. `date`: the event day (not a person's date).
  - `label`: NFC-normalized, with `\` → `\\`, `|` → `\|` and line breaks → `\n`. Labels must not contain 13 consecutive digits (ADR-0005 §7 value guard).
  - `ticket`: the ticket string as stored (format is OQ-13). Voided cross-device duplicates (PD-072 AC1) are not eligible and not listed.
  - No timestamps, device codes or counts beyond those lines, so the same event always gives the same bytes.
- `hash = SHA-256(bytes)`, shown as **64 lowercase hex characters in 16 groups of 4** separated by spaces (`9c1e 07ab …`). Grouping keeps the PD-020 scanner from reading 13 consecutive digits in the hash (the reason refs are base64url, ADR-0001 §4.4). The paper record (PD-089) and Live (later) use the same form.
- Built in JS `packages/domain` (pure; the snapshot has no PII). The golden vectors in `packages/domain/test-vectors/snapshot-hash.json` are the spec, with Node `crypto` as the test oracle. Native does not recompute it.

## 13. Live: not in V1 (D-34)

V1 has no Live device and no `FLAG_SECURE` exception: the draw result is shown on the admin phone, ticket numbers only (PD-073 AC6), and the paper record (PD-089) is the public trace. Live comes later on a **separate device**, behind PD-077 (LAN, OQ-2) or another data path that needs its own decision. That device will be a read-only viewer: it must never hold `K_ref`, `E_adm`, `S_adm` or references, and gets ticket numbers and the snapshot hash only. Its pairing, if any, is a later amendment.

## 14. Admin key recovery: none (owner decision D-18)

Unchanged from rev 1. No recovery mechanism, no second admin device, no passphrase export. A lost admin phone loses the event's data. Agent batches become unreadable ciphertext. Closing, the draw and hand-over become impossible in the app. Agents keep only local duplicate detection. Restarting means a new event. Mitigations: the creation warning (PD-083 AC3), agent-side abandon (PD-092, supervisor PIN, D-25), operating rules for the admin phone, the paper record (PD-089, D-24), and PD-080 asserting that no restore path exists.

## 15. What this ADR keeps from PD-024 and P-1

| Item | Status |
|---|---|
| PD-024 AC1: pairing fully native | **Kept** (ADR-0001 A4, ADR-0006) |
| PD-024 AC2: P-256 ECDH + HKDF, code confirmed on both devices, single-use QR, 2-min TTL, AAD binds transcript/event/device | **Kept, strengthened**: commitment (§5.6); the TTL is a local monotonic deadline (§5.3) |
| PD-024 AC3: one import path | **`SecretKeyEntry`** (§5.7) |
| PD-024 AC4: admin wrapped copy auth-bound, usable only in a pairing window, destroyed at close | **Kept**, bound to the device credential (§4) |
| PD-024 AC5 / P-1 key set | **Changed**: `E_adm` replaces `K_enc`; `K_dev` and `K_pin` added (§4) |
| P-1: revocation by sequence; `K_ref` non-rotatable | **Kept** (§10) |

## 16. Consequences

- **android-native-dev** (PD-078, PD-061, PD-070 verifier): the §4 keys, the §5 protocol with all four messages, the `cfg` signature, the deadlines, the device-code states, `setUnlockedDeviceRequired` on every §11 key, PIN verifiers; QR render and scan per ADR-0006; modules and codes per ADR-0001 A4. JVM tests of the protocol: honest run; photographed `P`/`W` without `e_dev`; a relay that grinds its second key cannot match the code without the commitment's `r_dev`; `W` before confirmation, from another session or after the deadline imports nothing. Measure RSA-3072 generation and the `P` scan time on the pilot phones.
- **rn-dev**: PD-084/PD-085 screens follow §5.2's four steps (the design gap on PD-084 grows: the agent also shows `R`). Add the new codes to the logger's closed list (PD-020 AC11). PD-073: build the §12 snapshot in `packages/domain` with its vectors.
- **qa-engineer**: the tests above; the PD-020 logcat scan on pairing; that rules are read-only after the first `P` or registration; that a missing screen lock yields `E_DEVICE_NOT_SECURE` on resume and DB open, and the §4.1 pilot matrix; the §8 backoff (force-stop, reboot, clock change); `pins_pending` refusals; the §10.1 sweep with the clock set back; the PD-080 assertion that no admin restore path exists.
- **security-reviewer**: review §4–§11, especially the four-QR change (R2) and the `unconfirmed` state. (The API 24–27 fallback is gone since D-44, 2026-12-09.)
- **android-native-dev, code layout (M7)**: `PakEvent` and the pairing code in package `pk.pakdraw.event`, `PakAuth` in `pk.pakdraw.auth`, `PakStore` and SQLCipher in `pk.pakdraw.store`, shared Keystore helpers in `pk.pakdraw.keys`, and the narrow interfaces the scanner may use (`ManualLookupGate`, `IssuedRefs`, and a `RefLookup` taking a validated `Ref` type, only if ADR-0005 §9's fallback is ever used) in `pk.pakdraw.refs`, which does no I/O. `pk.pakdraw.scanner` may import `pk.pakdraw.refs` and `pk.pakdraw.keys` only: never `.store`, `.event`, `.auth` or `net.zetetic.*`. Extend `ModuleBoundaryTest` and `scripts/check-scanner-file-io.js` to enforce that, and add an I/O guard so only `pk.pakdraw.store` touches `noBackupFilesDir`.
- **Supply chain (M10, planned, not implemented)**: Gradle dependency locking for the field configuration, `gradle/verification-metadata.xml` with SHA-256 for every artifact, and a `group:artifact` allowlist check for the resolved field graph in CI. **PO**: add a backlog item for it.
- **PO**: add the §4.1 warning text to PD-083 AC3 and PD-085, the §10.2 receipt flow to PD-075/PD-076 ("Show receipt" on the admin, scan on the agent), the 1.5 s delay to PD-084/PD-085, and the `unconfirmed` banner, promote and discard to PD-071.
- **Product**: one more scan per pairing than SR-H1 described (four, not three). The event's data is only as durable as one phone (§14).
- The `CLAUDE.md` invariant (D-20) and this ADR must change together.
