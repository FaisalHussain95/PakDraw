package pk.pakdraw.auth

/**
 * The closed ADR-0001 §8.4 / A4 §11.7 codes PakAuth itself raises. Failures coming from the
 * store seam ([PinStore]) keep their own closed store code. The module boundary rejects with
 * the code name as both code and message: fixed text, no Throwable (§9.3).
 */
enum class AuthCode {
  E_INVALID_ARGUMENT,
  E_PIN_FORMAT,
  E_PIN_REUSED,
  E_PIN_LOCKED,
  E_AUTH_REQUIRED,
  E_PINS_PENDING,
  E_KEYSTORE,
  E_KEY_INVALIDATED,
  E_INTERNAL,
}

/**
 * A PakAuth failure carrying only a [code]. The message is the code itself; no cause, no stack
 * trace, so no PIN, verifier, salt or alias can travel with it (A4 §11.6).
 */
class AuthException(val code: AuthCode) :
    RuntimeException(code.name, null, /* enableSuppression = */ false, /* writableStackTrace = */ false)

internal fun authFail(code: AuthCode): Nothing = throw AuthException(code)
