package pk.pakdraw.store

import java.io.File
import java.util.concurrent.Executor
import java.util.concurrent.RejectedExecutionException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * ADR-0001 §9.3 / A4 §11.1 for PakStore: no exception or exception text escapes a method body;
 * rejections carry a closed code only. Also the schema allowlist (ADR-0005 §7) and the
 * module-source rules for promise.reject.
 */
class StoreBoundaryTest {

  private val secret = "fictitious-secret-99999-1234567-1"
  private val direct = Executor { it.run() }

  private class Outcome {
    var resolved: Any? = null
    var resolvedCalls = 0
    val rejected = mutableListOf<String>()
  }

  private fun <A, T> run(executor: Executor, parse: () -> A, op: (A) -> T): Outcome {
    val o = Outcome()
    StoreBoundary.call(
        executor,
        parse = parse,
        op = op,
        resolve = {
          o.resolved = it
          o.resolvedCalls++
        },
        reject = { o.rejected += it },
    )
    return o
  }

  @Test
  fun successResolvesOnce() {
    val o = run(direct, { 2 }) { it * 21 }
    assertEquals(42, o.resolved)
    assertEquals(1, o.resolvedCalls)
    assertTrue(o.rejected.isEmpty())
  }

  @Test
  fun storeExceptionsKeepTheirCodeAndNothingElse() {
    for (code in StoreCode.values()) {
      val o = run(direct, {}) { throw StoreException(code) }
      assertEquals(listOf(code.name), o.rejected)
      assertNull(o.resolved)
    }
    val e = StoreException(StoreCode.E_STORE_UNAVAILABLE)
    assertEquals("E_STORE_UNAVAILABLE", e.message)
    assertNull(e.cause)
    assertEquals(0, e.stackTrace.size)
  }

  @Test
  fun anyOtherThrowableBecomesEInternal() {
    val failures =
        listOf(
            IllegalStateException(secret),
            RuntimeException(secret, IllegalArgumentException(secret)),
            OutOfMemoryError(secret),
        )
    for (t in failures) {
      val o = run(direct, {}) { throw t }
      assertEquals(listOf("E_INTERNAL"), o.rejected)
      assertFalse(o.rejected.joinToString().contains(secret))
    }
  }

  @Test
  fun argumentConversionFailuresAreInvalidArgument() {
    val o = run(direct, { throw NullPointerException(secret) }) { 1 }
    assertEquals(listOf("E_INVALID_ARGUMENT"), o.rejected)
  }

  @Test
  fun aRejectingExecutorIsEInternalAndAFailingResolveRejects() {
    val dead = Executor { throw RejectedExecutionException(secret) }
    assertEquals(listOf("E_INTERNAL"), run(dead, {}) { 1 }.rejected)
    val o = Outcome()
    StoreBoundary.call(
        direct,
        parse = {},
        op = { 1 },
        resolve = { throw IllegalStateException(secret) },
        reject = { o.rejected += it },
    )
    assertEquals(listOf("E_INTERNAL"), o.rejected)
  }

  @Test
  fun everyStoreCodeIsInTheAdrClosedListShape() {
    for (c in StoreCode.values()) assertTrue(c.name, Regex("^E_[A-Z_]+$").matches(c.name))
  }

  @Test
  fun schemaHasExactlyTheAllowedTablesAndNoIdentityColumns() {
    val sql = StoreSchema.EVENT_MIGRATIONS.flatten().joinToString("\n")
    val tables =
        Regex("CREATE TABLE (?:IF NOT EXISTS )?(\\w+)").findAll(sql).map { it.groupValues[1] }.toSet()
    assertEquals(StoreSchema.EVENT_TABLES, tables)
    val lower = sql.lowercase()
    for (banned in
        listOf("id_number", "cnic", "dob", "date_of_birth", "birth_date", "address", "mrz", "image", "ocr", "father",
            "holder", "full_name", "pin_", "relation", "gender", "husband")) {
      assertFalse("schema mentions $banned", lower.contains(banned))
    }
  }

  /** L5: every code PakStore or PakAuth can reject with is in the JS logger's closed list. */
  @Test
  fun everyNativeCodeIsInTheLoggerClosedList() {
    val logger = File(System.getProperty("pakdraw.repoRoot")!!, "packages/domain/src/logger.js").readText()
    val list = logger.substringAfter("const ERROR_CODES = Object.freeze([").substringBefore("]);")
    val js = Regex("'(E_[A-Z_]+)'").findAll(list).map { it.groupValues[1] }.toSet()
    val native = StoreCode.values().map { it.name } + pk.pakdraw.auth.AuthCode.values().map { it.name }
    assertEquals(emptyList<String>(), native.filterNot { it in js })
  }

  /** §9.3 review rule: promise.reject only with (code, code), never a Throwable or text. */
  @Test
  fun moduleRejectsOnlyWithTheCodeAsMessage() {
    val root = System.getProperty("pakdraw.repoRoot")!!
    val dirs = listOf("store", "auth").map { File(root, "mobile/android/app/src/main/java/pk/pakdraw/$it") }
    val calls =
        dirs.flatMap { it.listFiles()!!.toList() }
            .filter { it.name.endsWith(".kt") }
            .flatMap { f -> Regex("\\.reject\\(([^)]*)\\)").findAll(f.readText()).map { it.groupValues[1] }.toList() }
    assertTrue("PakStoreModule and PakAuthModule reject somewhere", calls.size >= 12)
    for (args in calls) assertEquals("reject($args)", "code, code", args.trim())
  }
}
