package pk.pakdraw.auth

/**
 * The `K_pin` verifier function of ADR-0004 §8:
 * `verifier = HMAC-SHA256(K_pin, "PDPIN1" ‖ eventId ‖ role ‖ salt ‖ pin)`, with `K_pin` a
 * non-exportable Keystore HMAC key per event. The PIN goes in as ASCII digit bytes that the
 * caller zeroes; implementations never copy it into a String.
 */
interface PinMac {
  /** Creates `K_pin` for [eventId] if it does not exist yet. */
  fun ensureKey(eventId: String)

  fun verifier(eventId: String, role: PinRole, salt: ByteArray, pin: ByteArray): ByteArray

  companion object {
    private val DOMAIN = "PDPIN1".toByteArray(Charsets.US_ASCII)

    /**
     * Feeds the ADR-0004 §8 message to [update], part by part, so no buffer ever holds the
     * PIN next to the rest. `eventId` (22 base64url chars) and `role` are ASCII.
     */
    inline fun feed(eventId: String, role: PinRole, salt: ByteArray, pin: ByteArray, update: (ByteArray) -> Unit) {
      update(domain())
      update(eventId.toByteArray(Charsets.US_ASCII))
      update(role.wire.toByteArray(Charsets.US_ASCII))
      update(salt)
      update(pin)
    }

    fun domain(): ByteArray = DOMAIN.copyOf()
  }
}
