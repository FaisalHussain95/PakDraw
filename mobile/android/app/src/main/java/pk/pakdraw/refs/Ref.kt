package pk.pakdraw.refs

/**
 * A validated per-event HMAC reference (ADR-0001 §4.4, ADR-0005 §7): exactly 43 chars of
 * base64url without padding that decode to 32 bytes. Checked at construction, so code that
 * holds a [Ref] never has to re-check the shape (ADR-0005 §9, M7).
 *
 * `pk.pakdraw.refs` does no I/O and has no Android dependency: the scanner may import it
 * (ADR-0004 §16, M7). [toString] never prints the value.
 */
class Ref private constructor(val value: String) {

  override fun equals(other: Any?): Boolean = other is Ref && other.value == value

  override fun hashCode(): Int = value.hashCode()

  override fun toString(): String = "Ref(43)"

  companion object {
    const val LENGTH = 43
    private const val ALPHABET =
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"

    /** Returns a [Ref], or null if [candidate] is not a canonical 32-byte base64url value. */
    fun parse(candidate: String?): Ref? = if (isValid(candidate)) Ref(candidate!!) else null

    fun isValid(candidate: String?): Boolean {
      if (candidate == null || candidate.length != LENGTH) return false
      for (c in candidate) if (ALPHABET.indexOf(c) < 0) return false
      // 43 chars carry 258 bits; 32 bytes use 256. The last char's low 2 bits must be 0,
      // so that the value decodes to exactly 32 bytes with one canonical spelling.
      return ALPHABET.indexOf(candidate[LENGTH - 1]) and 0x3 == 0
    }
  }
}
