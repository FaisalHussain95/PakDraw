package pk.pakdraw.store

import android.app.KeyguardManager
import android.content.Context
import android.os.Build

/**
 * Screen-lock guard (ADR-0004 §4.1 H1, §11). Checked before every DB open and at the start
 * of every PakStore method.
 */
interface DeviceSecurity {
  fun isDeviceSecure(): Boolean

  /** API 24–27 only (no `setUnlockedDeviceRequired`): the software lock check of §11. */
  fun isDeviceLocked(): Boolean
}

class KeyguardDeviceSecurity(context: Context) : DeviceSecurity {
  private val keyguard = context.getSystemService(KeyguardManager::class.java)

  override fun isDeviceSecure(): Boolean = keyguard?.isDeviceSecure == true

  override fun isDeviceLocked(): Boolean = keyguard?.isDeviceLocked != false
}

/** Throws the H1 / §11 codes when the device cannot use the event's keys right now. */
internal fun DeviceSecurity.requireUsable() {
  if (!isDeviceSecure()) fail(StoreCode.E_DEVICE_NOT_SECURE)
  if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P && isDeviceLocked()) {
    fail(StoreCode.E_DEVICE_LOCKED)
  }
}

/** Wall clock in epoch ms (injectable for tests). */
fun interface StoreClock {
  fun nowMs(): Long

  companion object {
    val SYSTEM = StoreClock { System.currentTimeMillis() }
  }
}

/**
 * The PakAuth seam (ADR-0001 A4 §11.1, §11.4) until `pk.pakdraw.auth` exists (step 4).
 * PakStore asks it whether the event's PINs are pending (M3) and consumes one-call
 * authorization windows. JS never passes a token.
 */
interface StoreAuthorization {
  fun pinsSet(eventId: String): PinsSet

  /** True on an agent in `pins_pending` (M3): every PakStore write rejects. */
  fun pinsPending(eventId: String): Boolean

  /** Consumes the native window of [role] for one call; false if none is open. */
  fun consumeWindow(eventId: String, role: String): Boolean

  data class PinsSet(val admin: Boolean, val agent: Boolean, val supervisor: Boolean)
}

/**
 * TODO(step 4, PakAuth): replace with the real verifier-backed implementation in
 * PakStoreRuntime. Until then it FAILS CLOSED (security review M2): the event counts as
 * `pins_pending`, so every PakStore write (commit, refusal, lookup counting, reset) rejects
 * with `E_PINS_PENDING`; no window can be opened (`E_AUTH_REQUIRED`); no PIN is reported set.
 * Reads still work.
 */
object NoPakAuthYet : StoreAuthorization {
  override fun pinsSet(eventId: String) = StoreAuthorization.PinsSet(false, false, false)

  override fun pinsPending(eventId: String): Boolean = true

  override fun consumeWindow(eventId: String, role: String): Boolean = false
}
