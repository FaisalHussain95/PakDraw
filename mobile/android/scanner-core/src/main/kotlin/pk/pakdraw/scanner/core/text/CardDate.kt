package pk.pakdraw.scanner.core.text

/**
 * PD-013 (single implementation, Kotlin only): card dates printed `DD.MM.YYYY` (also `-` or `/`,
 * any digit script), per the shared vector spec in packages/domain/test-vectors.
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

  /** Reason codes of the shared vector spec (packages/domain/test-vectors, `card-date`). */
  enum class Reason(val code: String) {
    EMPTY("empty"),
    INVALID_CHARACTER("invalid_character"),
    INVALID_FORMAT("invalid_format"),
    YEAR_OUT_OF_RANGE("year_out_of_range"),
    INVALID_DATE("invalid_date"),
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

    /** Input cap in UTF-16 units, checked first (shared vector spec). */
    const val MAX_INPUT_LENGTH = 32

    /**
     * Parses `D[D]<sep>M[M]<sep>YYYY`, sep one of `.`, `/` or any dash variant, the same kind
     * twice. Checks in the order fixed by packages/domain/test-vectors/README.md (`card-date`):
     * length cap, empty after bidi removal and trim, invalid character, format, year range, date.
     */
    fun parse(input: String): Result {
      if (input.length > MAX_INPUT_LENGTH) return Result.Invalid(Reason.INVALID_FORMAT)
      val s = ScriptNormalizer.prepare(input)
      if (s.isEmpty()) return Result.Invalid(Reason.EMPTY)
      for (c in s) {
        if (!(c in '0'..'9' || c == '.' || c == '/' || c == '-' || c == ' ')) {
          return Result.Invalid(Reason.INVALID_CHARACTER)
        }
      }
      // Three non-empty digit parts separated by two separators of the same kind.
      val values = IntArray(3)
      val lengths = IntArray(3)
      var part = 0
      var sep = '\u0000'
      for (c in s) {
        when (c) {
          in '0'..'9' -> {
            if (lengths[part] == 4) return Result.Invalid(Reason.INVALID_FORMAT)
            values[part] = values[part] * 10 + (c - '0')
            lengths[part]++
          }
          '.', '/', '-' -> {
            if (lengths[part] == 0 || part == 2) return Result.Invalid(Reason.INVALID_FORMAT)
            if (sep != '\u0000' && c != sep) return Result.Invalid(Reason.INVALID_FORMAT)
            sep = c
            part++
          }
          else -> return Result.Invalid(Reason.INVALID_FORMAT) // inner space
        }
      }
      if (part != 2 || lengths[0] !in 1..2 || lengths[1] !in 1..2 || lengths[2] != 4) {
        return Result.Invalid(Reason.INVALID_FORMAT)
      }
      val (d, m, y) = values
      if (y !in MIN_YEAR..MAX_YEAR) return Result.Invalid(Reason.YEAR_OUT_OF_RANGE)
      val date = ofOrNull(y, m, d) ?: return Result.Invalid(Reason.INVALID_DATE)
      return Result.Ok(date)
    }

    fun parseOrNull(input: String): CardDate? = (parse(input) as? Result.Ok)?.date
  }
}
