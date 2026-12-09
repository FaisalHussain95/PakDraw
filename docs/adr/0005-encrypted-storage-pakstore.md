# ADR-0005: Encrypted storage: SQLCipher behind the `PakStore` TurboModule

- Status: **Accepted** (2026-12-08, security-reviewed). The review's changes are folded in (H1, M5, M6, M7, M10, L4, L5, L12).
- Date: 2026-12-08
- Stories: PD-061 (encrypted DB, keys), PD-019 (persisted registry, T-dup), PD-038 (persisted lookup rate limit), PD-063/PD-070 (PIN verifiers), PD-082 (what is persisted), PD-083 (atomic creation), PD-092 (abandon), PD-080 (purge). PD-008 field-distribution preconditions depend on it.
- Related: [ADR-0001](0001-parsing-hmac-location-and-bridge-contract.md) A4 (bridge), [ADR-0004](0004-event-keys-and-device-pairing.md) rev 2 (keys, lifecycle).

## 1. Context

- Invariant: no PII at rest. Only the HMAC reference, birth year, suffix (OQ-7, not stored until answered) and business fields are stored. PLAN §5.B.1: the database is encrypted. PLAN §5.C: prove no plaintext in DB, logs, storage or backup.
- ADR-0004: per-event keys, crypto-shredding at purge or abandon, admin-only tables (device registry, the wrapped `K_ref` copy), PIN verifiers that JS must not be able to read or reset.
- ADR-0001: no key material crosses the bridge. A JS SQLite library needs the DB key (or a path plus key) in JS, and lets JS run any SQL.
- T-dup < 200 ms from stable ID to verdict (PLAN §1), with the lookup in the path.
- Field build: no `INTERNET`, no downloadable modules, checked by `check-field-deps.js` and `check-field-manifest.js`.

## 2. Decision

1. **SQLCipher Community Edition, used only from Kotlin** in package **`pk.pakdraw.store`**, behind a TurboModule **`PakStore`** with a narrow, typed repository API. No SQL, path, key or row id ever crosses the bridge. `pk.pakdraw.scanner` never imports `pk.pakdraw.store`, `pk.pakdraw.event`, `pk.pakdraw.auth` or `net.zetetic.*`. It reaches the store only through interfaces in `pk.pakdraw.refs` (M7, ADR-0004 §16), and only `pk.pakdraw.store` touches `noBackupFilesDir`.
2. **One database file per event** in `noBackupFilesDir`, encrypted with a **random 256-bit DB key** that is wrapped by a per-event **Keystore AES-256-GCM key**. Deleting that Keystore key crypto-shreds the event.
3. A small **device-index database** lists events and their state. It holds no PII and no key material, wrapped or not.
4. **Native-only tables** (keys, PIN verifiers, counters, device registry) have no `PakStore` read method at all.
5. **Column-shape validation** in Kotlin before every write, mirrored by SQL `CHECK` constraints.

## 3. Library

| Item | Value |
|---|---|
| Maven coordinates | **`net.zetetic:sqlcipher-android:4.21.0`** (Maven Central, latest at 2026-12-08). Not the deprecated `net.zetetic:android-database-sqlcipher` |
| Transitive | `androidx.sqlite:sqlite:2.7.0` (Apache-2.0), `org.jetbrains.kotlin:kotlin-stdlib` (Apache-2.0) |
| Licence | **BSD-3-Clause** (Copyright Zetetic LLC). Use in a closed, unpublished app is allowed. Obligation: reproduce the copyright notice and disclaimer in the documentation or an "Open-source licences" screen of the field build. No source disclosure. Zetetic's name may not be used to endorse the app. Bundled: SQLite 3.54.1 (public domain) and LibTomCrypt (public domain) as the crypto provider, so no OpenSSL licence applies |
| Offline | Checked on the AAR: the manifest declares **no permission and no component** (`minSdkVersion 23`). `classes.jar` references no `java.net` class. The native library contains no network code of its own (only the AOSP JNI helper's socket class constants). Nothing is downloaded at runtime |
| `check-field-deps` | Passes (self-test "SQLCipher, ZXing core and CameraX pass" in `scripts/__tests__/check-field-deps.test.js`) |
| Pinned hash (L4) | AAR SHA-256 `ad958083ba8b8151a5323cea38ebe965537264fe86de744320760910dda4cc9a` (downloaded from Maven Central 2026-12-08). Goes into `gradle/verification-metadata.xml` (M10) |
| Provider check (L4) | An instrumented test asserts `PRAGMA cipher_provider` = `libtomcrypt` and `PRAGMA cipher_version` starts with `4.`, so a swapped native library is caught |
| Size | `libsqlcipher.so`: 2.1 MB arm64-v8a, 1.0 MB armeabi-v7a. The field APK should ship arm ABIs only (x86 for the emulator debug build only) |

The CI field-deps step (`npm run android:field-deps`) re-checks the real resolved graph when the dependency is added.

## 4. Files, keys and lifecycle

```
noBackupFilesDir/
  pakdraw/index.db                     device index (plain SQLite through SQLCipher with no key)
  pakdraw/events/<eventId>/event.db    SQLCipher, one per event
  pakdraw/events/<eventId>/dbkey.bin   DB key ciphertext: AES-256-GCM under Keystore alias pd.<eventId>.db
```
- `allowBackup=false` and empty data-extraction rules already exclude app data. `noBackupFilesDir` adds a second barrier.
- **DB key**: 32 bytes from `SecureRandom`, created with the event (admin, PD-083 AC4) or at the end of pairing (agent, ADR-0004 §5.2 step 7). It is wrapped by `pd.<eventId>.db`: Keystore AES-256-GCM, non-exportable, `setUnlockedDeviceRequired(true)` (always: minSdk 30 since D-44, 2026-12-09, ADR-0004 §11), StrongBox if available, **no** user-authentication requirement (registration must not prompt).
- **Before every open**: `KeyguardManager.isDeviceSecure()` must be true, else `E_DEVICE_NOT_SECURE` (security review H1, ADR-0004 §4.1). Removing the screen lock may make the DB wrapping key permanently unusable on some Android 12+ builds. That loses the event's DB on this phone, and on the admin it loses the event (D-18). The ADR-0004 §4.1 pilot matrix covers this key.
- **Open (M5)**: unwrap the DB key into a `ByteArray`, build the raw-key form `x'<64 hex>'` **as a `ByteArray`** (never a `String`), and pass it to the `sqlcipher-android` open call that takes `byte[] password` (`SQLiteDatabase.openOrCreateDatabase(File, ByteArray, …)` or the `SupportOpenHelperFactory(ByteArray)` equivalent). The raw-key form skips PBKDF2 at open. Zero both arrays in `finally`. **Never** `PRAGMA key` through `execSQL`, `rawQuery` or any `String`. SQLCipher keeps its own copy in its codec context while the DB is open. That is the accepted residual risk.
- **Pragmas**: SQLCipher 4 defaults (AES-256-CBC, HMAC-SHA512 per page, 4096-byte pages), `cipher_memory_security = ON`, `secure_delete = ON`, **`temp_store = MEMORY`** (no temp files), `journal_mode = WAL` (the WAL is encrypted by SQLCipher too), `foreign_keys = ON`, **`cipher_log_level = NONE`** and no `cipher_log` target (M5). No `SQLiteDebug` tracing, `setTraceCallback` or profiling in any build.
- **Close**: on app background and screen-off, `PRAGMA wal_checkpoint(TRUNCATE)`, then close. Reopening on resume costs one unwrap and one open, measured in PD-061. **Test (L5)**: after close, no `event.db-wal`, `-shm` or `-journal` file of non-zero size remains, and nothing exists outside `noBackupFilesDir/pakdraw/`, except ML Kit's `databases/com.google.android.datatransport.events` (and its SQLite sidecars), exempted by exact name (owner-accepted, D-41, ADR-0006 §5).
- **`cipher_memory_security` test (L5)**: an instrumented test reads the pragma back as `1` on every open, and PD-061 measures its cost against the T-dup budget (§9). It is turned off only with a new review.
- **Threading**: one single-thread `PakStore` executor owns the connection. Never the UI or JS thread.
- **Lifecycle** (ADR-0004 §4 "Lifecycle words"):
  - *Event close* deletes the pairing and exchange keys. The DB stays readable as history (PD-082 AC4).
  - *Purge* (OQ-5) and *abandon* (PD-092): delete `pd.<eventId>.db` **first**. At that point every copy of `event.db`, its WAL and `dbkey.bin` is unreadable. Then delete the event's other Keystore aliases, then the files, then mark the index row `purged`. A crash between steps leaves only ciphertext, and the next launch finishes the sweep.
  - *Interrupted creation or pairing* (PD-082 AC2): the index row is written as `creating`/`joining` first and set `active` last, in the same native transaction as the final key import. On launch, any `creating`/`joining` row is swept the same way as a purge.

### Device index (no PII, no keys)
`index.db` holds one row per event: `event_id` (base64url, 22 chars), `mode` (`admin`|`agent`), `device_code`, `state` (`creating`|`joining`|`active`|`closed`|`purged`), `created_day` (integer epoch day). Nothing else: no event name (it is in `event.db`), no alias, no wrapped key. It lets the app decide, before any key is unwrapped, whether to show "Create / Join" (PD-082 AC1) or the PIN lock.

## 5. JS-visible schema (per event DB)

| Table | Columns | Readable through |
|---|---|---|
| `event` | name, event_day (integer epoch day), min_age, cap, display, rules_locked, supervisor_contact, fingerprint, cfg_version | `getActiveEvent`, `listEvents` |
| `registration` | ticket (text), ref (43-char base64url, `UNIQUE` among accepted rows), birth_year (integer), device_code, seq, decision (`accepted`|`voided`), created_at | `findByRef` (ticket and device code only), `getCounts`, `lastOutcome` |
| `refusal` | reason_code (closed list), device_code, seq, created_at | `getCounts` |
| `op_log` | seq, op_id, kind, payload ref to the rows above | Native only (batch export, PD-075) |

`ref` is returned to JS by no method: JS already has it from `onIdStable` or `hmacReference`, and a "list references" call would make a membership oracle (ADR-0001 §9.4). The admin-only merge, draw and hand-over tables (PD-072…PD-088) are added by amendment with those stories.

## 6. Native-only tables

These have **no** `PakStore` read method, and no JS argument selects them:

| Table | Holds | Device |
|---|---|---|
| `keys_meta` | `K_ref` copy under `K_wrap`; `K_dev` copies; `cfg` + `cfgSig` bytes; `E_adm.pub`, `S_adm.pub` | Admin / agent |
| `device_registry` | Per device code: `S_dev.pub`, state (ADR-0004 §5.4), `lastAcceptedSeq`, last import time | Admin |
| `auth_pin` | Per role: salt, verifier, failure count, backoff state (ADR-0004 §8) | All |
| `lookup_limit` | Manual-lookup sliding-window counter (ADR-0001 §9.4, PD-038). **Enforced inside native `hmacReference`** (L12) through the `ManualLookupGate` interface | All |
| `final_batch` | Agent: `lastSeq`, `fileId`, `batchHash` of its final batch, `receiptVerified` (ADR-0004 §10.2) | Agent |
| `audit` | Reason code (including `pair_code_mismatch`, `pair_abandoned`, `pair_unconfirmed`, `finished`), role, device code, time. Never a value, never the event name or date | All |

JS sees their effects only through typed results: `verifyPin → { ok, locked, retryAfterSec }`, `getManualLookupState → { locked, remaining }`, `getPairedDevices → [{ deviceCode, state, lastSeq, lastImportAt }]` (ADR-0001 A4).

## 7. Column-shape validation

Kotlin validates every value before any write and rejects with **`E_STORE_INVALID_VALUE`** (nothing written). The same rules exist as SQL `CHECK` constraints, as defence in depth:

| Column | Rule |
|---|---|
| `ref` | Exactly 43 chars of `[A-Za-z0-9_-]`, decodes to 32 bytes. `CHECK (length(ref) = 43 AND ref NOT GLOB '*[^A-Za-z0-9_-]*')` |
| `birth_year` | Integer, 1900 ≤ y ≤ current year. `CHECK (typeof(birth_year) = 'integer' AND birth_year BETWEEN 1900 AND 2100)`. Never a full date |
| `ticket` | `^[A-Z0-9-]{1,16}$` until OQ-13 fixes the format, **and** no run of 13 or more digits once dashes are removed, **and** no ID shape (`#####-#######-#`, any dash variant) (M6). The final OQ-13 format replaces this with an exact pattern |
| `device_code` | `^A(0[1-9]|1[01])$` |
| `reason_code`, `decision`, `display`, `mode`, `state` | Closed enums (SQL `CHECK … IN (…)`) |
| Dates of the event | Integer epoch day, never a `YYYY-MM-DD` text, so the PD-020 DB dump never sees a full date |
| Free text (event name ≤ 60, supervisor contact ≤ 40, prize label ≤ 40 later) | NFC; rejected by the **PD-020 pattern set** (ID numbers and shapes, full dates, after digit and dash folding, `scripts/lib/pii-patterns.js`). Native uses a Kotlin port checked against shared vectors, so JS and Kotlin agree (M6). These are the only free-text columns, and none holds participant data |

**Reference provenance (M6).** `findByRef` and `commitRegistration` accept a `ref` only if native **issued** it recently: through `onIdStable` or `hmacReference`, within the last 10 minutes, for the same event. These are held in an in-memory `IssuedRefs` set (`pk.pakdraw.refs`, at most 64 entries, cleared on background and on event change). Any other `ref` is rejected with `E_REF_NOT_ISSUED`. JS cannot then probe arbitrary references against the registry or write a reference it made up. **UX cost (accepted, non-blocking review note):** because the set is cleared on background, a phone call or app switch in the middle of a registration means the card has to be scanned again (or the ID re-entered, counted as a manual lookup) before Confirm.

There is **no** column for an ID number, name, full date of birth, address, MRZ line, image or OCR text, and the `PakStore` API has no argument that could carry one. A schema test (qa-engineer) compares the created schema with an allowlist, so adding a column needs this ADR amended.

## 8. Rejected options

| Option | Why not |
|---|---|
| JS SQLite libraries (op-sqlite, react-native-quick-sqlite, expo-sqlite, all with SQLCipher builds) | The DB key or a path plus key would be in JS. JS could run any SQL, including on key and PIN tables. ADR-0001 forbids key material in JS |
| WatermelonDB, RxDB and other JS ORMs | Same, plus a JS-side model of the data |
| Room + SQLCipher `SupportOpenHelperFactory` | Works, but adds KSP and generated code for about fifteen statements. Can be adopted later behind the same `PakStore` API with no bridge change |
| `net.zetetic:android-database-sqlcipher` | Deprecated by Zetetic, replaced by `sqlcipher-android` |
| SQLCipher Commercial / Enterprise | Not needed: no FIPS requirement, licence cost |
| Framework SQLite + file-based encryption only | FBE protects data only before the first unlock. PLAN §5.B.1 requires an encrypted DB. No per-event crypto-shredding |
| Plain SQLite + per-column encryption | Structure and row counts in clear, more code on every column, and equality lookups on `ref` need deterministic encryption anyway |
| One DB for all events | Purging one event would need row deletes, which SQLite and flash do not reliably erase. A per-event key gives crypto-shredding |
| DB key derived from a PIN | 4–6 digits can be brute-forced offline from a copied file. A Keystore-wrapped random key is bound to the device |
| Realm / Atlas Device SDK | End of life. Not SQL |
| Jetpack Security (`EncryptedFile`, `EncryptedSharedPreferences`) | Deprecated. Not a database |

## 9. T-dup budget (PLAN §1: < 200 ms, stable ID to verdict)

| Step | Where | Budget p95, entry-level |
|---|---|---|
| Keystore HMAC of the stable ID | Native, OCR executor | ≤ 60 ms (TEE round-trip; StrongBox may be slower, measured in PD-061; PDv2 slow hash only if it still fits, PD-061 AC4) |
| `onIdStable { ref }` delivery | Native → JS | ≤ 15 ms |
| `PakStore.findByRef` | JS → native → `PakStore` executor → `UNIQUE` index on `ref` → JS | ≤ 25 ms at 10,000 rows, DB open and warm (`cache_size = -2000`) |
| Verdict render | JS / UI | ≤ 60 ms |
| Margin | | 40 ms |

- The DB is opened when the scan screen opens, never on the first lookup.
- CI proxy (D-3): a JVM test of the query plan (`EXPLAIN QUERY PLAN` uses the index) and the domain lookup < 20 ms. The real p95 is PD-019 AC5 [PILOT].
- If the pilot misses the budget, the fallback is a native lookup right after the HMAC, with the verdict added to `onIdStable`. It must go through one `RefLookup` interface in `pk.pakdraw.refs` that takes a validated `Ref` type (43-char base64url, checked at construction), implemented by `pk.pakdraw.store` (M7). That needs an ADR-0001 amendment; the JS domain keeps the final decision.

## 10. Consequences

- **android-native-dev**: add `net.zetetic:sqlcipher-android:4.21.0` with its pinned hash; the package layout and boundary checks of ADR-0004 §16 (M7); build `PakStore` (ADR-0001 A4) with the schema, validators, pragmas, lifecycle sweeps and the single executor; the licence notice in the field build; arm-only ABIs in the field APK. Measure open, unwrap, `findByRef` and `cipher_memory_security` cost on the pilot phones.
- **rn-dev**: replace the in-memory registry and lookup counter with `PakStore` calls (PD-019, PD-038); read event state from `getActiveEvent`; no SQL in JS.
- **Supply chain (M10, planned)**: dependency locking, `verification-metadata.xml` and a field `group:artifact` allowlist (ADR-0004 §16). The PO adds a backlog item.
- **qa-engineer**: schema allowlist test; provenance test (a made-up 43-char ref is refused); no leftover WAL or journal file; pragma read-backs; validator tests (43-char ref, integer birth year, free-text digit guard); a DB-dump PII scan through PD-020 after 200 fictitious registrations (PLAN §5.C); kill tests for `creating`/`joining` sweeps (PD-082 AC2); abandon and purge leave no readable file or alias; no file outside `noBackupFilesDir/pakdraw/` after a full flow (no temp files).
- **security-reviewer**: review §4 (key handling, close on background, lifecycle order), §6 and §7.
