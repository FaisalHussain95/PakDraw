package pk.pakdraw.store

import android.database.sqlite.SQLiteConstraintException
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.security.SecureRandom
import net.zetetic.database.sqlcipher.SQLiteDatabase
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import pk.pakdraw.refs.BoundedIssuedRefs

/**
 * Schema V1 → V2 (PD-070 step 4, review L7) on a real SQLCipher DB, through the repository's own
 * `migrate`: `auth_pin` appears, `audit` is rebuilt with every existing row kept, the new PIN
 * reasons pass its CHECK and unknown reasons still fail; and a failure in the middle of the
 * migration rolls everything back to V1. Throwaway key, scratch file under the store root,
 * fictitious rows only.
 */
@RunWith(AndroidJUnit4::class)
class StoreMigrationInstrumentedTest {

  private val context = InstrumentationRegistry.getInstrumentation().targetContext
  private val dir = File(context.noBackupFilesDir, "${StoreFiles.ROOT}/migration-test")
  private lateinit var repo: PakStoreRepository
  private lateinit var db: SQLiteDatabase

  private val v1Rows =
      listOf(
          listOf("event_created", "admin", "A01", null, "1"),
          listOf("lookup_locked", "agent", "A02", "3", "2"),
          listOf("lookup_reset", "supervisor", "A02", null, "3"),
      )

  @Before
  fun setUp() {
    dir.deleteRecursively()
    dir.mkdirs()
    repo =
        PakStoreRepository.forTest(
            context,
            object : DeviceSecurity {
              override fun isDeviceSecure() = true
            },
            StoreClock { 1_796_000_000_000L },
            StoreAuthorization { _, _ -> false },
            BoundedIssuedRefs(),
        )
    db = SqlCipher.openEncrypted(File(dir, "event.db"), ByteArray(32).also { SecureRandom().nextBytes(it) })
    db.beginTransaction()
    try {
      for (sql in StoreSchema.EVENT_MIGRATIONS[0]) db.execSQL(sql)
      db.version = 1
      db.setTransactionSuccessful()
    } finally {
      db.endTransaction()
    }
    for (r in v1Rows) {
      db.execSQL(
          "INSERT INTO audit (reason_code, role, device_code, count, at) VALUES (?, ?, ?, ?, ?)",
          arrayOf<Any?>(r[0], r[1], r[2], r[3]?.toLong(), r[4]!!.toLong()),
      )
    }
  }

  @After
  fun tearDown() {
    if (this::db.isInitialized && db.isOpen) db.close()
    dir.deleteRecursively()
  }

  private fun tables(): Set<String> =
      db.rawQuery("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'", null as Array<String>?)
          .use { c -> generateSequence { if (c.moveToNext()) c.getString(0) else null }.toSet() }

  private fun auditRows(): List<List<String?>> =
      db.rawQuery("SELECT reason_code, role, device_code, count, at FROM audit ORDER BY id", null as Array<String>?).use { c ->
        val out = ArrayList<List<String?>>()
        while (c.moveToNext()) out.add((0..4).map { if (c.isNull(it)) null else c.getString(it) })
        out
      }

  private fun insertAudit(reason: String) =
      db.execSQL("INSERT INTO audit (reason_code, role, device_code, count, at) VALUES ('$reason', 'agent', 'A02', 0, 9)")

  @Test
  fun v1DatabaseWithAuditRowsUpgradesToV2KeepingThem() {
    try {
      insertAudit("reset_agent_pin")
      fail("V1 audit must refuse the V2 reasons")
    } catch (_: SQLiteConstraintException) {
      // expected
    }

    repo.migrate(db)

    assertEquals(StoreSchema.EVENT_VERSION, db.version)
    assertEquals(StoreSchema.EVENT_TABLES, tables())
    assertEquals(v1Rows, auditRows())
    insertAudit("reset_agent_pin")
    insertAudit("locked_agent_pin")
    for (bad in listOf("free text", "pin_reset")) {
      try {
        insertAudit(bad)
        fail("unknown reason accepted")
      } catch (_: SQLiteConstraintException) {
        // expected
      }
    }
    try {
      db.execSQL("INSERT INTO auth_pin VALUES ('agent', x'00', x'00', 0, 0, 0, 0, 0, 0)")
      fail("malformed PIN row accepted")
    } catch (_: SQLiteConstraintException) {
      // expected
    }
  }

  @Test
  fun aFailureMidMigrationRollsBackToV1() {
    // A stray table makes V2's `ALTER TABLE audit RENAME TO audit_old` fail, after
    // `CREATE TABLE auth_pin` already ran in the same transaction.
    db.execSQL("CREATE TABLE audit_old (x INTEGER)")
    val before = tables()

    try {
      repo.migrate(db)
      fail("the migration should have failed")
    } catch (_: Exception) {
      // expected
    }

    assertEquals(1, db.version)
    assertEquals(before, tables())
    assertFalse("auth_pin rolled back", "auth_pin" in tables())
    assertEquals(v1Rows, auditRows())
    try {
      insertAudit("reset_agent_pin")
      fail("still the V1 audit CHECK")
    } catch (_: SQLiteConstraintException) {
      // expected
    }

    // Once the obstacle is gone, the same DB migrates cleanly.
    db.execSQL("DROP TABLE audit_old")
    repo.migrate(db)
    assertEquals(StoreSchema.EVENT_VERSION, db.version)
    assertTrue("auth_pin" in tables())
    assertEquals(v1Rows, auditRows())
  }
}
