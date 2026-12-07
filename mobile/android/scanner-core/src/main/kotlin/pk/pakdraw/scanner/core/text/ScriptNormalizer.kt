package pk.pakdraw.scanner.core.text

/**
 * Shared digit and dash mapper (PD-011 / PD-013; Kotlin is the only implementation).
 *
 * - Arabic-Indic digits U+0660..U+0669 and Extended Arabic-Indic (Urdu/Persian) digits
 *   U+06F0..U+06F9 map to ASCII `0..9`.
 * - Dash variants U+2010..U+2015, U+2212, U+FE63, U+FF0D map to ASCII `-`.
 * - No letter-to-digit substitution happens here (PD-011 AC4). Positional OCR fixes live in the
 *   MRZ parser only, at documented positions, and are reported.
 */
object ScriptNormalizer {

  /** Returns the ASCII digit value 0..9 for any supported digit script, or -1. */
  fun digitValue(c: Char): Int =
      when (c) {
        in '0'..'9' -> c - '0'
        in '٠'..'٩' -> c - '٠'
        in '۰'..'۹' -> c - '۰'
        else -> -1
      }

  fun isAnyDigit(c: Char): Boolean = digitValue(c) >= 0

  fun isDashVariant(c: Char): Boolean =
      c == '-' || c in '‐'..'―' || c == '−' || c == '﹣' || c == '－'

  /** Whitespace including NBSP and narrow NBSP, which OCR engines emit. */
  fun isSpaceLike(c: Char): Boolean =
      c == ' ' || c == '\t' || c == ' ' || c == ' ' || c == ' ' || c == ' '

  /**
   * Bidi controls removed anywhere before parsing (shared vector spec,
   * packages/domain/test-vectors/README.md): U+061C, U+200E, U+200F, U+202A..U+202E,
   * U+2066..U+2069.
   */
  fun isBidiControl(c: Char): Boolean =
      c == '؜' || c == '‎' || c == '‏' || c in '‪'..'‮' ||
          c in '⁦'..'⁩'

  /** Removes bidi controls; returns [s] itself when there are none. */
  fun stripBidi(s: String): String {
    if (s.none(::isBidiControl)) return s
    val sb = StringBuilder(s.length)
    for (c in s) if (!isBidiControl(c)) sb.append(c)
    return sb.toString()
  }

  /**
   * Shared pre-processing for typed or OCR'd IDs and dates: bidi controls removed, digits folded to
   * ASCII, dash variants to `-`, spec spaces to ' ', then outer ' ' trimmed. Newlines and other
   * whitespace are kept so they are rejected as invalid characters, as the vectors require.
   */
  fun prepare(input: String): String = foldDigitsAndDashes(stripBidi(input)).trim(' ')

  /** Arabic-script letter (Urdu names). Digits are excluded. */
  fun isArabicLetter(c: Char): Boolean =
      !isAnyDigit(c) &&
          (c in '؀'..'ۿ' ||
              c in 'ݐ'..'ݿ' ||
              c in 'ﭐ'..'﷿' ||
              c in 'ﹰ'..'﻿')

  /**
   * Maps digits to ASCII and dash variants to `-`. Other characters are kept as-is. The output
   * has the same length as the input, so indexes can be mapped back to bounding-box positions.
   */
  fun foldDigitsAndDashes(s: CharSequence): String {
    val out = CharArray(s.length)
    for (i in s.indices) {
      val c = s[i]
      val d = digitValue(c)
      out[i] =
          when {
            d >= 0 -> ('0' + d)
            isDashVariant(c) -> '-'
            isSpaceLike(c) -> ' '
            else -> c
          }
    }
    return String(out)
  }
}
