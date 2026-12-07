package pk.pakdraw.scanner.core.front

import pk.pakdraw.scanner.core.text.ScriptNormalizer

/** English labels printed on the Smart CNIC / Smart NICOP front (docs/card-layouts.md). */
enum class FrontLabel(internal val key: String) {
  NAME("name"),
  FATHER_NAME("father name"),
  HUSBAND_NAME("husband name"),
  GENDER("gender"),
  COUNTRY_OF_STAY("country of stay"),
  IDENTITY_NUMBER("identity number"),
  DATE_OF_BIRTH("date of birth"),
  DATE_OF_ISSUE("date of issue"),
  DATE_OF_EXPIRY("date of expiry");

  /**
   * Edit budget on the normalized label (see [FrontLabels.normalize]): 1 for short labels
   * (`name`, `gender`), 2 for the others (≥ 11 characters). Chosen so that the closest two labels
   * stay ≥ 3 edits apart from each other's budget, and so that no single Latin word of 4–6 letters
   * a name or country value is likely to be gets within 1 edit of `name`/`gender` (accepted risk,
   * see [FrontLabels]).
   */
  val maxEdits: Int
    get() = if (key.length <= 6) 1 else 2
}

/**
 * Tolerant matching of OCR'd label text to [FrontLabel] (PD-016).
 *
 * Normalization: Latin letters lowercased, digits `0`→`o`, `1`/`|`→`l`, OCR ligature confusions
 * `rn`→`m` and `vv`→`w` (so `Narne` → `name`, distance 0), punctuation (`:`, `.`, `'`, `/`)
 * dropped, whitespace collapsed. Text with an Arabic-script letter or 3+ other digits is never a
 * label. Then a bounded Levenshtein distance against each label key, within
 * [FrontLabel.maxEdits]; the best label must be **unique** (a tie between two labels is no match).
 *
 * Examples: `Narne` (0 after folding), `Date of Birlh` (1), `ldentity Nurnber` (1), `HUSBAND
 * NAME:` (0), `Fathr Name` (1) match; `Dxte xf Bxrth` (3) does not.
 *
 * Accepted risk: a value block that is a single 4-letter word one edit from `name` (e.g. `Nama`)
 * would be read as a label and so never be assigned; the field then goes `missing`/`uncertain`,
 * never wrong.
 *
 * Static card text (headers, "Holder's Signature") is recognised so that it is never a value.
 */
object FrontLabels {

  class Match internal constructor(val label: FrontLabel, val edits: Int) {
    override fun toString(): String = "Match(${label.name}, edits=$edits)"
  }

  private val LABELS = FrontLabel.entries
  private val STATIC_LATIN =
      listOf("national identity card", "holders signature", "holder signature",
          "islamic republic of pakistan")

  /** Exact (after bidi strip and trim) Urdu header lines seen on the front. */
  private val STATIC_URDU = setOf("اسلامی جمہوریہ پاکستان", "قومی شناختی کارڈ")

  fun match(text: String): Match? {
    val n = normalize(text) ?: return null
    var best: FrontLabel? = null
    var bestD = Int.MAX_VALUE
    var tie = false
    for (l in LABELS) {
      val d = boundedDistance(n, l.key, l.maxEdits)
      if (d > l.maxEdits) continue
      if (d < bestD) {
        best = l
        bestD = d
        tie = false
      } else if (d == bestD) {
        tie = true
      }
    }
    if (best == null || tie) return null
    return Match(best, bestD)
  }

  /**
   * A label merged with its value in one OCR block (`Father Name Naqli Khan`, `Date of Birth
   * 15.03.1990`). The label must be the first 1–4 whole words; the rest is the value.
   *
   * Stricter than [match], so that a value starting with a label-like word is not cut: a
   * one-word label (`Name`, `Gender`) must match exactly, a longer one with at most 1 edit (the
   * PD-017 keyword budget). The longest matching prefix wins; a tie between labels is no match.
   */
  class PrefixMatch internal constructor(
      val label: FrontLabel,
      val edits: Int,
      /** Index in the text where the label ends (exclusive). */
      val labelEnd: Int,
      /** Index in the text where the value starts. */
      val valueStart: Int,
  ) {
    override fun toString(): String = "PrefixMatch(${label.name}, edits=$edits)"
  }

  fun matchPrefix(text: String): PrefixMatch? {
    if (text.length > 80) return null
    // Word ends (exclusive) and next-word starts, on plain spaces.
    val ends = IntArray(5)
    val starts = IntArray(5)
    var words = 0
    var i = 0
    while (i < text.length && ScriptNormalizer.isSpaceLike(text[i])) i++
    while (i < text.length && words < 5) {
      while (i < text.length && !ScriptNormalizer.isSpaceLike(text[i])) i++
      ends[words] = i
      while (i < text.length && ScriptNormalizer.isSpaceLike(text[i])) i++
      starts[words] = i
      words++
    }
    for (k in minOf(4, words - 1) downTo 1) {
      val valueStart = starts[k - 1]
      if (valueStart >= text.length) continue
      val n = normalize(text.substring(0, ends[k - 1])) ?: continue
      var best: FrontLabel? = null
      var bestD = Int.MAX_VALUE
      var tie = false
      for (l in LABELS) {
        val budget = if (l.key.indexOf(' ') < 0) 0 else 1
        val d = boundedDistance(n, l.key, budget)
        if (d > budget) continue
        if (d < bestD) {
          best = l
          bestD = d
          tie = false
        } else if (d == bestD) {
          tie = true
        }
      }
      if (best != null && !tie) return PrefixMatch(best, bestD, ends[k - 1], valueStart)
    }
    return null
  }

  /** Headers and other printed text that is never a field value. */
  fun isStaticText(text: String): Boolean {
    val stripped = ScriptNormalizer.stripBidi(text).trim()
    if (stripped in STATIC_URDU) return true
    val n = normalize(text) ?: return false
    return STATIC_LATIN.any { boundedDistance(n, it, 2) <= 2 }
  }

  /** Normalized Latin label text, or null when the text cannot be an English label. */
  internal fun normalize(text: String): String? {
    if (text.length > 40) return null
    val sb = StringBuilder(text.length)
    var digits = 0
    var lastSpace = true
    for (c in text) {
      when {
        ScriptNormalizer.isArabicLetter(c) -> return null
        c in 'A'..'Z' || c in 'a'..'z' -> {
          sb.append(c.lowercaseChar())
          lastSpace = false
        }
        c == '0' -> {
          sb.append('o')
          lastSpace = false
        }
        c == '1' || c == '|' -> {
          sb.append('l')
          lastSpace = false
        }
        ScriptNormalizer.isAnyDigit(c) -> if (++digits >= 3) return null
        c == ' ' || ScriptNormalizer.isSpaceLike(c) -> {
          if (!lastSpace) sb.append(' ')
          lastSpace = true
        }
        else -> {} // punctuation: dropped
      }
    }
    while (sb.isNotEmpty() && sb[sb.length - 1] == ' ') sb.setLength(sb.length - 1)
    if (sb.isEmpty()) return null
    var s = sb.toString()
    if (s.contains("rn")) s = s.replace("rn", "m")
    if (s.contains("vv")) s = s.replace("vv", "w")
    return s
  }

  /** Levenshtein distance, or `max + 1` as soon as it must exceed [max]. */
  internal fun boundedDistance(a: String, b: String, max: Int): Int {
    if (kotlin.math.abs(a.length - b.length) > max) return max + 1
    var prev = IntArray(b.length + 1) { it }
    var cur = IntArray(b.length + 1)
    for (i in 1..a.length) {
      cur[0] = i
      var rowMin = cur[0]
      val ca = a[i - 1]
      for (j in 1..b.length) {
        val cost = if (ca == b[j - 1]) 0 else 1
        val v = minOf(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
        cur[j] = v
        if (v < rowMin) rowMin = v
      }
      if (rowMin > max) return max + 1
      val t = prev
      prev = cur
      cur = t
    }
    return minOf(prev[b.length], max + 1)
  }
}
