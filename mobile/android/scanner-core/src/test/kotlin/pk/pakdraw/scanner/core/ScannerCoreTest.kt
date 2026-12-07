package pk.pakdraw.scanner.core

import kotlin.test.Test
import kotlin.test.assertTrue

class ScannerCoreTest {
  @Test
  fun moduleVersionIsSemver() {
    assertTrue(Regex("""\d+\.\d+\.\d+""").matches(ScannerCore.MODULE_VERSION))
  }
}
