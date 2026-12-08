package pk.pakdraw.scanner

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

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
}
