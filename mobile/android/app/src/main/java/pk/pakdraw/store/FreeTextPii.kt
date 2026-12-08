package pk.pakdraw.store

/**
 * Kotlin port of the PD-020 pattern set (`scripts/lib/pii-patterns.js`) for the free-text
 * columns of ADR-0005 §7 (event name, supervisor contact, later prize label): ID numbers and
 * shapes, full dates and MRZ-like runs, after digit and dash folding (M6).
 *
 * Both implementations are checked against the same vectors,
 * `scripts/lib/pii-free-text-vectors.json` (JS: scripts/__tests__, Kotlin: FreeTextPiiTest),
 * so JS and Kotlin agree on them. Differences outside the vectors are allowed only in the
 * strict direction: the JS "measure" exclusions for compact dates (`durationMs=19900703`)
 * are not ported, so Kotlin rejects those, which is right for a name or a contact.
 * The PD-010 names list is test data and is not ported; addresses are not ported either
 * (ADR-0005 §7 names IDs, shapes and full dates).
 *
 * Pure Kotlin, no I/O. Never returns or logs the matched text: only a [Kind].
 */
internal object FreeTextPii {

  enum class Kind {
    ID,
    DATE,
    MRZ,
  }

  /** The first pattern [text] matches, or null if it is clean. */
  fun findKind(text: String): Kind? {
    val folded = fold(text)
    if (ID_RES.any { it.containsMatchIn(folded) }) return Kind.ID
    if (DATE_RES.any { it.containsMatchIn(folded) }) return Kind.DATE
    if (MRZ_RES.any { it.containsMatchIn(folded) }) return Kind.MRZ
    if (hasMrzDobFragment(folded)) return Kind.MRZ
    return null
  }

  /**
   * Same folding as `normalize(text, 'strip')` in pii-patterns.js: format marks removed,
   * Arabic-Indic, Urdu and fullwidth digits to ASCII, dash variants to '-'. (`\uXXXX`
   * escape decoding is a JSON/log concern and does not apply to a stored value.)
   */
  fun fold(text: String): String {
    val out = StringBuilder(text.length)
    for (ch in text) {
      val c = ch.code
      when {
        isFormatMark(c) -> Unit
        c in 0x0660..0x0669 -> out.append('0' + (c - 0x0660))
        c in 0x06F0..0x06F9 -> out.append('0' + (c - 0x06F0))
        c in 0xFF10..0xFF19 -> out.append('0' + (c - 0xFF10))
        c in 0x2010..0x2015 || c == 0x2212 || c == 0xFE63 || c == 0xFF0D -> out.append('-')
        else -> out.append(ch)
      }
    }
    return out.toString()
  }

  // ZWNJ/ZWJ (U+200C/U+200D) shape Urdu words: also removed in "strip" mode, as in JS.
  private fun isFormatMark(c: Int): Boolean =
      c == 0x00AD ||
          c == 0x061C ||
          c in 0x200B..0x200F ||
          c in 0x202A..0x202E ||
          c in 0x2060..0x2064 ||
          c in 0x2066..0x2069 ||
          c == 0xFEFF

  private const val SEP = "[ \\t._/-]{1,3}"
  private const val PSEP = "[ \\t]?[_/-][ \\t]?"

  private val ID_RES =
      listOf(
          Regex("(?<!\\d)\\d{5}$SEP\\d{7}$SEP\\d(?!\\d)"),
          Regex("(?<!\\d)\\d{13}(?!\\d)"),
          Regex("(?<!\\d)(?:\\d{5}$PSEP\\d{8}|\\d{12}$PSEP\\d)(?!\\d)"),
      )

  private const val DAY = "(?:0?[1-9]|[12]\\d|3[01])"
  private const val MONTH = "(?:0?[1-9]|1[0-2])"
  private const val DD = "(?:0[1-9]|[12]\\d|3[01])"
  private const val MM = "(?:0[1-9]|1[0-2])"
  private const val YEAR = "(?:19|20)\\d\\d"
  private const val BIRTH_YEAR = "(?:19[2-9]\\d|200\\d|201[0-2])"
  private const val PS = "[ \\t]?[./-][ \\t]?"
  private const val AS = "(?:$PS|[ \\t])"
  private const val MON =
      "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|" +
          "sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?![a-z])\\.?"
  private const val URDU_MON =
      "(?:جنوری|فروری|مارچ|اپریل|مئی|مئ|جون|جولائی|جولائ|اگست|ستمبر|اکتوبر|نومبر|دسمبر)"
  private const val NOT_UNIT_AFTER =
      "(?!\\s?(?:ms|us|ns|s|sec|secs|b|kb|mb|gb|bytes|px|dp)(?![a-z]))"

  private val IC = setOf(RegexOption.IGNORE_CASE)

  private val DATE_RES =
      listOf(
          Regex("(?<!\\d)$DAY$PS$MONTH$PS$YEAR(?!\\d)"),
          Regex("(?<!\\d)$DD$AS$MM$AS$YEAR(?!\\d)"),
          Regex("(?<!\\d)$YEAR$PS$MONTH$PS$DAY(?!\\d)"),
          Regex("(?<!\\d)$YEAR$AS$MM$AS$DD(?!\\d)"),
          Regex("(?<!\\d|\\d[./-])$DD[./-]$MM[./-]\\d\\d(?!\\d|[./-]\\d)"),
          Regex(
              "(?<![A-Za-z0-9.])(?:$BIRTH_YEAR$MM$DD|$DD$MM$BIRTH_YEAR)" +
                  "(?=T\\d|[^A-Za-z0-9]|$)(?!\\.\\d)$NOT_UNIT_AFTER",
              IC,
          ),
          Regex(
              "(?<![a-z0-9])$DAY[ ./-]?(?<![a-z])$MON[ ,./-]*(?:$YEAR|\\d\\d)(?![a-z0-9])",
              IC,
          ),
          Regex("(?<![a-z0-9])$MON ?$DAY,? ?$YEAR(?![a-z0-9])", IC),
          Regex("(?<!\\d)$DAY[\\s.,،/-]*$URDU_MON[\\s.,،/-]*(?:$YEAR|\\d\\d)(?!\\d)"),
          Regex("$URDU_MON\\s*$DAY[\\s,،]*$YEAR(?!\\d)"),
      )

  private const val MRZ_CHARS = "A-Z0-9<"

  private val MRZ_RES =
      listOf(
          Regex("(?<![A-Za-z0-9<])(?=[$MRZ_CHARS]*<)[$MRZ_CHARS]{24,48}(?![A-Za-z0-9<])"),
          Regex(
              "(?<![A-Za-z0-9<>])(?=[$MRZ_CHARS]*<<)[$MRZ_CHARS]{24,48}(?![A-Za-z0-9<>])",
              IC,
          ),
          Regex("(?<![A-Za-z0-9<])(?:I<|ID|IP|IC|AC|P<)PAK[A-Z0-9<]{6,}", IC),
          Regex("(?<![A-Za-z0-9<])\\d{6}[0-9<][MFX<]\\d{6}[0-9<][A-Z<]{3}", IC),
      )

  private val MRZ_DOB_FRAGMENT =
      Regex("(?<![A-Za-z0-9<_-])(\\d{6})(\\d)[MFX<](?:\\d{6}[0-9<]?)?(?![A-Za-z0-9<_-])", IC)

  private fun hasMrzDobFragment(folded: String): Boolean =
      MRZ_DOB_FRAGMENT.findAll(folded).any { m ->
        val yymmdd = m.groupValues[1]
        val mm = yymmdd.substring(2, 4).toInt()
        val dd = yymmdd.substring(4, 6).toInt()
        mm in 1..12 && dd in 1..31 && checkDigit(yymmdd) == m.groupValues[2].toInt()
      }

  private fun checkDigit(digits: String): Int {
    val w = intArrayOf(7, 3, 1)
    var sum = 0
    for (i in digits.indices) sum += (digits[i] - '0') * w[i % 3]
    return sum % 10
  }
}
