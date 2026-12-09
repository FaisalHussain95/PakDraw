package pk.pakdraw.store

import android.app.KeyguardManager
import android.content.Context

/**
 * Screen-lock guard (ADR-0004 §4.1 H1). Checked before every DB open and at the start of every
 * PakStore method. Since D-44 (minSdk 30) every event key has `setUnlockedDeviceRequired`, so
 * the API 24–27 software lock check of ADR-0004 §11 is gone.
 */
interface DeviceSecurity {
  fun isDeviceSecure(): Boolean
}

class KeyguardDeviceSecurity(context: Context) : DeviceSecurity {
  private val keyguard = context.getSystemService(KeyguardManager::class.java)

  override fun isDeviceSecure(): Boolean = keyguard?.isDeviceSecure == true
}

/** Throws the H1 code when the device has no secure lock screen. */
internal fun DeviceSecurity.requireUsable() {
  if (!isDeviceSecure()) fail(StoreCode.E_DEVICE_NOT_SECURE)
}

/** Wall clock in epoch ms (injectable for tests). */
fun interface StoreClock {
  fun nowMs(): Long

  companion object {
    val SYSTEM = StoreClock { System.currentTimeMillis() }
  }
}

/**
 * The PakAuth window seam (ADR-0001 A4 §11.1): PakStore consumes a one-call native
 * authorization window opened by `PakAuth.verifyPin`. JS never passes a token. Production
 * wiring (PakStoreRuntime) backs it with `pk.pakdraw.auth.AuthWindows`.
 *
 * `pins_pending` (M3) is not part of this seam: the repository reads the PIN rows of its own
 * event DB (`auth_pin`) and applies `PinPolicy`, so the gate sits next to the data it guards.
 */
fun interface StoreAuthorization {
  /** Consumes the native window of [role] for one call; false if none is open. */
  fun consumeWindow(eventId: String, role: String): Boolean
}
