package pk.pakdraw.auth

import android.content.ContentResolver
import android.content.Context
import android.content.pm.PackageManager
import android.os.SystemClock
import android.provider.Settings
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import java.security.KeyStore
import java.security.ProviderException
import javax.crypto.KeyGenerator
import javax.crypto.Mac
import javax.crypto.SecretKey

/** [AuthClock] on the device: `elapsedRealtime` and `Settings.Global.BOOT_COUNT`. */
class AndroidAuthClock(context: Context) : AuthClock {
  private val resolver: ContentResolver = context.applicationContext.contentResolver

  override fun elapsedMs(): Long = SystemClock.elapsedRealtime()

  override fun bootCount(): Int =
      try {
        Settings.Global.getInt(resolver, Settings.Global.BOOT_COUNT, -1)
      } catch (_: Throwable) {
        -1
      }
}

/**
 * `K_pin` (ADR-0004 §4, §8): a Keystore HMAC-SHA256 key per event, alias `pd.<eventId>.pin`,
 * non-exportable, `setUnlockedDeviceRequired(true)` (always, minSdk 30, D-44), StrongBox preferred (TEE if
 * StrongBox is absent or refuses the key), no user-authentication requirement (the PIN is the
 * gate, not the device credential).
 *
 * The alias shares the `pd.<eventId>.` prefix, so PakStore's crypto-shredding (ADR-0005 §4,
 * `deleteOtherEventAliases`) deletes it with the event. No alias or key byte leaves this class.
 */
class KeystorePinMac(private val context: Context) : PinMac {

  private fun alias(eventId: String) = "pd.$eventId.pin"

  override fun ensureKey(eventId: String) {
    try {
      if (keyStore().containsAlias(alias(eventId))) return
      val strongBox = context.packageManager.hasSystemFeature(PackageManager.FEATURE_STRONGBOX_KEYSTORE)
      if (strongBox) {
        try {
          generate(alias(eventId), strongBox = true)
          return
        } catch (_: ProviderException) {
          // StrongBox refused this key (StrongBoxUnavailableException or a vendor
          // ProviderException): fall back to the TEE, as for the DB wrapping key.
        }
      }
      generate(alias(eventId), strongBox = false)
    } catch (a: AuthException) {
      throw a
    } catch (_: Throwable) {
      authFail(AuthCode.E_KEYSTORE)
    }
  }

  override fun verifier(eventId: String, role: PinRole, salt: ByteArray, pin: ByteArray): ByteArray {
    val key =
        try {
          keyStore().getKey(alias(eventId), null) as? SecretKey
        } catch (_: Throwable) {
          authFail(AuthCode.E_KEYSTORE)
        } ?: authFail(AuthCode.E_KEYSTORE)
    val mac =
        try {
          Mac.getInstance(ALGORITHM).apply { init(key) }
        } catch (_: KeyPermanentlyInvalidatedException) {
          authFail(AuthCode.E_KEY_INVALIDATED)
        } catch (_: Throwable) {
          authFail(AuthCode.E_KEYSTORE)
        }
    return try {
      PinMac.feed(eventId, role, salt, pin) { part -> mac.update(part) }
      mac.doFinal()
    } catch (_: Throwable) {
      authFail(AuthCode.E_KEYSTORE)
    }
  }

  private fun generate(alias: String, strongBox: Boolean): SecretKey {
    val spec =
        KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_VERIFY)
            .setDigests(KeyProperties.DIGEST_SHA256)
            .setKeySize(256)
            .setUserAuthenticationRequired(false)
            .setUnlockedDeviceRequired(true) // minSdk 30 (D-44): always
    if (strongBox) spec.setIsStrongBoxBacked(true)
    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_HMAC_SHA256, ANDROID_KEYSTORE)
    generator.init(spec.build())
    return generator.generateKey()
  }

  private fun keyStore(): KeyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }

  private companion object {
    const val ANDROID_KEYSTORE = "AndroidKeyStore"
    const val ALGORITHM = "HmacSHA256"
  }
}
