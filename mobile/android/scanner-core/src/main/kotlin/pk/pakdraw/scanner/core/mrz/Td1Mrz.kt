package pk.pakdraw.scanner.core.mrz

/**
 * PD-014: ICAO 9303 part 5 TD1 MRZ (3 x 30) structural parse with 7-3-1 check digits.
 *
 * Layout (0-based):
 * - line 1: [0..1] document code, [2..4] issuing state, [5..13] document number, [14] check,
 *   [15..29] optional data 1
 * - line 2: [0..5] DOB YYMMDD, [6] check, [7] sex, [8..13] expiry YYMMDD, [14] check,
 *   [15..17] nationality, [18..28] optional data 2, [29] composite check over
 *   line1[5..29] + line2[0..6] + line2[8..14] + line2[18..28]
 * - line 3: SURNAME<<GIVEN<NAMES
 *
 * OCR digit/letter fixes are applied **only** at positions whose character class is fixed by
 * ICAO 9303 (numeric: dates and check digits; alphabetic: document code, states, sex, name), and
 * each fix is reported in [Td1Mrz.corrections] (position only, never the characters). The
 * alphanumeric document number and optional data are never altered.
 *
 * Privacy: MRZ lines and parsed values are kept in memory only. Every type here has a redacted
 * [toString]. Nothing is logged.
 */
enum class CheckStatus(val wire: String) {
  VALID("valid"),
  INVALID("invalid"),
  ABSENT("absent"),
}

enum class MrzField {
  DOCUMENT_CODE,
  ISSUING_STATE,
  DOCUMENT_NUMBER_CHECK,
  DATE_OF_BIRTH,
  SEX,
  DATE_OF_EXPIRY,
  NATIONALITY,
  COMPOSITE_CHECK,
  NAME,
}

/** A positional OCR fix: where it happened, not what the characters were. */
data class MrzCorrection(val field: MrzField, val line: Int, val position: Int)

/**
 * PD-027: a length repair made by [Td1MrzLocator] on one line (0-based [line]): how many
 * characters were inserted or deleted. Never the position or the character (AC7).
 */
data class MrzLineRepair(val line: Int, val inserted: Int, val deleted: Int)

data class Td1Checks(
    val documentNumber: CheckStatus,
    val dateOfBirth: CheckStatus,
    val dateOfExpiry: CheckStatus,
    val composite: CheckStatus,
) {
  val failing: List<String>
    get() = buildList {
      if (documentNumber == CheckStatus.INVALID) add("documentNumber")
      if (dateOfBirth == CheckStatus.INVALID) add("dateOfBirth")
      if (dateOfExpiry == CheckStatus.INVALID) add("dateOfExpiry")
      if (composite == CheckStatus.INVALID) add("composite")
    }

  /** True only when every check digit is present and correct. */
  val allValid: Boolean
    get() =
        documentNumber == CheckStatus.VALID &&
            dateOfBirth == CheckStatus.VALID &&
            dateOfExpiry == CheckStatus.VALID &&
            composite == CheckStatus.VALID
}

class Td1Mrz
internal constructor(
    /** e.g. `I`, `ID`, `AC` (filler removed). */
    val documentCode: String,
    val issuingState: String,
    /** Document number, filler removed. Not the identity number. Never crosses the bridge. */
    val documentNumber: String,
    /** Line 1 optional data (15 chars, raw with filler). Holds the 13-digit ID on Smart NICOP. */
    val optionalData1: String,
    /** Raw `YYMMDD` (may contain `<` when unknown). */
    val dateOfBirthRaw: String,
    /** `M`, `F` or `<`. */
    val sex: Char,
    val dateOfExpiryRaw: String,
    val nationality: String,
    /** Line 2 optional data (11 chars, raw). Empty when a PD-027 repair could not determine it. */
    val optionalData2: String,
    val surname: String,
    val givenNames: String,
    val checks: Td1Checks,
    val corrections: List<MrzCorrection>,
    /** PD-027 length repairs (empty when the three lines were read at 30 characters). */
    val repairs: List<MrzLineRepair> = emptyList(),
) {
  /** Overall `valid` (PD-014 AC1/AC2). */
  val valid: Boolean
    get() = checks.allValid

  fun correctedIn(field: MrzField): Boolean = corrections.any { it.field == field }

  /** True when a PD-027 length repair touched MRZ line [line] (0-based). */
  fun repairedLine(line: Int): Boolean = repairs.any { it.line == line }

  /**
   * Copy carrying PD-027 [repairs]. [optionalData2Unknown]: several repairs agreed on every field
   * but line-2 optional data (unused for the supported families), so it is returned empty.
   */
  internal fun withRepairs(r: List<MrzLineRepair>, optionalData2Unknown: Boolean): Td1Mrz =
      Td1Mrz(documentCode, issuingState, documentNumber, optionalData1, dateOfBirthRaw, sex,
          dateOfExpiryRaw, nationality, if (optionalData2Unknown) "" else optionalData2, surname,
          givenNames, checks, corrections, r)

  override fun toString(): String =
      "Td1Mrz(valid=$valid, checks=$checks, corrections=${corrections.size}, " +
          "repairs=${repairs.size}, values=<redacted>)"
}

sealed interface Td1Result {
  data class Parsed(val mrz: Td1Mrz) : Td1Result

  /** PD-014 AC3: wrong line count/length or characters outside `[A-Z0-9<]`. */
  data class InvalidStructure(val reason: String) : Td1Result

  /** PD-014 AC4: e.g. long document number overflow. Goes to review, never a wrong parse. */
  data class UnsupportedVariant(val reason: String) : Td1Result
}

object Td1MrzParser {
  const val LINE_LENGTH = 30

  // Lookup tables indexed by ASCII code (0 = no fix). Arrays, not maps: the PD-027 repair search
  // runs the fixes on every candidate.
  private val TO_DIGIT =
      CharArray(128).also { t ->
        for ((from, to) in listOf('O' to '0', 'Q' to '0', 'D' to '0', 'I' to '1', 'L' to '1',
            'Z' to '2', 'S' to '5', 'G' to '6', 'B' to '8')) t[from.code] = to
      }
  private val TO_LETTER =
      CharArray(128).also { t ->
        for ((from, to) in listOf('0' to 'O', '1' to 'I', '2' to 'Z', '5' to 'S', '6' to 'G',
            '8' to 'B')) t[from.code] = to
      }

  fun checkDigitValue(c: Char): Int =
      when (c) {
        in '0'..'9' -> c - '0'
        in 'A'..'Z' -> c - 'A' + 10
        '<' -> 0
        else -> throw IllegalArgumentException("not an MRZ character")
      }

  /** ICAO 9303 check digit, weights 7-3-1 repeating, modulo 10. */
  fun checkDigit(s: CharSequence, from: Int = 0, to: Int = s.length): Int {
    var sum = 0
    for (k in from until to) {
      val w =
          when ((k - from) % 3) {
            0 -> 7
            1 -> 3
            else -> 1
          }
      sum += checkDigitValue(s[k]) * w
    }
    return sum % 10
  }

  fun parse(lines: List<String>): Td1Result {
    if (lines.size != 3) return Td1Result.InvalidStructure("line_count")
    for (l in lines) {
      if (l.length != LINE_LENGTH) return Td1Result.InvalidStructure("line_length")
      for (c in l) {
        if (!(c in 'A'..'Z' || c in '0'..'9' || c == '<')) {
          return Td1Result.InvalidStructure("charset")
        }
      }
    }
    val l1 = lines[0].toCharArray()
    val l2 = lines[1].toCharArray()
    val l3 = lines[2].toCharArray()
    val corrections = ArrayList<MrzCorrection>(4)

    // Positions fixed by ICAO 9303 only.
    fixLine1(l1, corrections)
    fixLine2(l2, corrections)
    fixLine3(l3, corrections)

    if (l1[0] !in 'A'..'Z') return Td1Result.InvalidStructure("document_code")
    if (l1[14] == '<') return Td1Result.UnsupportedVariant("long_document_number")
    if (l1[14] !in '0'..'9' || l2[29] !in '0'..'9') {
      return Td1Result.InvalidStructure("check_digit_not_numeric")
    }
    if (l2[7] != 'M' && l2[7] != 'F' && l2[7] != '<') return Td1Result.InvalidStructure("sex")
    for (k in (0..5) + (8..13)) {
      if (l2[k] !in '0'..'9' && l2[k] != '<') return Td1Result.InvalidStructure("date_charset")
    }
    for (k in 0..29) if (l3[k] !in 'A'..'Z' && l3[k] != '<') {
      return Td1Result.InvalidStructure("name_charset")
    }

    val docCheck = checkAt(l1, 5, 14, 14)
    val dobCheck = dateCheck(l2, 0, 6)
    val expCheck = dateCheck(l2, 8, 14)
    val composite = compositeCheck(l1, l2)

    val (surname, given) = splitName(l3)
    val mrz =
        Td1Mrz(
            documentCode = String(l1, 0, 2).trimEnd('<'),
            issuingState = String(l1, 2, 3),
            documentNumber = String(l1, 5, 9).trimEnd('<'),
            optionalData1 = String(l1, 15, 15),
            dateOfBirthRaw = String(l2, 0, 6),
            sex = l2[7],
            dateOfExpiryRaw = String(l2, 8, 6),
            nationality = String(l2, 15, 3),
            optionalData2 = String(l2, 18, 11),
            surname = surname,
            givenNames = given,
            checks = Td1Checks(docCheck, dobCheck, expCheck, composite),
            corrections = corrections,
        )
    l1.fill('\u0000')
    l2.fill('\u0000')
    l3.fill('\u0000')
    return Td1Result.Parsed(mrz)
  }

  // Line-local positional fixes, shared with the PD-027 repair search (`out` null: no record).
  internal fun fixLine1(l1: CharArray, out: MutableList<MrzCorrection>?) {
    fixAlpha(l1, 0, 1, 0, MrzField.DOCUMENT_CODE, out)
    fixAlpha(l1, 2, 5, 0, MrzField.ISSUING_STATE, out)
    fixDigit(l1, 14, 15, 0, MrzField.DOCUMENT_NUMBER_CHECK, out)
  }

  internal fun fixLine2(l2: CharArray, out: MutableList<MrzCorrection>?) {
    fixDigit(l2, 0, 7, 1, MrzField.DATE_OF_BIRTH, out)
    fixAlpha(l2, 7, 8, 1, MrzField.SEX, out)
    fixDigit(l2, 8, 15, 1, MrzField.DATE_OF_EXPIRY, out)
    fixAlpha(l2, 15, 18, 1, MrzField.NATIONALITY, out)
    fixDigit(l2, 29, 30, 1, MrzField.COMPOSITE_CHECK, out)
  }

  internal fun fixLine3(l3: CharArray, out: MutableList<MrzCorrection>?) {
    fixAlpha(l3, 0, 30, 2, MrzField.NAME, out)
  }

  private fun fixDigit(
      a: CharArray,
      from: Int,
      to: Int,
      line: Int,
      field: MrzField,
      out: MutableList<MrzCorrection>?,
  ) {
    for (k in from until to) {
      val c = a[k]
      val r = if (c.code < 128) TO_DIGIT[c.code] else '\u0000'
      if (r == '\u0000') continue
      a[k] = r
      out?.add(MrzCorrection(field, line, k))
    }
  }

  private fun fixAlpha(
      a: CharArray,
      from: Int,
      to: Int,
      line: Int,
      field: MrzField,
      out: MutableList<MrzCorrection>?,
  ) {
    for (k in from until to) {
      val c = a[k]
      val r = if (c.code < 128) TO_LETTER[c.code] else '\u0000'
      if (r == '\u0000') continue
      a[k] = r
      out?.add(MrzCorrection(field, line, k))
    }
  }

  /** [checkDigit] over a char buffer, without building a String. */
  internal fun checkDigit(a: CharArray, from: Int, to: Int): Int {
    var sum = 0
    for (k in from until to) sum += checkDigitValue(a[k]) * weight(k - from)
    return sum % 10
  }

  /** ICAO 9303 weight for offset [k] in a checked string: 7, 3, 1 repeating. */
  internal fun weight(k: Int): Int =
      when (k % 3) {
        0 -> 7
        1 -> 3
        else -> 1
      }

  private fun checkAt(a: CharArray, from: Int, to: Int, checkPos: Int): CheckStatus =
      if (checkDigit(a, from, to) == a[checkPos] - '0') CheckStatus.VALID
      else CheckStatus.INVALID

  /** Unknown date (all filler + filler check) is `absent`, per ICAO 9303. */
  private fun dateCheck(a: CharArray, from: Int, checkPos: Int): CheckStatus {
    val unknown = (from until checkPos).all { a[it] == '<' }
    if (unknown && a[checkPos] == '<') return CheckStatus.ABSENT
    if (a[checkPos] !in '0'..'9') return CheckStatus.INVALID
    return checkAt(a, from, checkPos, checkPos)
  }

  private fun compositeCheck(l1: CharArray, l2: CharArray): CheckStatus {
    val sb = StringBuilder(25 + 7 + 7 + 11)
    sb.append(l1, 5, 25).append(l2, 0, 7).append(l2, 8, 7).append(l2, 18, 11)
    val ok = checkDigit(sb) == l2[29] - '0'
    sb.setLength(0)
    return if (ok) CheckStatus.VALID else CheckStatus.INVALID
  }

  private fun splitName(l3: CharArray): Pair<String, String> {
    val s = String(l3).trimEnd('<')
    val sep = s.indexOf("<<")
    val surname = if (sep < 0) s else s.substring(0, sep)
    val given = if (sep < 0) "" else s.substring(sep + 2)
    fun clean(x: String) = x.split('<').filter { it.isNotEmpty() }.joinToString(" ")
    return clean(surname) to clean(given)
  }
}
