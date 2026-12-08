package pk.pakdraw.scanner

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.File

/**
 * ADR-0001 §9.3 (security review F1): no exception and no exception text escapes a
 * PakScanner method body. Failures are injected through [PakScannerOperations].
 */
class ModuleBoundaryTest {

  /** Fictitious "value" placed in exception text; it must never surface. */
  private val secret = "fictitious-secret-value"

  private class ThrowingOperations(private val error: Throwable) :
      PakScannerOperations(NoFileScannerStorage) {
    override fun info(): Info = throw error
  }

  @Test
  fun getInfoReturnsTheFixedFallbackWhenTheOperationThrows() {
    val failures =
        listOf(
            IllegalStateException(secret),
            RuntimeException(secret, IllegalArgumentException(secret)),
            OutOfMemoryError(secret),
            ScannerStorageRefusedException(),
        )
    for (error in failures) {
      val info = ThrowingOperations(error).safeInfo()
      assertSame(PakScannerOperations.FALLBACK_INFO, info)
      assertFalse(info.toString().contains(secret))
    }
  }

  @Test
  fun getInfoIsUnchangedWhenNothingFails() {
    val info = PakScannerOperations.forProduction().safeInfo()
    assertEquals(PakScannerOperations.forProduction().info(), info)
    assertTrue(info != PakScannerOperations.FALLBACK_INFO)
  }

  @Test
  fun syncReturnsTheBodyResultOrTheFallback() {
    assertEquals(1, ModuleBoundary.sync(fallback = { 2 }) { 1 })
    assertEquals(2, ModuleBoundary.sync(fallback = { 2 }) { throw IllegalStateException(secret) })
  }

  @Test
  fun whenTheFallbackFailsTooOnlyAFixedCodeEscapes() {
    try {
      ModuleBoundary.sync<Int>(fallback = { throw LinkageError(secret) }) {
        throw IllegalStateException(secret)
      }
      fail("expected ScannerBoundaryException")
    } catch (e: ScannerBoundaryException) {
      assertEquals("E_INTERNAL", e.code)
      assertEquals("E_INTERNAL", e.message)
      assertNull(e.cause)
      assertEquals(0, e.suppressed.size)
      assertEquals(0, e.stackTrace.size)
      assertFalse(e.toString().contains(secret))
    }
  }

  /**
   * ADR-0005 §2 / ADR-0004 §16 (M7): scanner code reaches the store only through
   * pk.pakdraw.refs (and Keystore helpers in pk.pakdraw.keys). It never imports
   * pk.pakdraw.store, .event, .auth or SQLCipher (net.zetetic.*), not even fully qualified.
   * scripts/check-scanner-file-io.js enforces the same in CI (SCAN-IO-IMPORT, SCAN-IO-SQLCIPHER).
   */
  @Test
  fun scannerSourcesNeverReachTheStoreOrSqlCipher() {
    val root = File(System.getProperty("pakdraw.repoRoot") ?: error("pakdraw.repoRoot not set"))
    val dirs =
        listOf(
            File(root, "mobile/android/app/src/main/java/pk/pakdraw/scanner"),
            File(root, "mobile/android/scanner-core/src/main"),
        )
    val sources = dirs.flatMap { d -> d.walkTopDown().filter { it.isFile && it.extension in setOf("kt", "java") }.toList() }
    assertTrue("scanner sources found", sources.size >= 5)
    val banned = Regex("""\b(?:pk\.pakdraw\.(?:store|event|auth)\b|net\.zetetic\b)""")
    val offenders =
        sources.filter { f ->
          f.readLines().any { line ->
            val code = line.substringBefore("//").trim()
            !code.startsWith("*") && !code.startsWith("/*") && banned.containsMatchIn(code)
          }
        }
    assertEquals(emptyList<String>(), offenders.map { it.path.substringAfter("mobile/android/") })
  }
}
