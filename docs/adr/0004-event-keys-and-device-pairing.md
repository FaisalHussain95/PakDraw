# ADR-0004: Event keys, admin/agent modes and device pairing

- Status: **Proposed**, pending security-reviewer (review against H2, H3 and PD-078 AC8). The owner decisions it records (D-16, D-18, D-20) are final. The crypto details are lead-dev proposals until reviewed.
- Date: 2026-12-07
- Stories: PD-078 (main), PD-024 (folded into PD-078 once this ADR is accepted), PD-061, PD-071, PD-074, PD-075, PD-076, PD-080.
- Decisions recorded: D-5 (file-based exchange), D-16 (owner key design), D-18 (no admin key recovery), D-20 (`CLAUDE.md` invariant, OQ-25).
- Supersedes: ADR-0001 §6 "OQ-16" proposal (P-1 pairing scheme) where it differs (see §10).

## 1. Context

- PakDraw runs without Internet. Multi-device exchange is by **encrypted, signed batch files** sent through any channel: share sheet, WhatsApp, email, USB or Bluetooth (D-5, ADR-0001 §5). Every file is hostile on import and public in transit.
- Cross-device duplicate detection needs **identical references on every device**. `ref = HMAC(K_ref, "PDv1|" + canonicalId)` (ADR-0001 §4.4), so every device of an event needs the same per-event HMAC key `K_ref`.
- Review H2: the ID space is small (10^13), so anyone holding `K_ref` can recover the ID behind every reference by enumeration, in about 15-20 minutes on one GPU. **An HMAC reference cannot be reversed without the key. With the key, it can.** The whole protection is that `K_ref` stays secret.
- Review H3: the pairing must resist a rogue admin screen and a photographed QR, run fully native, and pick one Keystore import path.
- Owner design (D-16): the app has admin and agent modes. The admin device creates the event and its encryption key pair, and the private key never leaves it. The admin shows a short-lived pairing QR on a `FLAG_SECURE` screen, ideally with a one-time code. The QR carries the event ID, the admin public key and `K_ref`. Each agent has its own Keystore signing key, encrypts records to the admin public key and signs them. The admin rejects unpaired devices.
- Owner decision D-18: there is **no admin key recovery**.
- Invariant (`CLAUDE.md`, D-20), which this ADR implements: *"store only the per-event HMAC reference (the HMAC key leaves the admin device only through the pairing QR, and is stored Keystore-wrapped on each device; ADR-0004)"*.
- `minSdkVersion` is 24. Keystore ECDH (`PURPOSE_AGREE_KEY`) needs API 31. Keystore RSA-OAEP decryption, ECDSA P-256 signing, HMAC and AES-GCM work from API 23.

## 2. Decision summary

1. Each event has **one admin device** (the authoritative device, PLAN §6.1) and up to 10 **agent devices**. The mode is chosen per event at first launch for that event: create, which makes the device admin, or join by pairing, which makes it an agent. An agent cannot create the event it joins.
2. **Pairing** takes two QR scans in person and ends with a 6-digit confirmation code that both screens show and both operators confirm (§5). The admin QR carries the event ID, the admin public keys and `K_ref`. `K_ref` is **wrapped under a key that exists only in the joining agent's memory**, so a photographed QR exposes nothing secret. The confirmation code is the owner's "one-time code".
3. **Agent to admin**: hybrid encryption to the admin's RSA-3072 public key (RSA-OAEP + AES-256-GCM), signed with the agent's Keystore ECDSA P-256 key (§6.1).
4. **Admin to agents** (HMAC index, PD-075): encrypted per recipient with a per-agent key from the pairing, and signed by the admin's signing key with a monotonic epoch (§6.2).
5. **Storage**: every long-lived key is in the Android Keystore, non-exportable, and hardware-backed (TEE or StrongBox, PD-061). `K_ref` is imported into the Keystore on every device. The admin's only exportable copy of `K_ref` (needed to pair more devices) is wrapped under an authentication-bound Keystore key and destroyed at event close.
6. **No admin key recovery** (D-18, §9). Losing the admin phone loses the event's data.
7. All of this is **native**. JS sees state, reason codes, device codes and the 6-digit confirmation code, nothing else (§8).

## 3. Exact invariant rule

This ADR implements the `CLAUDE.md` rule word for word:

> store only the per-event HMAC reference (the HMAC key leaves the admin device only through the pairing QR, and is stored Keystore-wrapped on each device; ADR-0004)

What it means here:
- **"leaves the admin device only through the pairing QR"**: `K_ref` is generated on the admin device. The only time its bytes leave that device is inside the pairing QR of §5, AEAD-wrapped for one agent. It is never in a batch file, admin index, export, log, backup, screenshot (`FLAG_SECURE`), JS value or crash report.
- **"stored Keystore-wrapped on each device"**: on every device, `K_ref` is held only as an Android Keystore key, non-exportable, whose key material the Keystore keeps encrypted under its hardware-bound key. There is one exception, on the admin device only: a copy encrypted (AES-256-GCM) under a non-exportable, authentication-bound Keystore key, needed to build later pairing QRs. It is destroyed at event close. Raw `K_ref` bytes exist only briefly in native memory, during event creation (admin) or pairing (both sides), and are zeroed right after use.

## 4. Key set

| Key | Where | Type | Created | Leaves the device? | Rotation / end |
|---|---|---|---|---|---|
| `K_ref` (HMAC references) | Admin + every agent | HMAC-SHA256 256-bit, Keystore `SecretKeyEntry` import, non-exportable, `setUnlockedDeviceRequired(true)` (API 28+), StrongBox if available | Admin, at event creation (`SecureRandom`) | Only in the pairing QR, wrapped (§3, §5) | **Not rotatable within an event**: new references would need the plaintext IDs. Deleted at purge (admin) or at close/abandon (agents) |
| `K_ref` admin wrapped copy | Admin | AES-256-GCM ciphertext in the encrypted DB, under `K_wrap` | Event creation | No | Destroyed at event close |
| `K_wrap` | Admin | AES-256-GCM Keystore key, non-exportable, `setUserAuthenticationRequired` (admin PIN/biometric, short validity) | Event creation | No | Deleted at event close |
| `E_adm` (event encryption key pair) | Admin (private), agents (public) | RSA-3072 Keystore `PURPOSE_DECRYPT`, OAEP SHA-256 / MGF1-SHA-1 | Event creation | Private: **never** (D-16, D-18). Public: in the pairing QR | Not rotated. Deleted at purge |
| `S_adm` (admin signing key) | Admin (private), agents (public) | ECDSA P-256 Keystore key | Event creation | Public only, in the pairing QR | Not rotated. Deleted at purge |
| `S_dev` (agent signing key) | Each agent (private), admin (public, per device code) | ECDSA P-256 Keystore key, non-exportable, `setUnlockedDeviceRequired(true)` | On the agent, at pairing | Public only, in the join QR | New key = new pairing = new device code. Deleted at close/abandon |
| `K_dev` (per-agent index key) | Admin + that agent | AES-256-GCM, from the pairing HKDF. On the agent: Keystore import, non-exportable. On the admin: wrapped under a non-auth-bound Keystore AES key (index export is routine) | Pairing | Never transmitted (derived on both sides) | Re-pairing replaces it. Revocation drops it on the admin |
| DB key | Each device | Keystore AES-256 key protecting the local DB (PD-061) | First use for the event | Never | Deleted at close/purge (crypto-shredding) |

Pairing also uses **ephemeral ECDH P-256 key pairs** on both sides. They live in native memory only, are single-use, and are dropped at the end of the session (success, mismatch, cancel or timeout). They are software keys: Keystore ECDH needs API 31, and these keys protect one 2-minute session only.

Why RSA-3072 for `E_adm` and not ECIES: Keystore ECDH requires API 31, and `minSdk` is 24. RSA-OAEP decryption in the Keystore works on every supported API, giving one code path. Keystore OAEP supports MGF1-SHA-1 only before API 34 (`setMgf1Digests`), so the agent's software encryptor must set `OAEPParameterSpec("SHA-256", "MGF1", MGF1ParameterSpec.SHA1, PSpecified.DEFAULT)` explicitly. MGF1 with SHA-1 is not a known weakness of OAEP. Generating an RSA-3072 key in a TEE can take several seconds on a low-end phone. It happens once per event, on the admin device only, behind a progress screen. Revisit P-256 ECIES when `minSdk` reaches 31.

## 5. Pairing protocol (native, in person)

Preconditions on both devices (PD-061): a secure lock screen (`isDeviceSecure`), and a hardware-backed Keystore or a logged admin exception. The admin opens the pairing window after authentication (PIN/biometric, PD-070), which also unlocks `K_wrap`. All pairing screens are `FLAG_SECURE`.

1. **Agent shows the join QR.** The agent device generates `S_dev` (Keystore) and an ephemeral ECDH key `e_dev`, and shows the join QR `J = {v:1, nonce_dev(16 B), S_dev.pub, e_dev.pub}`. This QR holds public values only.
2. **Admin scans J and shows the pairing QR.** The admin generates `e_adm`, assigns the next device code (A02…A11) and sets `expiry = now + 120 s`.
   - `Z = ECDH(e_adm, e_dev)`
   - `TH = SHA-256("PDPAIR1" ‖ J ‖ eventId ‖ deviceCode ‖ expiry ‖ E_adm.pub ‖ S_adm.pub ‖ e_adm.pub)`
   - `(KEK, K_dev, sasKey) = HKDF-SHA256(Z, salt = TH, info = "PDPAIR1 kek|kdev|sas")`
   - `W = AES-256-GCM(KEK, K_ref, AAD = TH)`. The AAD binds the transcript, event, device code and expiry.
   - The admin shows the pairing QR `P = {v:1, eventId, deviceCode, expiry, E_adm.pub, S_adm.pub, e_adm.pub, W}`, plus `sig = ECDSA(S_adm, TH)` so that the agent stores an admin signing key that is bound to this transcript.
3. **Agent scans P.** It recomputes `TH` and `Z`, checks `expiry` against its own clock with a ±10 min skew allowance, decrypts `W` and checks `sig`. Any failure ends the session with a reason code (`E_PAIR_INVALID_QR`, `E_PAIR_EXPIRED`) and imports nothing.
4. **Both screens show the confirmation code** `SAS = 6 digits from HMAC(sasKey, "sas")`. The two operators compare the codes and each taps "codes match". The admin marks `deviceCode` paired with `S_dev.pub` (status active, `lastAcceptedSeq = 0`). The agent imports `K_ref` and `K_dev` into its Keystore (`SecretKeyEntry`, non-exportable), stores `E_adm.pub`, `S_adm.pub`, `eventId` and `deviceCode`, and zeroes every raw buffer (`K_ref`, `KEK`, `K_dev`, `Z`, the `e_*` private keys).
5. **Single use.** The admin drops `e_adm` when the code is confirmed or rejected, or when the expiry passes, whichever comes first. A rejected code aborts both sides. A new attempt starts from step 1 with new ephemeral keys.

What this protects against:
- **Photographed pairing QR (PD-078 AC8).** `P` holds `K_ref` only as `W`, which only the `e_dev` private key can open. That key existed only in the joining agent's memory for this session. The photo reveals the event ID, the device code and public keys, which are not secret. A photographed join QR `J` holds public keys only. **A photo of either QR, or of both, is not enough to get `K_ref` or to become a paired device.**
- **Why not the one-time code alone.** In the owner's sketch, the QR carries `K_ref` wrapped under a code typed by the agent. A 6-8 digit code can be brute-forced offline in seconds against a photographed QR, even with a slow KDF, so it does not stop a photographer, who often sees the code too. Here the "one-time code" is the confirmation code (SAS). It is not a secret. It proves both devices finished the same exchange.
- **Rogue admin screen (H3a).** An attacker who shows their own `P'` to the agent produces a code from `Z' = ECDH(e_att, e_dev)`. The real admin's code comes from `Z`, which the attacker cannot compute without `e_adm` or `e_dev`, so they cannot aim for it. A match happens by chance only (10^-6 per attempt), and every mismatch aborts the session.
- **Rogue agent.** The admin learns `S_dev.pub` only by scanning the agent's screen in person, and the confirmation code binds it. A batch signed by an unknown key is rejected (PD-078 AC7).
- **Replay of a pairing QR.** `e_adm` is single-use and expires after 120 s. After that, `P` decrypts on nothing the admin will confirm.

**Import path (H3b): `SecretKeyEntry` import with zeroed buffers**, not `WrappedKeyEntry`. Secure import (`WrappedKeyEntry`) needs API 28+, an RSA wrapping key in the agent's Keystore and a specific ASN.1 wrapping format with uneven vendor support. `SecretKeyEntry` works from API 23 on every device. The cost is that `K_ref` passes through native app memory for a few milliseconds, which already happens on the admin at creation. Only one path is used.

QR size: `P` is about 700 bytes in binary mode, roughly QR version 22-25 at error correction level M. PD-078 must measure scan time on the pilot low-end phones. If that is too slow, a fallback is to split `P` into two QR frames shown in turn. `E_adm.pub` must not be dropped from `P`.

## 6. Batch crypto envelope (file-based, D-5)

The batch format and validator are PD-074 (pure, CI-tested with fake keys). This section fixes only the cryptography, which changes PD-074 AC7 as noted there.

### 6.1 Agent → admin
- Inner payload: the PD-074 AC1 fields only (references, birth year, ticket numbers, reason codes, business fields). No ID, no name, no full date.
- **Sign**: `σ = ECDSA-P256(S_dev, "PDBATCH1" ‖ eventId ‖ deviceCode ‖ seqFrom ‖ seqTo ‖ SHA-256(opIds) ‖ SHA-256(payload))`.
- **Encrypt** (sign-then-encrypt): a random 256-bit DEK, `wrappedDEK = RSA-OAEP(E_adm.pub, DEK)`, then `AES-256-GCM(DEK, signedPayload, AAD = header ‖ wrappedDEK)`.
- **Cleartext header**: format version and a random 16-byte file id only (PD-074 AC8). The admin finds the event by trial OAEP unwrap with each of its events' private keys. An admin device holds few events.
- Padding to size buckets (PD-074 AC13), a size cap checked before any decryption (AC12), and no compression.
- **The agent cannot decrypt its own exported batches.** Its records stay readable only in its own encrypted DB.

### 6.2 Admin → agents (HMAC index, PD-075, PD-078 AC8)
Only the admin holds `E_adm`'s private key, so agents need another way to read the index:
- Inner payload: reference, ticket number and origin device code only (review L5), plus `epoch` and `closed` flags.
- Signed by `S_adm` over `"PDINDEX1" ‖ eventId ‖ epoch ‖ SHA-256(payload)`.
- Encrypted under a random DEK with AES-256-GCM. The DEK is wrapped once per **active** agent under that agent's `K_dev` (AES-256-GCM, at most 10 entries, no device codes in clear). The agent trial-unwraps the entries.
- An agent rejects an `epoch` lower than or equal to the one it holds (PD-074 AC11, rollback protection).
- **Revocation takes effect at once**: a revoked device is no longer a recipient, and the shared keys need no rotation.

### 6.3 Replay protection
- **Agent batches**: each device's sequence is strictly monotonic and signed. The admin stores `lastAcceptedSeq` per device code. Re-importing identical content is a no-op reported as `replay`. An older range is `replay`. The same operation id with different content rejects the batch and flags it for the supervisor (PD-074 AC4, AC9). The signature binds `eventId` and `deviceCode`, so a batch cannot be replayed into another event or attributed to another device.
- **Index**: monotonic signed `epoch` (§6.2).
- **Pairing**: single-use ephemeral keys and a 120 s expiry (§5).
- **Late batches** after the admin closes the event are rejected (PD-074 AC3).

## 7. Revoking a lost agent device

- The admin marks the device code revoked **at its last accepted sequence** (PD-074 AC10). Operations up to that sequence stay. Anything later from that `S_dev` is rejected as `revoked`. The device is dropped from index recipients at once (§6.2).
- What the lost device still holds: `K_ref`, `S_dev`, its own registrations and its last index copy, all in its Keystore or encrypted DB. Using them requires unlocking the phone: a secure lock screen is mandatory, `setUnlockedDeviceRequired`, the app PIN (PD-063) and hardware-backed keys (PD-061).
- **`K_ref` cannot be rotated within the event.** If the phone is unlocked and its Keystore is broken, every reference of the event is exposed to brute force (H2). This residual risk is accepted, with these mitigations: a hardware-backed Keystore, a mandatory screen lock, short event lifetime, crypto-shredding at close or purge, and PDv2 slow-hash references if the PD-061 AC4 benchmark allows it.
- Registrations on the lost device that were never exported are lost. The field guide should tell agents to export often.

## 8. Fit with ADR-0001 (A1, `hmacReference`) and the bridge

- `hmacReference(eventId, idInput) → { ref, canonicalId }` (ADR-0001 §8.2) is **unchanged**. Native normalizes the input, looks up the event's `K_ref` Keystore alias and computes `PDv1` refs. Admin and agents hold the same `K_ref`, so they produce the same refs, and dedup works across devices. PDv2 (PD-061 AC4), if adopted, applies the same way on every device.
- `ensureEventKey`: on the **admin**, event keys are created only by the event-creation flow. On an **agent**, `K_ref` comes only from pairing. `ensureEventKey` must **never** generate a fresh `K_ref` on an agent, because the agent would silently stop matching the other devices. It returns `E_NO_EVENT_KEY` instead.
- **Pairing is fully native (H3d)**: QR rendering, scanning, ECDH, wrapping and Keystore import run in native code. The QRs are drawn by a native view or activity whose payload is set natively, never through JS props. JS calls and receives only:
  - `startPairing(eventId)`, `joinEvent()`, `confirmCode(sessionId, matches: boolean)` and `cancelPairing(sessionId)`
  - events `{ sessionId, state: 'show_join_qr' | 'scanning' | 'show_pairing_qr' | 'confirm_code' | 'paired' | 'failed', code?: '123456', deviceCode?: 'A03', error?: E_* }`.
  No key, QR payload, transcript or ciphertext crosses the bridge (PD-078 AC5). The exact TurboModule spec is part of the PD-078 task list.
- New error codes for the ADR-0001 §8.4 closed list: `E_PAIR_INVALID_QR`, `E_PAIR_EXPIRED`, `E_PAIR_CODE_MISMATCH`, `E_PAIR_WRONG_MODE`, `E_DEVICE_NOT_SECURE`, `E_KEYSTORE_NOT_HARDWARE`.
- **ADR-0001 follow-up when this ADR is accepted**: point §6 "OQ-16" to this ADR (superseded), add the pairing contract above to §4 and the codes to §8.4.

## 9. Admin key recovery: none (owner decision D-18)

**Decision.** There is no recovery mechanism. `E_adm`'s private key, `S_adm` and the admin's event DB stay non-exportable on the admin phone. There is **no second admin device** and **no passphrase-protected export**. If the admin phone is lost, broken, reset or stolen, the event's encrypted data is lost. The owner accepts this.

**Consequences of a lost admin phone:**
- **Agent batches**: every batch exported to the admin, whether already sent, in transit or still to come, can no longer be decrypted by anyone. Batch copies left in WhatsApp, email and so on become permanently unreadable ciphertext. Here, losing the key works as crypto-shredding.
- **The admin's merged event**: lost. This covers the consolidated registrations, the duplicate decisions, the closure report, the locked snapshot and its hash, draw results and prize hand-over records.
- **Closing the event**: impossible in the app. No device has authority to close, merge or produce a closure report.
- **The draw**: if it has not run, it cannot run on the event's data. Agent devices cannot run it: no agent holds the merged set, and agents are not authoritative. If it has already run, the result and the prize stock state are gone from the app. Only what people saw on Live remains, which is ticket numbers.
- **Prize hand-over**: impossible in the app. The winner is verified by rescanning the card on the admin device against the event's references (P-2), and both are gone. Any hand-over of already-drawn prizes falls back to a manual procedure outside the app, which is the organizer's responsibility.
- **What agents still hold**: their own registrations (references, birth years, ticket numbers, business fields) in their encrypted DBs, `K_ref`, `S_dev`, `K_dev` and their last index copy. They can still detect duplicates **locally** for what they hold. They cannot send anything that anyone can read, and they cannot read each other's data.
- **Restarting**: the only path is a **new event** on a new admin device, with new keys, new pairing and new registration of participants. Agents' old data cannot be moved into the new event. Its references use the old `K_ref`, and moving it would be the export path the owner rejected.

**Cheap mitigations that do not weaken the decision:**
1. **Warning at event creation** (PD-078 AC9b): a bilingual EN/UR screen (PD-039) says that losing this phone loses the event's data, and the admin must acknowledge it before the event is created. The app offers no export, backup or second-admin option.
2. **Agent-side "abandon event"**: since an event can no longer be closed after admin loss, an agent device needs a supervisor-PIN-protected local purge. It deletes the agent's event keys and DB (crypto-shredding), so keys do not linger on agent phones. Proposed as a PD-078/PD-080 criterion.
3. **Admin phone operating rules** in the field guide: dedicated phone, kept by the supervisor, charged, never lent. Also: import agent batches and run closure and the draw promptly to shorten the exposure window.
4. **Optional paper closure record** (owner to confirm): the supervisor writes down the snapshot hash and the winning ticket numbers shown on Live. This is not a recovery path: it holds no keys, no references and no personal data, and it restores nothing in the app. It only helps the organizer with a manual hand-over.
5. PD-080's "device loss" test asserts that **no restore path exists** for the admin device (D-18). Agent backup and restore is tested only while the admin phone still exists.

## 10. What this ADR keeps from PD-024 and P-1

| Item | Status | Reason |
|---|---|---|
| PD-024 AC1: pairing fully native | **Kept** | §8 |
| PD-024 AC2: P-256 ECDH + HKDF, SAS confirmed on both devices, single-use QR, 2-min TTL, AAD binds transcript/event/device/expiry | **Kept**. The SAS is derived from the ECDH secret, not only from the transcript, so a MITM cannot aim for it | §5 |
| PD-024 AC3: one import path | **`SecretKeyEntry`** | §5 |
| PD-024 AC4: admin wrapped copy is auth-bound, usable only in a pairing window, destroyed at close | **Kept** (`K_wrap`) | §4 |
| PD-024 AC5 / P-1: key set | **Changed**: the symmetric `K_enc` is replaced by the `E_adm` RSA key pair (owner design), and `K_dev` is added for the index. `K_ref`, the per-device signing keys, the admin signing key and the per-device DB key are kept. Purge deletes all keys | §4, §6 |
| P-1: revocation by sequence | **Kept** | §7 |
| P-1: "re-pair to rotate K_enc" | **Dropped**. `E_adm` is not rotated. Re-pairing a device rotates its `S_dev` and `K_dev` | §4 |
| P-1: `K_ref` non-rotatable within an event | **Kept**, residual risk stated | §7 |
| ADR-0001 §6 pairing order (agent shows its key first, admin shows the wrapped key) | **Kept**, with owner content in the admin QR | §5 |

## 11. Consequences

- **android-native-dev** (PD-078, PD-061, PD-071): build the Keystore keys of §4; pairing (§5) with native QR render and scan; the §6 envelopes as Kotlin code, with test vectors shared with the PD-074 JS validator (fake keys only); the §8 TurboModule and error codes. Measure QR scan time and RSA-3072 key generation time on the pilot phones.
- **rn-dev**: mode choice, pairing screens (state, device code and confirmation code only), the creation warning (AC9b, EN/UR), and the abandon-event flow.
- **qa-engineer**: tests that a photographed `P` without `e_dev` fails to unwrap; that a code mismatch, an expired QR or a replayed `P` imports nothing; that unknown or revoked signers, replayed sequences and index rollback are rejected; the PD-020 logcat scan on pairing; and the PD-080 assertion that no admin restore path exists.
- **security-reviewer**: review §3-§7 against H2/H3 and confirm the H2 residual risk statement in §7.
- **Product**: the event's data is only as durable as one phone (§9). This narrows PLAN §7 "Continuité", as already noted on PD-080.
- The `CLAUDE.md` invariant (D-20) and this ADR must change together.
