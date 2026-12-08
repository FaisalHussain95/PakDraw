package pk.pakdraw.store

import java.io.File
import net.zetetic.database.DatabaseErrorHandler
import net.zetetic.database.Logger
import net.zetetic.database.NoopTarget
import net.zetetic.database.sqlcipher.SQLiteConnection
import net.zetetic.database.sqlcipher.SQLiteDatabase
import net.zetetic.database.sqlcipher.SQLiteDatabaseHook

/**
 * Opens SQLCipher databases the ADR-0005 §4 way (M5):
 * - the key goes in as a `ByteArray` in raw-key form `x'<64 hex>'` (no PBKDF2 at open, no
 *   `String`, never `PRAGMA key`), and both arrays are zeroed in `finally`;
 * - `cipher_log_level = NONE` and `cipher_memory_security = ON` before keying; then
 *   `secure_delete = ON`, `temp_store = MEMORY`, `foreign_keys = ON`, `journal_mode = WAL`;
 * - the library's Java logger is silenced (it can print SQL on errors);
 * - a no-op corruption handler: the default one deletes the file, which must never happen
 *   on a wrong key or a transient failure;
 * - no tracing or profiling, no localized collators (no `android_metadata` table).
 *
 * WAL without the pool's WAL flag: the connection pool keeps a reference to the key array
 * and would re-key secondary WAL connections with it after we zeroed it. Opening without
 * `ENABLE_WRITE_AHEAD_LOGGING` keeps the pool at one primary connection (one executor
 * thread anyway), and WAL is then switched on by pragma on that connection.
 */
internal object SqlCipher {

  @Volatile private var loaded = false

  @Synchronized
  fun ensureLoaded() {
    if (loaded) return
    Logger.setTarget(NoopTarget())
    System.loadLibrary("sqlcipher")
    loaded = true
  }

  private val keepFileOnCorruption = DatabaseErrorHandler { _, _ -> }

  private val hook =
      object : SQLiteDatabaseHook {
        override fun preKey(connection: SQLiteConnection) {
          connection.executeRaw("PRAGMA cipher_log_level = NONE", null, null)
          connection.executeRaw("PRAGMA cipher_memory_security = ON", null, null)
        }

        override fun postKey(connection: SQLiteConnection) {
          connection.executeRaw("PRAGMA secure_delete = ON", null, null)
          connection.executeRaw("PRAGMA temp_store = MEMORY", null, null)
        }
      }

  private const val FLAGS = SQLiteDatabase.CREATE_IF_NECESSARY or SQLiteDatabase.NO_LOCALIZED_COLLATORS

  /** Opens (or creates) an encrypted event DB with [dbKey] (32 bytes). Zeroes [dbKey]. */
  fun openEncrypted(file: File, dbKey: ByteArray): SQLiteDatabase {
    ensureLoaded()
    val rawKey = rawKeyForm(dbKey)
    try {
      val db = SQLiteDatabase.openDatabase(file.path, rawKey, null, FLAGS, keepFileOnCorruption, hook)
      try {
        configure(db, wal = true)
        return db
      } catch (t: Throwable) {
        db.close()
        throw t
      }
    } finally {
      rawKey.fill(0)
      dbKey.fill(0)
    }
  }

  /** Opens the device index: plain SQLite through SQLCipher with no key (no PII, no keys). */
  fun openPlain(file: File): SQLiteDatabase {
    ensureLoaded()
    val db = SQLiteDatabase.openDatabase(file.path, ByteArray(0), null, FLAGS, keepFileOnCorruption, hook)
    try {
      configure(db, wal = false)
      return db
    } catch (t: Throwable) {
      db.close()
      throw t
    }
  }

  private fun configure(db: SQLiteDatabase, wal: Boolean) {
    db.setForeignKeyConstraintsEnabled(true)
    // Reading the first page proves the key (SQLCipher defers the check to first access).
    pragmaString(db, "PRAGMA schema_version")
    if (wal && !pragmaString(db, "PRAGMA journal_mode = WAL").equals("wal", ignoreCase = true)) {
      fail(StoreCode.E_STORE_UNAVAILABLE)
    }
  }

  /** `PRAGMA wal_checkpoint(TRUNCATE)` then close (ADR-0005 §4 "Close"). */
  fun checkpointAndClose(db: SQLiteDatabase) {
    try {
      if (db.isOpen) pragmaString(db, "PRAGMA wal_checkpoint(TRUNCATE)")
    } finally {
      db.close()
    }
  }

  fun pragmaString(db: SQLiteDatabase, sql: String): String? =
      db.rawQuery(sql, null as Array<String>?).use { c ->
        if (c.moveToFirst() && !c.isNull(0)) c.getString(0) else null
      }

  /** `x'<64 lower-case hex>'` as ASCII bytes, without ever building a String. */
  private fun rawKeyForm(key: ByteArray): ByteArray {
    if (key.size != DbKeyWrapper.DB_KEY_BYTES) fail(StoreCode.E_STORE_UNAVAILABLE)
    val out = ByteArray(3 + key.size * 2)
    out[0] = 'x'.code.toByte()
    out[1] = '\''.code.toByte()
    for (i in key.indices) {
      val b = key[i].toInt() and 0xFF
      out[2 + 2 * i] = HEX[b ushr 4]
      out[3 + 2 * i] = HEX[b and 0xF]
    }
    out[out.size - 1] = '\''.code.toByte()
    return out
  }

  private val HEX = "0123456789abcdef".toByteArray(Charsets.US_ASCII)
}
