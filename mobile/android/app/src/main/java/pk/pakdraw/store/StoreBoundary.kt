package pk.pakdraw.store

import java.util.concurrent.Executor
import pk.pakdraw.auth.AuthException

/**
 * ADR-0001 §9.3 for PakStore and PakAuth: nothing throws out of a method body, and a rejection carries a
 * closed code with the code itself as the fixed message. No Throwable, no exception text.
 * Pure (no React Native types), so it is JVM-tested.
 */
internal object StoreBoundary {

  /**
   * The code a failure maps to: a [StoreException]'s or [AuthException]'s own closed code, else
   * E_INTERNAL. PakAuth's module uses this boundary too (same executor, same rules).
   */
  fun codeOf(t: Throwable): String =
      when (t) {
        is StoreException -> t.code.name
        is AuthException -> t.code.name
        else -> StoreCode.E_INTERNAL.name
      }

  /**
   * Runs [parse] synchronously (argument conversion on the JS thread), then [op] on
   * [executor]. Exactly one of [resolve] / [reject] is called, with a fixed code on failure.
   * [reject] receives only the code.
   */
  inline fun <A, T> call(
      executor: Executor,
      crossinline parse: () -> A,
      crossinline op: (A) -> T,
      crossinline resolve: (T) -> Unit,
      crossinline reject: (String) -> Unit,
  ) {
    try {
      val args =
          try {
            parse()
          } catch (_: Throwable) {
            reject(StoreCode.E_INVALID_ARGUMENT.name)
            return
          }
      executor.execute {
        val result =
            try {
              op(args)
            } catch (t: Throwable) {
              safeReject(reject, codeOf(t))
              return@execute
            }
        try {
          resolve(result)
        } catch (_: Throwable) {
          safeReject(reject, StoreCode.E_INTERNAL.name)
        }
      }
    } catch (_: Throwable) {
      // Executor shut down or rejected the task.
      safeReject(reject, StoreCode.E_INTERNAL.name)
    }
  }

  inline fun safeReject(reject: (String) -> Unit, code: String) {
    try {
      reject(code)
    } catch (_: Throwable) {
      // A failing promise must not take the executor thread down.
    }
  }
}
