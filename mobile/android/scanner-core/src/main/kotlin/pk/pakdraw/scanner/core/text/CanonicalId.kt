package pk.pakdraw.scanner.core.text

/**
 * PD-011: canonical 13-digit ID `#####-#######-#`. Card logic lives only in Kotlin (owner
 * decision, option A): this is the single implementation, used by the OCR parsers and, through
 * the bridge later, by manual entry ([normalize] takes the raw typed string).
 *
 * Accepted: ASCII, Arabic-Indic and Urdu digits; at the 5/7/1 boundaries only, an optional
 * separator made of spaces and at most one dash variant. No letter substitution (AC4), no
 * check-digit or semantic validation (AC5). Reasons never echo the input (AC3).
 */
object CanonicalId {

  sealed interface Result {
    data class Ok(val value: String) : Result {
      override fun toString(): String = "Ok(<redacted>)"
    }

    data class Invalid(val reason: Reason) : Result
  }

  enum class Reason(val code: String) {
    EMPTY("empty"),
    INVALID_CHARACTER("invalid_character"),
    WRONG_LENGTH("wrong_length"),
    MISPLACED_SEPARATOR("misplaced_separator"),
  }

  private const val MAX_SEPARATOR_LENGTH = 3

  val CANONICAL: Regex = Regex("""^\d{5}-\d{7}-\d$""")

  fun isCanonical(s: String): Boolean = CANONICAL.matches(s)

  fun normalize(input: String): Result {
    val s = ScriptNormalizer.foldDigitsAndDashes(input).trim()
    if (s.isEmpty()) return Result.Invalid(Reason.EMPTY)

    // Pass 1: character classes and digit count.
    var digitCount = 0
    for (c in s) {
      when {
        c in '0'..'9' -> digitCount++
        c == '-' || c == ' ' -> {}
        else -> return Result.Invalid(Reason.INVALID_CHARACTER)
      }
    }
    if (digitCount != 13) return Result.Invalid(Reason.WRONG_LENGTH)

    // Pass 2: separators only at the 5/7/1 boundaries, each at most one dash.
    val digits = CharArray(13)
    var n = 0
    var i = 0
    while (i < s.length) {
      val c = s[i]
      if (c in '0'..'9') {
        digits[n++] = c
        i++
        continue
      }
      val start = i
      var dashes = 0
      while (i < s.length && (s[i] == '-' || s[i] == ' ')) {
        if (s[i] == '-') dashes++
        i++
      }
      val runLength = i - start
      val atBoundary = n == 5 || n == 12
      if (!atBoundary || dashes > 1 || runLength > MAX_SEPARATOR_LENGTH) {
        return Result.Invalid(Reason.MISPLACED_SEPARATOR)
      }
    }
    return Result.Ok(format(digits))
  }

  /** Formats exactly 13 ASCII digits as `#####-#######-#`. */
  fun format(digits: CharArray): String {
    require(digits.size == 13)
    val sb = StringBuilder(15)
    for (k in 0 until 13) {
      if (k == 5 || k == 12) sb.append('-')
      sb.append(digits[k])
    }
    return sb.toString()
  }

  fun fromThirteenDigits(digits: String): String? {
    if (digits.length != 13 || digits.any { it !in '0'..'9' }) return null
    return format(digits.toCharArray())
  }
}
