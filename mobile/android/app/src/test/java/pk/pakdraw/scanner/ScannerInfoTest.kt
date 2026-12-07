package pk.pakdraw.scanner

import org.junit.Assert.assertTrue
import org.junit.Test
import pk.pakdraw.scanner.core.ScannerCore

/** Placeholder app-module JVM test so `testDebugUnitTest` has a target (PD-003 AC3 seed). */
class ScannerInfoTest {
  @Test
  fun moduleVersionIsSemver() {
    assertTrue(Regex("""\d+\.\d+\.\d+""").matches(ScannerCore.MODULE_VERSION))
  }
}
