package pk.pakdraw.store

import pk.pakdraw.auth.PinRecord
import pk.pakdraw.auth.PinRole

/**
 * SQL schema of the device index and of each event DB (ADR-0005 §4–§7), with `CHECK`
 * constraints mirroring [StoreValidation] (defence in depth). Pure: no I/O.
 *
 * Version 1 (admin-mode step 3) creates `event`, `registration`, `refusal`, `op_log` (JS-visible
 * through typed methods, ADR-0005 §5) and the native-only `audit`, `lookup_limit` and
 * `store_meta`; version 2 (step 4, PakAuth) adds the native-only `auth_pin`. Pairing and
 * exchange tables (`keys_meta`, `device_registry`, `final_batch`) arrive with their stories as
 * new [EVENT_MIGRATIONS] entries; nothing here
 * depends on their absence. There is no column for an ID number, name, full date of birth,
 * address, MRZ line, image or OCR text (ADR-0005 §7). Relation and gender are not stored
 * either (security review M1: outside the at-rest allowlist, gender is a quasi-identifier);
 * they may return as a V2 migration after an ADR-0005 §7 amendment.
 */
internal object StoreSchema {

  private fun inList(values: List<String>): String = values.joinToString(",") { "'$it'" }

  private val DEVICE = inList(StoreValidation.DEVICE_CODES)

  private const val REF_CHECK = "length(ref) = 43 AND ref NOT GLOB '*[^A-Za-z0-9_-]*'"

  /** Device index: no PII, no key material, wrapped or not (ADR-0005 §4). */
  val INDEX: List<String> =
      listOf(
          """CREATE TABLE IF NOT EXISTS event_index (
            event_id TEXT PRIMARY KEY NOT NULL
              CHECK (length(event_id) = 22 AND event_id NOT GLOB '*[^A-Za-z0-9_-]*'),
            mode TEXT NOT NULL CHECK (mode IN (${inList(StoreValidation.MODES)})),
            device_code TEXT NOT NULL CHECK (device_code IN ($DEVICE)),
            state TEXT NOT NULL CHECK (state IN (${inList(StoreValidation.INDEX_STATES)})),
            created_day INTEGER NOT NULL CHECK (typeof(created_day) = 'integer')
          ) WITHOUT ROWID""",
      )

  /** Schema version 1 of an event DB, applied in one transaction (`PRAGMA user_version`). */
  private val V1: List<String> =
      listOf(
          """CREATE TABLE event (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND ${StoreValidation.EVENT_NAME_MAX}),
            event_day INTEGER NOT NULL
              CHECK (typeof(event_day) = 'integer' AND event_day BETWEEN 10957 AND 47846),
            min_age INTEGER NOT NULL CHECK (typeof(min_age) = 'integer'
              AND min_age BETWEEN ${StoreValidation.MIN_AGE_MIN} AND ${StoreValidation.MIN_AGE_MAX}),
            cap INTEGER NOT NULL CHECK (cap = ${StoreValidation.EVENT_CAP}),
            display TEXT NOT NULL CHECK (display IN (${inList(StoreValidation.DISPLAYS)})),
            rules_locked INTEGER NOT NULL CHECK (rules_locked IN (0, 1)),
            supervisor_contact TEXT CHECK (supervisor_contact IS NULL
              OR length(supervisor_contact) BETWEEN 1 AND ${StoreValidation.SUPERVISOR_CONTACT_MAX}),
            fingerprint TEXT CHECK (fingerprint IS NULL OR length(fingerprint) = 19),
            cfg_version INTEGER NOT NULL CHECK (typeof(cfg_version) = 'integer' AND cfg_version >= 0)
          )""",
          """CREATE TABLE op_log (
            device_code TEXT NOT NULL CHECK (device_code IN ($DEVICE)),
            seq INTEGER NOT NULL CHECK (typeof(seq) = 'integer' AND seq >= 1),
            op_id TEXT NOT NULL UNIQUE
              CHECK (length(op_id) = 22 AND op_id NOT GLOB '*[^A-Za-z0-9_-]*'),
            kind TEXT NOT NULL CHECK (kind IN (${inList(StoreValidation.OP_KINDS)})),
            created_at INTEGER NOT NULL CHECK (typeof(created_at) = 'integer'),
            PRIMARY KEY (device_code, seq)
          ) WITHOUT ROWID""",
          """CREATE TABLE registration (
            id INTEGER PRIMARY KEY,
            ticket TEXT NOT NULL UNIQUE CHECK (length(ticket) BETWEEN 1 AND 16
              AND ticket NOT GLOB '*[^A-Z0-9-]*'
              AND replace(ticket, '-', '') NOT GLOB '*[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]*'),
            ref TEXT NOT NULL CHECK ($REF_CHECK),
            birth_year INTEGER NOT NULL
              CHECK (typeof(birth_year) = 'integer' AND birth_year BETWEEN 1900 AND 2100),
            device_code TEXT NOT NULL CHECK (device_code IN ($DEVICE)),
            seq INTEGER NOT NULL,
            decision TEXT NOT NULL CHECK (decision IN (${inList(StoreValidation.DECISIONS)})),
            created_at INTEGER NOT NULL CHECK (typeof(created_at) = 'integer'),
            UNIQUE (device_code, seq),
            FOREIGN KEY (device_code, seq) REFERENCES op_log (device_code, seq)
          )""",
          // T-dup lookup index (ADR-0005 §9), and UNIQUE among accepted rows (§5).
          "CREATE UNIQUE INDEX registration_ref_accepted ON registration (ref) WHERE decision = 'accepted'",
          """CREATE TABLE refusal (
            id INTEGER PRIMARY KEY,
            reason_code TEXT NOT NULL
              CHECK (reason_code IN (${inList(StoreValidation.REFUSAL_REASONS)})),
            device_code TEXT NOT NULL CHECK (device_code IN ($DEVICE)),
            seq INTEGER NOT NULL,
            created_at INTEGER NOT NULL CHECK (typeof(created_at) = 'integer'),
            UNIQUE (device_code, seq),
            FOREIGN KEY (device_code, seq) REFERENCES op_log (device_code, seq)
          )""",
          // Native-only (ADR-0005 §6): no PakStore read method returns rows of these.
          """CREATE TABLE audit (
            id INTEGER PRIMARY KEY,
            reason_code TEXT NOT NULL CHECK (reason_code IN (${inList(StoreValidation.AUDIT_REASONS_V1)})),
            role TEXT CHECK (role IS NULL OR role IN (${inList(StoreValidation.AUDIT_ROLES)})),
            device_code TEXT NOT NULL CHECK (device_code IN ($DEVICE)),
            count INTEGER CHECK (count IS NULL OR (typeof(count) = 'integer' AND count >= 0)),
            at INTEGER NOT NULL CHECK (typeof(at) = 'integer')
          )""",
          """CREATE TABLE lookup_limit (
            id INTEGER PRIMARY KEY,
            device_code TEXT NOT NULL CHECK (device_code IN ($DEVICE)),
            kind TEXT NOT NULL CHECK (kind IN ('lookup', 'lock')),
            at INTEGER NOT NULL CHECK (typeof(at) = 'integer')
          )""",
          "CREATE INDEX lookup_limit_device ON lookup_limit (device_code, kind, at)",
          """CREATE TABLE store_meta (
            key TEXT PRIMARY KEY NOT NULL CHECK (key IN ('clock_hwm')),
            value INTEGER NOT NULL CHECK (typeof(value) = 'integer')
          ) WITHOUT ROWID""",
      )

  /**
   * Schema version 2 (PD-070, admin-mode step 4): the native-only `auth_pin` table (ADR-0005
   * §6, ADR-0004 §8) and the `audit` table rebuilt with the PIN reasons. `auth_pin` holds, per
   * role, the random salt, the Keystore-bound verifier and the persisted login and reuse-check
   * budgets (ADR-0001 §11.9 item 3): never
   * the PIN, and no PakStore method reads it. It lives in the event DB, so crypto-shredding the
   * event erases it with everything else.
   */
  private val V2: List<String> =
      listOf(
          """CREATE TABLE auth_pin (
            role TEXT PRIMARY KEY NOT NULL CHECK (role IN (${inList(PinRole.entries.map { it.wire })})),
            salt BLOB NOT NULL CHECK (typeof(salt) = 'blob' AND length(salt) = ${PinRecord.SALT_BYTES}),
            verifier BLOB NOT NULL
              CHECK (typeof(verifier) = 'blob' AND length(verifier) = ${PinRecord.VERIFIER_BYTES}),
            failures INTEGER NOT NULL CHECK (typeof(failures) = 'integer' AND failures >= 0),
            last_failure_elapsed INTEGER NOT NULL CHECK (typeof(last_failure_elapsed) = 'integer'),
            last_failure_boot INTEGER NOT NULL CHECK (typeof(last_failure_boot) = 'integer'),
            reuse_checks INTEGER NOT NULL CHECK (typeof(reuse_checks) = 'integer' AND reuse_checks >= 0),
            reuse_last_elapsed INTEGER NOT NULL CHECK (typeof(reuse_last_elapsed) = 'integer'),
            reuse_last_boot INTEGER NOT NULL CHECK (typeof(reuse_last_boot) = 'integer')
          ) WITHOUT ROWID""",
          // Rebuild `audit` with the extended CHECK list (SQLite cannot alter a CHECK).
          "ALTER TABLE audit RENAME TO audit_old",
          """CREATE TABLE audit (
            id INTEGER PRIMARY KEY,
            reason_code TEXT NOT NULL CHECK (reason_code IN (${inList(StoreValidation.AUDIT_REASONS)})),
            role TEXT CHECK (role IS NULL OR role IN (${inList(StoreValidation.AUDIT_ROLES)})),
            device_code TEXT NOT NULL CHECK (device_code IN ($DEVICE)),
            count INTEGER CHECK (count IS NULL OR (typeof(count) = 'integer' AND count >= 0)),
            at INTEGER NOT NULL CHECK (typeof(at) = 'integer')
          )""",
          "INSERT INTO audit (id, reason_code, role, device_code, count, at) " +
              "SELECT id, reason_code, role, device_code, count, at FROM audit_old",
          "DROP TABLE audit_old",
      )

  /** Ordered migrations; index i brings `user_version` from i to i + 1. */
  val EVENT_MIGRATIONS: List<List<String>> = listOf(V1, V2)

  val EVENT_VERSION: Int
    get() = EVENT_MIGRATIONS.size

  /** Tables a freshly created event DB must have, exactly (schema allowlist, ADR-0005 §7). */
  val EVENT_TABLES =
      setOf("event", "op_log", "registration", "refusal", "audit", "lookup_limit", "store_meta", "auth_pin")
}
