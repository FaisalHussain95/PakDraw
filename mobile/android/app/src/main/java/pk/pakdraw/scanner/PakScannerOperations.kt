package pk.pakdraw.scanner

import pk.pakdraw.scanner.core.ScannerCore

/**
 * Bridge-free logic behind every [PakScannerModule] method, so that JVM unit tests can
 * run the module's operations without a React context or native libraries.
 *
 * The [storage] seam is the only way this module may reach the file system (PD-003 AC4).
 * No operation uses it today; tests assert it stays that way.
 *
 * `open` only so that tests can inject failures (ADR-0001 §9.3 boundary tests).
 */
open class PakScannerOperations(internal val storage: ScannerStorage) {

  /** `getInfo()` payload (ADR-0001: `{ moduleVersion, newArch }` and nothing else). */
  data class Info(val moduleVersion: String, val newArch: Boolean)

  open fun info(): Info = Info(moduleVersion = ScannerCore.MODULE_VERSION, newArch = true)

  /** `getInfo()` result when [info] fails: the spec shape is fixed and `getInfo()` does
   * not throw (ADR-0001 §8.4), so failure is a fixed, recognizable version. */
  fun safeInfo(): Info = ModuleBoundary.sync(fallback = { FALLBACK_INFO }) { info() }

  companion object {
    /** Sentinel `moduleVersion` that never matches a real release. */
    val FALLBACK_INFO = Info(moduleVersion = "0.0.0", newArch = true)

    /** What the TurboModule uses: storage that refuses every file. */
    fun forProduction(): PakScannerOperations = PakScannerOperations(NoFileScannerStorage)
  }
}
