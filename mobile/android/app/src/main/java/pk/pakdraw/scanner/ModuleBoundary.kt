package pk.pakdraw.scanner

/**
 * ADR-0001 §9.3 (A2): nothing may throw out of a PakScanner method body, synchronous
 * bodies included, because a Kotlin exception thrown from a TurboModule method reaches
 * JS with its message, and exception text may carry values (an ID, a date, a key alias).
 */
internal object ModuleBoundary {

  /**
   * Runs a synchronous method body. Any [Throwable] is dropped (never logged, never
   * wrapped) and the fixed [fallback] result is returned instead. If building the
   * fallback fails too (for example the bridge's native map library is unavailable),
   * throws [ScannerBoundaryException]: fixed code, fixed message, no cause, no stack.
   */
  inline fun <T> sync(fallback: () -> T, body: () -> T): T =
      try {
        body()
      } catch (_: Throwable) {
        try {
          fallback()
        } catch (_: Throwable) {
          throw ScannerBoundaryException()
        }
      }
}

/**
 * Last-resort failure at the module boundary. Message is the ADR-0001 §8.4 code only;
 * no cause and no stack trace are kept, so no exception text or value can reach JS.
 */
class ScannerBoundaryException :
    RuntimeException(CODE, null, /* enableSuppression = */ false, /* writableStackTrace = */ false) {
  val code: String = CODE

  companion object {
    const val CODE = "E_INTERNAL"
  }
}
