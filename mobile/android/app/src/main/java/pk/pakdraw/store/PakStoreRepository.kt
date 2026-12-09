package pk.pakdraw.store

import android.content.Context
import android.util.Base64
import java.security.SecureRandom
import java.util.Calendar
import java.util.TimeZone
import android.database.sqlite.SQLiteConstraintException
import net.zetetic.database.sqlcipher.SQLiteDatabase
import pk.pakdraw.auth.DeviceMode
import pk.pakdraw.auth.PinAudit
import pk.pakdraw.auth.PinEvent
import pk.pakdraw.auth.PinPolicy
import pk.pakdraw.auth.PinRecord
import pk.pakdraw.auth.PinRole
import pk.pakdraw.refs.IssuedRefs
import pk.pakdraw.refs.ManualLookupGate
import pk.pakdraw.refs.Ref

/**
 * The typed repository behind the PakStore TurboModule (ADR-0005, ADR-0001 A4 §11.3).
 *
 * NOT thread-safe by design: every call runs on the single PakStore executor, which owns the
 * connections (ADR-0005 §4 "Threading"). Failures are [StoreException]s carrying a closed
 * code only. No SQL, path, key, alias or row id is returned.
 */
class PakStoreRepository
internal constructor(
    private val files: StoreFiles,
    private val keys: DbKeyWrapper,
    private val security: DeviceSecurity,
    private val clock: StoreClock,
    private val auth: StoreAuthorization,
    private val issuedRefs: IssuedRefs,
    private val lookupPolicy: ManualLookupPolicy = ManualLookupPolicy(),
) {

  // ---------------------------------------------------------------- results (bridge-safe)

  data class ActiveEvent(
      val eventId: String,
      val mode: String,
      val deviceCode: String,
      val state: String,
      val name: String,
      val eventDate: String,
      val minAge: Int,
      val cap: Int,
      val display: String,
      val rulesLocked: Boolean,
      val supervisorContact: String?,
      val fingerprint: String?,
      val pinsSet: PinsSet,
  ) {
    /** D-36: expired cards are always refused; not a setting. */
    val expiredCards: String
      get() = "refuse"
  }

  /** Which PINs exist for the event (A4 §11.3 `pinsSet`). Booleans only, never a verifier. */
  data class PinsSet(val admin: Boolean, val agent: Boolean, val supervisor: Boolean)

  data class EventSummary(val eventId: String, val state: String, val name: String?, val eventDate: String?)

  data class Hit(val ticket: String, val deviceCode: String)

  data class Committed(val ticket: String, val seq: Long)

  data class Outcome(val ticket: String, val at: Long)

  data class Counts(
      val accepted: Long,
      val refusedByReason: Map<String, Long>,
      val perDevice: List<Pair<String, Long>>,
  )

  data class LookupState(val locked: Boolean, val remaining: Int)

  /** PD-038 threshold and sliding window. Lead-dev sets the final values (ADR-0001 §9.4). */
  data class ManualLookupPolicy(val limit: Int = 3, val windowMs: Long = 60L * 60L * 1000L)

  /** Internal creation input (step 5's `PakEvent.createEvent` / pairing will call this). */
  internal data class NewEvent(
      val eventId: String,
      val mode: String,
      val deviceCode: String,
      val name: String,
      val eventDay: Long,
      val minAge: Int,
      val display: String,
      val supervisorContact: String?,
      val fingerprint: String?,
      val cfgVersion: Long = 0,
      val rulesLocked: Boolean = false,
      val cap: Int = StoreValidation.EVENT_CAP,
  )

  private data class IndexRow(val eventId: String, val mode: String, val deviceCode: String, val state: String)

  private var index: SQLiteDatabase? = null
  private val openEvents = HashMap<String, SQLiteDatabase>()
  private val random = SecureRandom()

  // ---------------------------------------------------------------- A4 §11.3 methods

  fun getActiveEvent(): ActiveEvent? {
    security.requireUsable()
    val row = indexRows().firstOrNull { it.state == "active" } ?: return null
    val db = openEvent(row.eventId)
    db.rawQuery(
            "SELECT name, event_day, min_age, cap, display, rules_locked, supervisor_contact, fingerprint FROM event WHERE id = 1",
            null as Array<String>?,
        )
        .use { c ->
          if (!c.moveToFirst()) fail(StoreCode.E_STORE_UNAVAILABLE)
          return ActiveEvent(
              eventId = row.eventId,
              mode = row.mode,
              deviceCode = row.deviceCode,
              state = row.state,
              name = c.getString(0),
              eventDate = EpochDays.toIso(c.getLong(1)),
              minAge = c.getInt(2),
              cap = c.getInt(3),
              display = c.getString(4),
              rulesLocked = c.getInt(5) == 1,
              supervisorContact = if (c.isNull(6)) null else c.getString(6),
              fingerprint = if (c.isNull(7)) null else c.getString(7),
              pinsSet = pinRoles(db).let { set ->
                PinsSet(PinRole.ADMIN in set, PinRole.AGENT in set, PinRole.SUPERVISOR in set)
              },
          )
        }
  }

  fun listEvents(): List<EventSummary> {
    security.requireUsable()
    return indexRows()
        .filter { it.state != "creating" && it.state != "joining" }
        .map { row ->
          if (row.state == "purged") {
            EventSummary(row.eventId, row.state, null, null)
          } else {
            val info =
                try {
                  openEvent(row.eventId)
                      .rawQuery("SELECT name, event_day FROM event WHERE id = 1", null as Array<String>?)
                      .use { c -> if (c.moveToFirst()) c.getString(0) to EpochDays.toIso(c.getLong(1)) else null }
                } catch (e: StoreException) {
                  if (e.code == StoreCode.E_DEVICE_NOT_SECURE) throw e
                  null
                }
            EventSummary(row.eventId, row.state, info?.first, info?.second)
          }
        }
  }

  fun findByRef(eventId: String?, ref: String?): Hit? {
    security.requireUsable()
    val row = requireEvent(eventId)
    val parsed = Ref.parse(ref) ?: fail(StoreCode.E_INVALID_ARGUMENT)
    if (!issuedRefs.wasIssued(row.eventId, parsed)) fail(StoreCode.E_REF_NOT_ISSUED)
    return openEvent(row.eventId)
        .rawQuery(
            "SELECT ticket, device_code FROM registration WHERE ref = ? AND decision = 'accepted'",
            arrayOf(parsed.value),
        )
        .use { c -> if (c.moveToFirst()) Hit(c.getString(0), c.getString(1)) else null }
  }

  /** Atomic: provenance, duplicate re-check, ticket allocation and the op, in one transaction. */
  fun commitRegistration(
      eventId: String?,
      ref: String?,
      birthYear: Double?,
      presenceChecked: Boolean?,
  ): Committed {
    security.requireUsable()
    val row = requireWritableEvent(eventId)
    if (presenceChecked != true) fail(StoreCode.E_INVALID_ARGUMENT)
    val parsed = Ref.parse(ref) ?: fail(StoreCode.E_STORE_INVALID_VALUE)
    val year = StoreValidation.requireBirthYear(birthYear, currentYear())
    if (!issuedRefs.wasIssued(row.eventId, parsed)) fail(StoreCode.E_REF_NOT_ISSUED)

    val db = openEvent(row.eventId)
    val now = clock.nowMs()
    db.beginTransaction()
    try {
      val exists =
          db.rawQuery(
                  "SELECT 1 FROM registration WHERE ref = ? AND decision = 'accepted'",
                  arrayOf(parsed.value),
              )
              .use { it.moveToFirst() }
      if (exists) fail(StoreCode.E_STORE_DUPLICATE)
      val seq = appendOp(db, row.deviceCode, "register", now)
      val ticket = ticketFor(row.deviceCode, seq)
      db.compileStatement(
              "INSERT INTO registration (ticket, ref, birth_year, device_code, seq, decision, created_at) " +
                  "VALUES (?, ?, ?, ?, ?, 'accepted', ?)",
          )
          .use { st ->
            st.bindString(1, ticket)
            st.bindString(2, parsed.value)
            st.bindLong(3, year.toLong())
            st.bindString(4, row.deviceCode)
            st.bindLong(5, seq)
            st.bindLong(6, now)
            st.executeInsert()
          }
      db.setTransactionSuccessful()
      return Committed(ticket, seq)
    } catch (e: SQLiteConstraintException) {
      // The partial UNIQUE index caught a race, or a CHECK caught a bad value.
      fail(StoreCode.E_STORE_DUPLICATE.takeIf { isDuplicate(db, parsed) } ?: StoreCode.E_STORE_INVALID_VALUE)
    } finally {
      db.endTransaction()
    }
  }

  fun recordRefusal(eventId: String?, reasonCode: String?): Long {
    security.requireUsable()
    val row = requireWritableEvent(eventId)
    val reason = StoreValidation.requireIn(reasonCode, StoreValidation.REFUSAL_REASONS)
    val db = openEvent(row.eventId)
    val now = clock.nowMs()
    db.beginTransaction()
    try {
      val seq = appendOp(db, row.deviceCode, "refuse", now)
      db.compileStatement("INSERT INTO refusal (reason_code, device_code, seq, created_at) VALUES (?, ?, ?, ?)")
          .use { st ->
            st.bindString(1, reason)
            st.bindString(2, row.deviceCode)
            st.bindLong(3, seq)
            st.bindLong(4, now)
            st.executeInsert()
          }
      db.setTransactionSuccessful()
      return seq
    } finally {
      db.endTransaction()
    }
  }

  fun lastOutcome(eventId: String?): Outcome? {
    security.requireUsable()
    val row = requireEvent(eventId)
    return openEvent(row.eventId)
        .rawQuery(
            "SELECT ticket, created_at FROM registration WHERE device_code = ? AND decision = 'accepted' ORDER BY id DESC LIMIT 1",
            arrayOf(row.deviceCode),
        )
        .use { c -> if (c.moveToFirst()) Outcome(c.getString(0), c.getLong(1)) else null }
  }

  fun getCounts(eventId: String?): Counts {
    security.requireUsable()
    val row = requireEvent(eventId)
    val db = openEvent(row.eventId)
    val accepted =
        db.rawQuery("SELECT count(*) FROM registration WHERE decision = 'accepted'", null as Array<String>?)
            .use { c -> if (c.moveToFirst()) c.getLong(0) else 0L }
    val refused = LinkedHashMap<String, Long>()
    db.rawQuery("SELECT reason_code, count(*) FROM refusal GROUP BY reason_code ORDER BY reason_code", null as Array<String>?)
        .use { c -> while (c.moveToNext()) refused[c.getString(0)] = c.getLong(1) }
    val perDevice = ArrayList<Pair<String, Long>>()
    db.rawQuery(
            "SELECT device_code, count(*) FROM registration WHERE decision = 'accepted' GROUP BY device_code ORDER BY device_code",
            null as Array<String>?,
        )
        .use { c -> while (c.moveToNext()) perDevice.add(c.getString(0) to c.getLong(1)) }
    return Counts(accepted, refused, perDevice)
  }

  fun getManualLookupState(eventId: String?): LookupState {
    security.requireUsable()
    val row = requireEvent(eventId)
    val db = openEvent(row.eventId)
    return lookupState(db, row.deviceCode, effectiveNow(db, write = false))
  }

  /** The `supervisor` window is consumed natively (PD-091 AC1); JS passes no token. */
  fun resetManualLookup(eventId: String?) {
    security.requireUsable()
    val row = requireWritableEvent(eventId)
    if (!auth.consumeWindow(row.eventId, "supervisor")) fail(StoreCode.E_AUTH_REQUIRED)
    val db = openEvent(row.eventId)
    db.beginTransaction()
    try {
      db.compileStatement("DELETE FROM lookup_limit WHERE device_code = ?").use { st ->
        st.bindString(1, row.deviceCode)
        st.executeUpdateDelete()
      }
      audit(db, "lookup_reset", "supervisor", row.deviceCode, null)
      db.setTransactionSuccessful()
    } finally {
      db.endTransaction()
    }
  }

  // ---------------------------------------------------------------- ManualLookupGate (L12)

  /** One manual lookup: allowed and counted, or refused once the window is full. */
  fun consumeManualLookup(eventId: String): ManualLookupGate.Decision {
    security.requireUsable()
    val row = requireWritableEvent(eventId)
    val db = openEvent(row.eventId)
    db.beginTransaction()
    try {
      val now = effectiveNow(db, write = true)
      val state = lookupState(db, row.deviceCode, now)
      if (state.locked) {
        db.setTransactionSuccessful()
        return ManualLookupGate.Decision.LOCKED
      }
      insertLookupRow(db, row.deviceCode, "lookup", now)
      // Rows that left the window are no longer needed.
      db.compileStatement("DELETE FROM lookup_limit WHERE device_code = ? AND kind = 'lookup' AND at <= ?").use { st ->
        st.bindString(1, row.deviceCode)
        st.bindLong(2, now - lookupPolicy.windowMs)
        st.executeUpdateDelete()
      }
      if (state.remaining - 1 <= 0) {
        insertLookupRow(db, row.deviceCode, "lock", now)
        audit(db, "lookup_locked", "agent", row.deviceCode, lookupPolicy.limit.toLong())
      }
      db.setTransactionSuccessful()
      return ManualLookupGate.Decision.ALLOWED
    } finally {
      db.endTransaction()
    }
  }

  // ---------------------------------------------------------------- PIN rows (PakAuth's PinStore)

  /**
   * PakAuth's view of an event: screen-lock guard (H1), id against the device index, and the
   * event DB opened (so a missing or invalidated DB key fails here, before any PIN work).
   * Closed events stay verifiable (history), only active ones writable.
   */
  internal fun pinEvent(eventId: String?): PinEvent {
    security.requireUsable()
    val row = requireEvent(eventId)
    openEvent(row.eventId)
    val mode = DeviceMode.parse(row.mode) ?: fail(StoreCode.E_STORE_UNAVAILABLE)
    return PinEvent(row.eventId, mode, row.state == "active")
  }

  internal fun readPins(eventId: String): Map<PinRole, PinRecord> {
    security.requireUsable()
    val row = requireEvent(eventId)
    return openEvent(row.eventId)
        .rawQuery(
            "SELECT role, salt, verifier, failures, last_failure_elapsed, last_failure_boot, " +
                "reuse_checks, reuse_last_elapsed, reuse_last_boot FROM auth_pin",
            null as Array<String>?,
        )
        .use { c ->
          val out = LinkedHashMap<PinRole, PinRecord>()
          while (c.moveToNext()) {
            val role = PinRole.parse(c.getString(0)) ?: fail(StoreCode.E_STORE_UNAVAILABLE)
            out[role] =
                PinRecord(c.getBlob(1), c.getBlob(2), c.getInt(3), c.getLong(4), c.getInt(5), c.getInt(6), c.getLong(7), c.getInt(8))
          }
          out
        }
  }

  /** Upserts PIN rows and the optional audit entry in one transaction. */
  internal fun writePins(eventId: String, records: Map<PinRole, PinRecord>, audit: Pair<PinAudit, PinRole>?) {
    security.requireUsable()
    val row = requireEvent(eventId)
    val db = openEvent(row.eventId)
    db.beginTransaction()
    try {
      for ((role, rec) in records) {
        if (rec.salt.size != PinRecord.SALT_BYTES || rec.verifier.size != PinRecord.VERIFIER_BYTES || rec.failures < 0 ||
            rec.reuseChecks < 0) {
          fail(StoreCode.E_STORE_INVALID_VALUE)
        }
        db.compileStatement(
                "INSERT OR REPLACE INTO auth_pin (role, salt, verifier, failures, last_failure_elapsed, last_failure_boot, " +
                    "reuse_checks, reuse_last_elapsed, reuse_last_boot) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            )
            .use { st ->
              st.bindString(1, role.wire)
              st.bindBlob(2, rec.salt)
              st.bindBlob(3, rec.verifier)
              st.bindLong(4, rec.failures.toLong())
              st.bindLong(5, rec.lastFailureElapsedMs)
              st.bindLong(6, rec.lastFailureBoot.toLong())
              st.bindLong(7, rec.reuseChecks.toLong())
              st.bindLong(8, rec.lastReuseElapsedMs)
              st.bindLong(9, rec.lastReuseBoot.toLong())
              st.executeInsert()
            }
      }
      if (audit != null) {
        val count = records[audit.second]?.failures?.toLong()
        audit(db, audit.first.reason, audit.second.wire, row.deviceCode, count)
      }
      db.setTransactionSuccessful()
    } finally {
      db.endTransaction()
    }
  }

  // ---------------------------------------------------------------- lifecycle (internal)

  /**
   * Creates the index row (`creating` / `joining`), the wrapping key, the DB key blob and the
   * event DB with its schema and config. Leaves the row in `creating`/`joining`: [activateEvent]
   * flips it (step 5 does it in the same native transaction as the final key import). On any
   * failure, the partial event is crypto-shredded before the error is rethrown.
   */
  internal fun createEventStore(e: NewEvent) {
    security.requireUsable()
    val eventId = StoreValidation.requireEventId(e.eventId)
    val mode = StoreValidation.requireIn(e.mode, StoreValidation.MODES)
    val deviceCode = StoreValidation.requireIn(e.deviceCode, StoreValidation.DEVICE_CODES)
    val name = StoreValidation.requireFreeText(e.name, StoreValidation.EVENT_NAME_MAX, required = true)!!
    val contact = StoreValidation.requireFreeText(e.supervisorContact, StoreValidation.SUPERVISOR_CONTACT_MAX, required = false)
    if (!StoreValidation.isEventDay(e.eventDay)) fail(StoreCode.E_STORE_INVALID_VALUE)
    if (e.minAge !in StoreValidation.MIN_AGE_MIN..StoreValidation.MIN_AGE_MAX) fail(StoreCode.E_STORE_INVALID_VALUE)
    if (e.cap != StoreValidation.EVENT_CAP) fail(StoreCode.E_STORE_INVALID_VALUE)
    val display = StoreValidation.requireIn(e.display, StoreValidation.DISPLAYS)
    if (!StoreValidation.isFingerprint(e.fingerprint) || e.cfgVersion < 0) fail(StoreCode.E_STORE_INVALID_VALUE)

    val rows = indexRows()
    if (rows.any { it.eventId == eventId }) fail(StoreCode.E_INVALID_ARGUMENT)
    if (rows.any { it.state == "active" }) fail(StoreCode.E_EVENT_EXISTS)

    indexDb().compileStatement(
            "INSERT INTO event_index (event_id, mode, device_code, state, created_day) VALUES (?, ?, ?, ?, ?)",
        )
        .use { st ->
          st.bindString(1, eventId)
          st.bindString(2, mode)
          st.bindString(3, deviceCode)
          st.bindString(4, if (mode == "admin") "creating" else "joining")
          st.bindLong(5, Math.floorDiv(clock.nowMs(), 86_400_000L))
          st.executeInsert()
        }
    try {
      files.ensureEventDir(eventId)
      val blob =
          try {
            keys.createWrappedDbKey(eventId)
          } catch (s: StoreException) {
            throw s
          } catch (_: Exception) {
            fail(StoreCode.E_KEYSTORE)
          }
      files.writeDbKeyBlob(eventId, blob)
      val db = openEvent(eventId, allowIncomplete = true)
      db.beginTransaction()
      try {
        db.compileStatement(
                "INSERT INTO event (id, name, event_day, min_age, cap, display, rules_locked, supervisor_contact, fingerprint, cfg_version) " +
                    "VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            )
            .use { st ->
              st.bindString(1, name)
              st.bindLong(2, e.eventDay)
              st.bindLong(3, e.minAge.toLong())
              st.bindLong(4, e.cap.toLong())
              st.bindString(5, display)
              st.bindLong(6, if (e.rulesLocked) 1 else 0)
              if (contact == null) st.bindNull(7) else st.bindString(7, contact)
              if (e.fingerprint == null) st.bindNull(8) else st.bindString(8, e.fingerprint)
              st.bindLong(9, e.cfgVersion)
              st.executeInsert()
            }
        audit(db, "event_created", if (mode == "admin") "admin" else "agent", deviceCode, null)
        db.setTransactionSuccessful()
      } finally {
        db.endTransaction()
      }
    } catch (t: Throwable) {
      try {
        purgeEvent(eventId)
      } catch (_: Throwable) {
        // The launch sweep finishes it (the row is still creating/joining).
      }
      throw t
    }
  }

  internal fun activateEvent(eventId: String) {
    val id = StoreValidation.requireEventId(eventId)
    indexDb().compileStatement(
            "UPDATE event_index SET state = 'active' WHERE event_id = ? AND state IN ('creating', 'joining')",
        )
        .use { st ->
          st.bindString(1, id)
          if (st.executeUpdateDelete() != 1) fail(StoreCode.E_EVENT_NOT_FOUND)
        }
  }

  /**
   * Crypto-shredding (ADR-0005 §4, purge OQ-5 / abandon PD-092 / finish D-38): close, delete
   * `pd.<eventId>.db` FIRST (every copy of the DB, its WAL and `dbkey.bin` is unreadable from
   * here), then the event's other aliases, then the files, then mark the index row `purged`.
   * A crash between steps leaves only ciphertext; [sweepOnLaunch] finishes the job.
   * Not gated by the screen-lock guard: erasing must always be possible.
   */
  internal fun purgeEvent(eventId: String) {
    val id = StoreValidation.requireEventId(eventId)
    issuedRefs.clear() // review L2: no ref of a shredded event stays usable
    openEvents.remove(id)?.let { db ->
      try {
        SqlCipher.checkpointAndClose(db)
      } catch (_: Throwable) {
        // Closing is best effort: the key deletion below is what destroys the data.
      }
    }
    keys.deleteWrappingKey(id)
    keys.deleteOtherEventAliases(id)
    files.deleteEventFiles(id)
    indexDb().compileStatement("UPDATE event_index SET state = 'purged' WHERE event_id = ?").use { st ->
      st.bindString(1, id)
      st.executeUpdateDelete()
    }
  }

  /**
   * Launch sweep (ADR-0005 §4): interrupted creation or pairing (`creating`/`joining`), an
   * interrupted purge (row not purged but its wrapping key gone), leftovers of purged events,
   * and orphan event directories with no index row.
   */
  internal fun sweepOnLaunch() {
    val rows = indexRows()
    for (row in rows) {
      val interrupted = row.state == "creating" || row.state == "joining"
      val keyGone = row.state != "purged" && !interrupted && !hasKeySafely(row.eventId)
      val leftovers = row.state == "purged" && files.eventDir(row.eventId).exists()
      if (interrupted || keyGone || leftovers) purgeEvent(row.eventId)
    }
    val known = rows.map { it.eventId }.toSet()
    for (name in files.eventIdsOnDisk()) {
      if (name in known) continue
      if (StoreValidation.isEventId(name)) {
        keys.deleteWrappingKey(name)
        keys.deleteOtherEventAliases(name)
        files.deleteEventFiles(name)
      } else {
        files.deleteOrphanDir(name)
      }
    }
  }

  /** ADR-0005 §4 "Close": checkpoint (TRUNCATE) and close every connection. */
  fun closeAll() {
    for (db in openEvents.values) {
      try {
        SqlCipher.checkpointAndClose(db)
      } catch (_: Throwable) {
        // Keep closing the others.
      }
    }
    openEvents.clear()
    index?.let {
      try {
        it.close()
      } catch (_: Throwable) {
        // Nothing to report.
      }
    }
    index = null
  }

  /**
   * Instrumented-test read-back (ADR-0005 §3 L4, §4 L5, §7): pragma values and table names of
   * an open event DB. Internal, never bridged; values are library constants, no data.
   */
  internal fun diagnostics(eventId: String): Map<String, String?> {
    val db = openEvent(StoreValidation.requireEventId(eventId))
    val out = LinkedHashMap<String, String?>()
    for (p in listOf(
        "cipher_provider",
        "cipher_version",
        "cipher_memory_security",
        "journal_mode",
        "temp_store",
        "secure_delete",
        "foreign_keys",
    )) {
      out[p] = SqlCipher.pragmaString(db, "PRAGMA $p")
    }
    out["tables"] =
        db.rawQuery(
                "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
                null as Array<String>?,
            )
            .use { c ->
              val names = ArrayList<String>()
              while (c.moveToNext()) names.add(c.getString(0))
              names.joinToString(",")
            }
    return out
  }

  // ---------------------------------------------------------------- internals

  private fun hasKeySafely(eventId: String): Boolean =
      try {
        keys.hasWrappingKey(eventId)
      } catch (_: Throwable) {
        true // Unknown: never erase on a Keystore hiccup.
      }

  private fun indexDb(): SQLiteDatabase {
    index?.let { if (it.isOpen) return it }
    files.ensureRoot()
    val db =
        try {
          SqlCipher.openPlain(files.indexDb)
        } catch (s: StoreException) {
          throw s
        } catch (_: Throwable) {
          fail(StoreCode.E_STORE_UNAVAILABLE)
        }
    try {
      for (sql in StoreSchema.INDEX) db.execSQL(sql)
    } catch (_: Throwable) {
      db.close()
      fail(StoreCode.E_STORE_UNAVAILABLE)
    }
    index = db
    return db
  }

  private fun indexRows(): List<IndexRow> =
      indexDb()
          .rawQuery(
              "SELECT event_id, mode, device_code, state FROM event_index ORDER BY created_day DESC, event_id",
              null as Array<String>?,
          )
          .use { c ->
            val out = ArrayList<IndexRow>()
            while (c.moveToNext()) out.add(IndexRow(c.getString(0), c.getString(1), c.getString(2), c.getString(3)))
            out
          }

  /** A4 §11.1: malformed id → E_INVALID_ARGUMENT; unknown, purged or unfinished → E_EVENT_NOT_FOUND. */
  private fun requireEvent(eventId: String?): IndexRow {
    val id = StoreValidation.requireEventId(eventId)
    val row = indexRows().firstOrNull { it.eventId == id } ?: fail(StoreCode.E_EVENT_NOT_FOUND)
    if (row.state != "active" && row.state != "closed") fail(StoreCode.E_EVENT_NOT_FOUND)
    return row
  }

  /**
   * Writes need an `active` event (a closed event is read-only history, PD-082 AC4; A4 has no
   * dedicated code, so E_INVALID_ARGUMENT) and no pending PINs (M3, PD-070 AC9), read from the
   * event's own `auth_pin` rows. Every write today is on the registration path, so the gate is
   * [PinPolicy.requiredForRegistration]: agent + supervisor, plus the admin PIN and A01's agent
   * PIN on the admin device. Checked before anything is written.
   */
  private fun requireWritableEvent(eventId: String?): IndexRow {
    val row = requireEvent(eventId)
    if (row.state != "active") fail(StoreCode.E_INVALID_ARGUMENT)
    val mode = DeviceMode.parse(row.mode) ?: fail(StoreCode.E_STORE_UNAVAILABLE)
    if (!pinRoles(openEvent(row.eventId)).containsAll(PinPolicy.requiredForRegistration(mode))) {
      fail(StoreCode.E_PINS_PENDING)
    }
    return row
  }

  /** Roles with a PIN row. Role names only: salts and verifiers are not read here. */
  private fun pinRoles(db: SQLiteDatabase): Set<PinRole> =
      db.rawQuery("SELECT role FROM auth_pin", null as Array<String>?).use { c ->
        val out = HashSet<PinRole>()
        while (c.moveToNext()) out.add(PinRole.parse(c.getString(0)) ?: fail(StoreCode.E_STORE_UNAVAILABLE))
        out
      }

  /** Unwraps the DB key and opens the event DB. The screen-lock guard runs before every open (H1). */
  private fun openEvent(eventId: String, allowIncomplete: Boolean = false): SQLiteDatabase {
    openEvents[eventId]?.let { if (it.isOpen) return it }
    security.requireUsable()
    if (!allowIncomplete && !keys.hasWrappingKey(eventId)) fail(StoreCode.E_STORE_UNAVAILABLE)
    val blob = files.readDbKeyBlob(eventId) ?: fail(StoreCode.E_STORE_UNAVAILABLE)
    val db =
        try {
          val dbKey = keys.unwrap(eventId, blob)
          SqlCipher.openEncrypted(files.eventDb(eventId), dbKey)
        } catch (s: StoreException) {
          throw s
        } catch (_: Throwable) {
          fail(StoreCode.E_STORE_UNAVAILABLE)
        } finally {
          blob.fill(0)
        }
    try {
      migrate(db)
    } catch (_: Throwable) {
      db.close()
      fail(StoreCode.E_STORE_UNAVAILABLE)
    }
    openEvents[eventId] = db
    return db
  }

  /** All pending migrations in one transaction: a failure leaves the DB at its old version. */
  internal fun migrate(db: SQLiteDatabase) {
    val current = db.version
    if (current == StoreSchema.EVENT_VERSION) return
    if (current > StoreSchema.EVENT_VERSION) fail(StoreCode.E_STORE_UNAVAILABLE)
    db.beginTransaction()
    try {
      for (v in current until StoreSchema.EVENT_VERSION) {
        for (sql in StoreSchema.EVENT_MIGRATIONS[v]) db.execSQL(sql)
      }
      db.version = StoreSchema.EVENT_VERSION
      db.setTransactionSuccessful()
    } finally {
      db.endTransaction()
    }
  }

  /** Next per-device sequence number, appended to `op_log` with a random 16-byte op id. */
  private fun appendOp(db: SQLiteDatabase, deviceCode: String, kind: String, now: Long): Long {
    val seq =
        db.rawQuery("SELECT coalesce(max(seq), 0) + 1 FROM op_log WHERE device_code = ?", arrayOf(deviceCode))
            .use { c -> if (c.moveToFirst()) c.getLong(0) else 1L }
    val opIdBytes = ByteArray(16).also { random.nextBytes(it) }
    val opId = Base64.encodeToString(opIdBytes, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
    db.compileStatement("INSERT INTO op_log (device_code, seq, op_id, kind, created_at) VALUES (?, ?, ?, ?, ?)").use { st ->
      st.bindString(1, deviceCode)
      st.bindLong(2, seq)
      st.bindString(3, opId)
      st.bindString(4, kind)
      st.bindLong(5, now)
      st.executeInsert()
    }
    return seq
  }

  /** Ticket until OQ-13 fixes the format: `<device code>-<seq, at least 4 digits>`, e.g. A02-0007. */
  private fun ticketFor(deviceCode: String, seq: Long): String {
    val ticket = deviceCode + "-" + seq.toString().padStart(4, '0')
    if (!StoreValidation.isTicket(ticket)) fail(StoreCode.E_STORE_INVALID_VALUE)
    return ticket
  }

  private fun isDuplicate(db: SQLiteDatabase, ref: Ref): Boolean =
      try {
        db.rawQuery("SELECT 1 FROM registration WHERE ref = ? AND decision = 'accepted'", arrayOf(ref.value))
            .use { it.moveToFirst() }
      } catch (_: Throwable) {
        false
      }

  private fun lookupState(db: SQLiteDatabase, deviceCode: String, now: Long): LookupState {
    val locked =
        db.rawQuery("SELECT 1 FROM lookup_limit WHERE device_code = ? AND kind = 'lock' LIMIT 1", arrayOf(deviceCode))
            .use { it.moveToFirst() }
    val used =
        db.rawQuery(
                "SELECT count(*) FROM lookup_limit WHERE device_code = ? AND kind = 'lookup' AND at > ?",
                arrayOf(deviceCode, (now - lookupPolicy.windowMs).toString()),
            )
            .use { c -> if (c.moveToFirst()) c.getInt(0) else 0 }
    val remaining = (lookupPolicy.limit - used).coerceAtLeast(0)
    return LookupState(locked = locked || remaining == 0, remaining = if (locked) 0 else remaining)
  }

  private fun insertLookupRow(db: SQLiteDatabase, deviceCode: String, kind: String, at: Long) {
    db.compileStatement("INSERT INTO lookup_limit (device_code, kind, at) VALUES (?, ?, ?)").use { st ->
      st.bindString(1, deviceCode)
      st.bindString(2, kind)
      st.bindLong(3, at)
      st.executeInsert()
    }
  }

  /**
   * `max(wall clock, persisted high-water mark)`: setting the clock back never ages lookups
   * out of the window (same rule as D-38's effectiveNow).
   */
  private fun effectiveNow(db: SQLiteDatabase, write: Boolean): Long {
    val wall = clock.nowMs()
    val hwm =
        db.rawQuery("SELECT value FROM store_meta WHERE key = 'clock_hwm'", null as Array<String>?)
            .use { c -> if (c.moveToFirst()) c.getLong(0) else Long.MIN_VALUE }
    val now = maxOf(wall, hwm)
    if (write && now != hwm) {
      db.compileStatement("INSERT OR REPLACE INTO store_meta (key, value) VALUES ('clock_hwm', ?)").use { st ->
        st.bindLong(1, now)
        st.executeInsert()
      }
    }
    return now
  }

  private fun audit(db: SQLiteDatabase, reason: String, role: String?, deviceCode: String, count: Long?) {
    db.compileStatement("INSERT INTO audit (reason_code, role, device_code, count, at) VALUES (?, ?, ?, ?, ?)").use { st ->
      st.bindString(1, StoreValidation.requireIn(reason, StoreValidation.AUDIT_REASONS))
      if (role == null) st.bindNull(2) else st.bindString(2, role)
      st.bindString(3, deviceCode)
      if (count == null) st.bindNull(4) else st.bindLong(4, count)
      st.bindLong(5, clock.nowMs())
      st.executeInsert()
    }
  }

  private fun currentYear(): Int =
      Calendar.getInstance(TimeZone.getTimeZone("UTC")).apply { timeInMillis = clock.nowMs() }.get(Calendar.YEAR)

  companion object {
    /** Production wiring. `context.noBackupFilesDir` is resolved here and nowhere else. */
    internal fun forProduction(
        context: Context,
        auth: StoreAuthorization,
        issuedRefs: IssuedRefs,
    ): PakStoreRepository =
        PakStoreRepository(
            files = StoreFiles(context.noBackupFilesDir),
            keys = DbKeyWrapper(context),
            security = KeyguardDeviceSecurity(context),
            clock = StoreClock.SYSTEM,
            auth = auth,
            issuedRefs = issuedRefs,
        )

    /** Test wiring (instrumented tests): same files and Keystore, injected guards. */
    internal fun forTest(
        context: Context,
        security: DeviceSecurity,
        clock: StoreClock,
        auth: StoreAuthorization,
        issuedRefs: IssuedRefs,
        policy: ManualLookupPolicy = ManualLookupPolicy(),
    ): PakStoreRepository =
        PakStoreRepository(
            StoreFiles(context.noBackupFilesDir),
            DbKeyWrapper(context),
            security,
            clock,
            auth,
            issuedRefs,
            policy,
        )
  }
}

/** Epoch day ↔ `YYYY-MM-DD`, pure arithmetic (written for minSdk 24; kept at minSdk 30). Pure. */
internal object EpochDays {
  fun toIso(epochDay: Long): String {
    // Howard Hinnant's civil_from_days.
    val z = epochDay + 719_468
    val era = Math.floorDiv(z, 146_097L)
    val doe = z - era * 146_097
    val yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365
    val doy = doe - (365 * yoe + yoe / 4 - yoe / 100)
    val mp = (5 * doy + 2) / 153
    val d = doy - (153 * mp + 2) / 5 + 1
    val m = if (mp < 10) mp + 3 else mp - 9
    val y = yoe + era * 400 + if (m <= 2) 1 else 0
    return String.format(java.util.Locale.ROOT, "%04d-%02d-%02d", y, m, d)
  }
}
