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
