package pk.pakdraw.store

/**
 * The closed ADR-0001 §8.4 / A4 §11.7 codes PakStore may reject with. The module boundary
 * rejects with the code name as both code and message: fixed text, no Throwable (§9.3).
 */
enum class StoreCode {
  E_INVALID_ARGUMENT,
  E_DEVICE_NOT_SECURE,
  E_DEVICE_LOCKED,
  E_EVENT_NOT_FOUND,
  E_EVENT_EXISTS,
  E_STORE_INVALID_VALUE,
  E_STORE_DUPLICATE,
  E_STORE_UNAVAILABLE,
  E_REF_NOT_ISSUED,
  E_KEY_INVALIDATED,
  E_KEYSTORE,
  E_AUTH_REQUIRED,
  E_PINS_PENDING,
  E_INTERNAL,
}

/**
 * A store failure carrying only a [code]. The message is the code itself; there is no cause
 * and no stack trace, so no value, path, alias or SQL can travel with it.
 */
class StoreException(val code: StoreCode) :
    RuntimeException(code.name, null, /* enableSuppression = */ false, /* writableStackTrace = */ false)

internal fun fail(code: StoreCode): Nothing = throw StoreException(code)
