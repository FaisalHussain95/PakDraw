package pk.pakdraw.store

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import java.security.KeyStore
import java.security.ProviderException
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * The per-event DB key and its Keystore wrapping key `pd.<eventId>.db` (ADR-0005 §4).
 *
 * - DB key: 32 bytes from [SecureRandom], held only in a `ByteArray` that the caller zeroes.
 * - Wrapping key: Keystore AES-256-GCM, non-exportable, `setUnlockedDeviceRequired(true)` on
 *   API 28+, StrongBox when the device has it (TEE otherwise), no user-authentication
 *   requirement (registration must not prompt).
 * - Blob (`dbkey.bin`): `version(1) ‖ iv(12) ‖ ciphertext+tag(48)`, AAD binds the event id.
 *
 * Deleting the wrapping key crypto-shreds the event: every copy of `event.db`, its WAL and
 * `dbkey.bin` becomes unreadable. No alias or key byte ever leaves this class.
 */
internal class DbKeyWrapper(private val context: Context) {

  fun alias(eventId: String): String = "pd.$eventId.db"

  fun hasWrappingKey(eventId: String): Boolean = keyStore().containsAlias(alias(eventId))

  /** Creates the wrapping key and a fresh DB key; returns the blob. Zeroes the DB key. */
  fun createWrappedDbKey(eventId: String): ByteArray {
    val key = generateWrappingKey(alias(eventId))
    val dbKey = ByteArray(DB_KEY_BYTES)
    try {
      SecureRandom().nextBytes(dbKey)
      val cipher = Cipher.getInstance(TRANSFORMATION)
      cipher.init(Cipher.ENCRYPT_MODE, key)
      cipher.updateAAD(aad(eventId))
      val iv = cipher.iv
      val sealed = cipher.doFinal(dbKey)
      if (iv.size != IV_BYTES) fail(StoreCode.E_KEYSTORE)
      return byteArrayOf(BLOB_VERSION) + iv + sealed
    } finally {
      dbKey.fill(0)
    }
  }

  /** Unwraps [blob] into a new 32-byte array. The caller must zero it. */
  fun unwrap(eventId: String, blob: ByteArray): ByteArray {
    if (blob.size != 1 + IV_BYTES + DB_KEY_BYTES + TAG_BYTES || blob[0] != BLOB_VERSION) {
      fail(StoreCode.E_STORE_UNAVAILABLE)
    }
    val entry =
        try {
          keyStore().getKey(alias(eventId), null) as? SecretKey
        } catch (_: Exception) {
          fail(StoreCode.E_KEYSTORE)
        } ?: fail(StoreCode.E_STORE_UNAVAILABLE)
    val cipher = Cipher.getInstance(TRANSFORMATION)
    try {
      cipher.init(
          Cipher.DECRYPT_MODE,
          entry,
          GCMParameterSpec(TAG_BYTES * 8, blob, 1, IV_BYTES),
      )
    } catch (_: KeyPermanentlyInvalidatedException) {
      fail(StoreCode.E_KEY_INVALIDATED)
    } catch (_: Exception) {
      fail(StoreCode.E_KEYSTORE)
    }
    cipher.updateAAD(aad(eventId))
    val plain =
        try {
          cipher.doFinal(blob, 1 + IV_BYTES, DB_KEY_BYTES + TAG_BYTES)
        } catch (_: Exception) {
          fail(StoreCode.E_STORE_UNAVAILABLE)
        }
    if (plain.size != DB_KEY_BYTES) {
      plain.fill(0)
      fail(StoreCode.E_STORE_UNAVAILABLE)
    }
    return plain
  }

  /** Step 1 of crypto-shredding: delete `pd.<eventId>.db`. Idempotent. */
  fun deleteWrappingKey(eventId: String) {
    val ks = keyStore()
    if (ks.containsAlias(alias(eventId))) ks.deleteEntry(alias(eventId))
  }

  /** Step 2: every other alias of the event (`pd.<eventId>.*`). Idempotent. */
  fun deleteOtherEventAliases(eventId: String) {
    val ks = keyStore()
    val prefix = "pd.$eventId."
    for (a in ks.aliases().toList()) {
      if (a.startsWith(prefix)) ks.deleteEntry(a)
    }
  }

  /** Keystore level of `pd.<eventId>.db` is not reported here: PakEvent.checkDevice owns it. */
  private fun generateWrappingKey(alias: String): SecretKey {
    if (keyStore().containsAlias(alias)) fail(StoreCode.E_KEYSTORE)
    val strongBox =
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.P &&
            context.packageManager.hasSystemFeature(PackageManager.FEATURE_STRONGBOX_KEYSTORE)
    if (strongBox) {
      try {
        return generate(alias, strongBox = true)
      } catch (_: ProviderException) {
        // StrongBox present but refuses this key (StrongBoxUnavailableException, or the
        // ProviderException some devices throw instead, review L3): fall back to the TEE.
      }
    }
    return generate(alias, strongBox = false)
  }

  private fun generate(alias: String, strongBox: Boolean): SecretKey {
    val spec =
        KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setRandomizedEncryptionRequired(true)
            .setUserAuthenticationRequired(false)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      spec.setUnlockedDeviceRequired(true)
      if (strongBox) spec.setIsStrongBoxBacked(true)
    }
    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
    generator.init(spec.build())
    return generator.generateKey()
  }

  private fun aad(eventId: String): ByteArray = "pakdraw.dbkey.v1|$eventId".toByteArray(Charsets.US_ASCII)

  private fun keyStore(): KeyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }

  companion object {
    const val DB_KEY_BYTES = 32
    private const val IV_BYTES = 12
    private const val TAG_BYTES = 16
    private const val BLOB_VERSION: Byte = 1
    private const val ANDROID_KEYSTORE = "AndroidKeyStore"
    private const val TRANSFORMATION = "AES/GCM/NoPadding"
  }
}
