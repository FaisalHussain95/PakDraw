package pk.pakdraw.scanner.core.text

/**
 * PD-013 (single implementation, Kotlin only): card dates printed `DD.MM.YYYY` (also `-` or `/`, any digit script).
 *
 * Held in memory only. [toString] is redacted so a date never ends up in a log by accident
 * (PD-013 AC4); use [iso] explicitly where the bridge contract needs the value.
 */
class CardDate(val year: Int, val month: Int, val day: Int) : Comparable<CardDate> {

  init {
    require(isValid(year, month, day)) { "invalid date" }
  }

  /** `YYYY-MM-DD`, the bridge format (ADR-0001 §4.2). */
  fun iso(): String =
      buildString(10) {
        append(year.toString().padStart(4, '0'))
        append('-')
        append(month.toString().padStart(2, '0'))
        append('-')
        append(day.toString().padStart(2, '0'))
      }

  override fun compareTo(other: CardDate): Int =
      compareValuesBy(this, other, CardDate::year, CardDate::month, CardDate::day)

  override fun equals(other: Any?): Boolean =
      other is CardDate && other.year == year && other.month == month && other.day == day

  override fun hashCode(): Int = (year * 13 + month) * 32 + day

  override fun toString(): String = "CardDate(<redacted>)"

  sealed interface Result {
    data class Ok(val date: CardDate) : Result

    data class Invalid(val reason: Reason) : Result
  }

  enum class Reason(val code: String) {
    FORMAT("format"),
    IMPOSSIBLE_DATE("impossible_date"),
  }

  companion object {
    const val MIN_YEAR = 1900
    const val MAX_YEAR = 2099

    fun isLeap(y: Int): Boolean = (y % 4 == 0 && y % 100 != 0) || y % 400 == 0

    fun daysInMonth(y: Int, m: Int): Int =
        when (m) {
          1, 3, 5, 7, 8, 10, 12 -> 31
          4, 6, 9, 11 -> 30
          2 -> if (isLeap(y)) 29 else 28
          else -> 0
        }

    fun isValid(y: Int, m: Int, d: Int): Boolean =
        y in MIN_YEAR..MAX_YEAR && m in 1..12 && d >= 1 && d <= daysInMonth(y, m)

    fun ofOrNull(y: Int, m: Int, d: Int): CardDate? = if (isValid(y, m, d)) CardDate(y, m, d) else null

    private fun isDateSeparator(c: Char) = c == '.' || c == '-' || c == '/'

    /**
     * Parses `DD<sep>MM<sep>YYYY` with sep in `. - /` (dash variants folded), surrounding spaces
     * trimmed. Day and month are exactly two digits, the year four.
     */
    fun parse(input: String): Result {
      val s = ScriptNormalizer.foldDigitsAndDashes(input).trim()
      if (s.length != 10 || !isDateSeparator(s[2]) || !isDateSeparator(s[5])) {
        return Result.Invalid(Reason.FORMAT)
      }
      for (k in intArrayOf(0, 1, 3, 4, 6, 7, 8, 9)) {
        if (s[k] !in '0'..'9') return Result.Invalid(Reason.FORMAT)
      }
      val d = (s[0] - '0') * 10 + (s[1] - '0')
      val m = (s[3] - '0') * 10 + (s[4] - '0')
      val y = (s[6] - '0') * 1000 + (s[7] - '0') * 100 + (s[8] - '0') * 10 + (s[9] - '0')
      val date = ofOrNull(y, m, d) ?: return Result.Invalid(Reason.IMPOSSIBLE_DATE)
      return Result.Ok(date)
    }

    fun parseOrNull(input: String): CardDate? = (parse(input) as? Result.Ok)?.date
  }
}
