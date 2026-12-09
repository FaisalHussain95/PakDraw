package pk.pakdraw.auth

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import pk.pakdraw.scanner.NativePakAuthSpec
import pk.pakdraw.store.PakStoreRuntime
import pk.pakdraw.store.StoreBoundary

/**
 * PakAuth TurboModule (ADR-0001 A4 §11.4; ADR-0004 §8). Spec: mobile/src/native/NativePakAuth.js
 * (codegen puts NativePakAuthSpec in the app's single codegen package).
 *
 * - Every method runs on the process-wide [PakStoreRuntime] executor (the PIN rows live in the
 *   event DB it owns); never on the UI or JS thread (A4 §11.1).
 * - PINs cross JS → native only. They are never returned, echoed, logged or put in an error;
 *   [PakAuth] turns them into digit bytes and zeroes them (A4 §11.6).
 * - Every rejection is `promise.reject(code, code)` with a closed code (§9.3), through the
 *   store's boundary; no Throwable, no exception text.
 * - On host pause (background, screen off) every window is closed (A4 §11.1).
 */
class PakAuthModule(reactContext: ReactApplicationContext) :
    NativePakAuthSpec(reactContext), LifecycleEventListener {

  private val runtime: PakStoreRuntime = PakStoreRuntime.get(reactContext)
  private val auth: PakAuth = runtime.auth
  private val executor = runtime.executor

  init {
    try {
      reactContext.addLifecycleEventListener(this)
    } catch (_: Throwable) {
      // Construction must not throw into React Native (§9.3).
    }
  }

  override fun getName(): String = NAME

  override fun setPin(eventId: String?, role: String?, pin: String?, promise: Promise) =
      StoreBoundary.call(
          executor,
          parse = { PinCall(eventId, role, pin) },
          op = { c -> auth.setPin(c.eventId, c.role, c.pin) },
          resolve = { promise.resolve(null) },
          reject = { code -> promise.reject(code, code) },
      )

  override fun verifyPin(eventId: String?, role: String?, pin: String?, promise: Promise) =
      StoreBoundary.call(
          executor,
          // The window generation is read now, on the JS thread: a background or lockSession
          // that happens while this call waits in the queue voids its window (review L1).
          parse = { PinCall(eventId, role, pin, auth.windows.generation()) },
          op = { c -> auth.verifyPin(c.eventId, c.role, c.pin, c.windowGeneration) },
          resolve = { r ->
            promise.resolve(
                Arguments.createMap().apply {
                  putBoolean("ok", r.ok)
                  putBoolean("locked", r.locked)
                  putDouble("retryAfterSec", r.retryAfterSec.toDouble())
                },
            )
          },
          reject = { code -> promise.reject(code, code) },
      )

  /** Windows close at once, on the calling thread; the event check runs on the executor. */
  override fun lockSession(eventId: String?, promise: Promise) {
    try {
      auth.windows.closeAll()
    } catch (_: Throwable) {
      // Cannot fail in practice; the executor call below closes them again.
    }
    StoreBoundary.call(
        executor,
        parse = { eventId },
        op = { id -> auth.lockSession(id) },
        resolve = { promise.resolve(null) },
        reject = { code -> promise.reject(code, code) },
    )
  }

  override fun onHostResume() = runtime.onForeground()

  override fun onHostPause() = runtime.onBackground()

  override fun onHostDestroy() = runtime.onBackground()

  override fun invalidate() {
    try {
      reactApplicationContext.removeLifecycleEventListener(this)
      auth.windows.closeAll()
    } catch (_: Throwable) {
      // Nothing may escape (§9.3). The shared executor is never shut down.
    }
    super.invalidate()
  }

  /** Arguments as received. [toString] is redacted: the PIN must never reach a log. */
  private class PinCall(
      val eventId: String?,
      val role: String?,
      val pin: String?,
      val windowGeneration: Long? = null,
  ) {
    override fun toString(): String = "PinCall(redacted)"
  }

  companion object {
    const val NAME = NativePakAuthSpec.NAME
  }
}
