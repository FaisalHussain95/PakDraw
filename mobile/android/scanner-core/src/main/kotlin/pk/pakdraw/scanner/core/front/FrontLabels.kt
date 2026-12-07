package pk.pakdraw.scanner.core.front

import pk.pakdraw.scanner.core.text.ScriptNormalizer

/** English labels printed on the Smart CNIC / Smart NICOP front (docs/card-layouts.md). */
enum class FrontLabel(
    internal val key: String,
    /**
     * PD-017: the relation keyword (`father` / `husband`) whose edits are bounded separately by
     * [FrontLabels.MAX_KEYWORD_EDITS]; null for other labels.
     */
    internal val keyword: String? = null,
) {
  NAME("name"),
  FATHER_NAME("father name", "father"),
  HUSBAND_NAME("husband name", "husband"),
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
 * **Relation labels (PD-017).** `Father Name` / `Husband Name` decide `relationType`, so they are
 * matched by structure, not only by whole-label distance: the text must split into a keyword
 * part within [MAX_KEYWORD_EDITS] (1) of `father` / `husband` and a trailing `name` part within
 * 1 edit, the space between them optional, and the whole label must stay within
 * [FrontLabel.maxEdits]. So `Fthr Name` (2 edits, both on the keyword) is no longer a label,
 * while `Fathr Nme` (1 + 1) still is. Consequences, by design:
 * - `Mother Name` is 2 keyword edits from `father` (m→f, o→a): never a relation label.
 * - `Fathers Name` / `Father's Name` (apostrophe dropped) and `Husbands Name` are 1 keyword edit
 *   away and are accepted as father / husband: the plural/possessive is a legacy wording of the
 *   same label, and it can only map to its own keyword, never to the other one.
 * - The two keywords are 7 edits apart, so no string is within 1 edit of both: an OCR edit can
 *   turn a relation label into no label, never into the other relation (exhaustively tested).
 * - A block carrying both keywords (`Father/Husband Name`) matches neither.
 * - A keyword alone (`Father` without `Name`) is not a relation label.
 *
 * Accepted risk: a value block that is a single 4-letter word one edit from `name` (e.g. `Nama`)
 * would be read as a label and so never be assigned; the field then goes `missing`/`uncertain`,
 * never wrong.
 *
 * Static card text (headers, "Holder's Signature") is recognised so that it is never a value.
 */
object FrontLabels {

  /** Max edits on the relation keyword (`father` / `husband`), PD-017 AC1. */
  const val MAX_KEYWORD_EDITS = 1

  /** Max edits on the `name` word of a relation label. */
  private const val MAX_NAME_WORD_EDITS = 1

  class Match internal constructor(
      val label: FrontLabel,
      /** Edits on the whole normalized label. */
      val edits: Int,
      /** Edits on the relation keyword (≤ [MAX_KEYWORD_EDITS]); 0 for other labels. */
      val keywordEdits: Int = 0,
  ) {
    override fun toString(): String = "Match(${label.name}, edits=$edits, keywordEdits=$keywordEdits)"
  }

  private val LABELS = FrontLabel.entries
  private val STATIC_LATIN =
      listOf("national identity card", "holders signature", "holder signature",
          "islamic republic of pakistan")

  /** Exact (after bidi strip and trim) Urdu header lines seen on the front. */
  private val STATIC_URDU = setOf("اسلامی جمہوریہ پاکستان", "قومی شناختی کارڈ")

  fun match(text: String): Match? {
    val n = normalize(text) ?: return null
    val raw = unfolded(text, n)
    var best: FrontLabel? = null
    var bestD = Int.MAX_VALUE
    var bestK = 0
    var tie = false
    for (l in LABELS) {
      var d = boundedDistance(n, l.key, l.maxEdits)
      var k = 0
      if (l.keyword != null) {
        k = keywordEdits(n, l.keyword)
        if (raw != null) {
          d = minOf(d, boundedDistance(raw, l.key, l.maxEdits))
          k = minOf(k, keywordEdits(raw, l.keyword))
        }
        if (k > MAX_KEYWORD_EDITS) continue
      }
      if (d > l.maxEdits) continue
      if (d < bestD) {
        best = l
        bestD = d
        bestK = k
        tie = false
      } else if (d == bestD) {
        tie = true
      }
    }
    if (best == null || tie) return null
    return Match(best, bestD, bestK)
  }

  /**
   * Edits on [keyword] for the best split of the normalized text [n] into `keyword-part` +
   * optional space + `name-part`, where the name part (3–5 letters, no space) is within
   * [MAX_NAME_WORD_EDITS] of `name`. Returns [MAX_KEYWORD_EDITS] + 1 when no split fits.
   */
  internal fun keywordEdits(n: String, keyword: String): Int {
    val none = MAX_KEYWORD_EDITS + 1
    var best = none
    val nameLen = NAME_WORD.length
    for (tail in nameLen - MAX_NAME_WORD_EDITS..nameLen + MAX_NAME_WORD_EDITS) {
      val cut = n.length - tail
      if (cut <= 0) continue
      // The name part is one word: it may not start inside a space run or hold a space.
      var spaceInTail = false
      for (i in cut until n.length) if (n[i] == ' ') spaceInTail = true
      if (spaceInTail) continue
      if (boundedDistance(n, cut, n.length, NAME_WORD, MAX_NAME_WORD_EDITS) > MAX_NAME_WORD_EDITS) continue
      var headEnd = cut
      if (headEnd > 0 && n[headEnd - 1] == ' ') headEnd-- // normalize() collapsed spaces to one
      if (headEnd == 0) continue
      val k = boundedDistance(n, 0, headEnd, keyword, MAX_KEYWORD_EDITS)
      if (k < best) best = k
    }
    return best
  }

  private const val NAME_WORD = "name"

  /**
   * A label merged with its value in one OCR block (`Father Name Naqli Khan`, `Date of Birth
   * 15.03.1990`). The label must be the first 1–4 whole words; the rest is the value.
   *
   * Stricter than [match], so that a value starting with a label-like word is not cut: a
   * one-word label (`Name`, `Gender`) must match exactly, a longer one with at most 1 edit on the
   * whole label; a relation label must also pass the [match] keyword rule (≤ 1 edit on `father` /
   * `husband`, PD-017). The longest matching prefix wins; a tie between labels is no match.
   */
  class PrefixMatch internal constructor(
      val label: FrontLabel,
      val edits: Int,
      /** Edits on the relation keyword; 0 for other labels. */
      val keywordEdits: Int,
      /** Index in the text where the label ends (exclusive). */
      val labelEnd: Int,
      /** Index in the text where the value starts. */
      val valueStart: Int,
  ) {
    override fun toString(): String =
        "PrefixMatch(${label.name}, edits=$edits, keywordEdits=$keywordEdits)"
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
      val prefix = text.substring(0, ends[k - 1])
      val n = normalize(prefix) ?: continue
      val raw = unfolded(prefix, n)
      var best: FrontLabel? = null
      var bestD = Int.MAX_VALUE
      var bestK = 0
      var tie = false
      for (l in LABELS) {
        val budget = if (l.key.indexOf(' ') < 0) 0 else 1
        var d = boundedDistance(n, l.key, budget)
        // Same keyword rule as [match] (PD-017): ≤ 1 edit on `father` / `husband`.
        var kw = 0
        if (l.keyword != null) {
          kw = keywordEdits(n, l.keyword)
          if (raw != null) {
            d = minOf(d, boundedDistance(raw, l.key, budget))
            kw = minOf(kw, keywordEdits(raw, l.keyword))
          }
          if (kw > MAX_KEYWORD_EDITS) continue
        }
        if (d > budget) continue
        if (d < bestD) {
          best = l
          bestD = d
          bestK = kw
          tie = false
        } else if (d == bestD) {
          tie = true
        }
      }
      if (best != null && !tie) return PrefixMatch(best, bestD, bestK, ends[k - 1], valueStart)
    }
    return null
  }

  /**
   * Text within the whole-label budget of `Father Name` / `Husband Name` that the keyword rule
   * rejects (e.g. `Fthr Name`, `Mother Name`). It is not a relation label (sets no type) but it
   * is label text, so it is never a value either. This is exactly what PD-016 read as a relation
   * label and PD-017 no longer does: no value PD-016 could read is lost.
   */
  fun isRejectedRelationLabel(text: String): Boolean {
    val n = normalize(text) ?: return false
    val raw = unfolded(text, n)
    for (l in RELATION_LABELS) {
      val near =
          boundedDistance(n, l.key, l.maxEdits) <= l.maxEdits ||
              (raw != null && boundedDistance(raw, l.key, l.maxEdits) <= l.maxEdits)
      if (!near) continue
      val k = minOf(keywordEdits(n, l.keyword!!), raw?.let { keywordEdits(it, l.keyword) } ?: Int.MAX_VALUE)
      if (k > MAX_KEYWORD_EDITS) return true
    }
    return false
  }

  private val RELATION_LABELS = LABELS.filter { it.keyword != null }

  /**
   * A relation keyword alone (`Father`, `HUSBAND:`), exact after normalization: the first half of
   * a label split into two OCR blocks. Never a value; exact only, so a name such as `Fakher` (1
   * edit) is not caught.
   */
  fun isLoneRelationKeyword(text: String): Boolean {
    val n = normalize(text) ?: return false
    val raw = unfolded(text, n)
    for (l in RELATION_LABELS) if (n == l.keyword || raw == l.keyword) return true
    return false
  }

  /**
   * The first 2 or 3 words of [text] are a rejected relation label ([isRejectedRelationLabel]),
   * with more text after them: `Fthr Name Naqli Khan`, `Mother Name Naqli Khan`. The block is
   * relation-label text with a value glued on; the parser never uses any of it as a value.
   */
  fun hasRejectedRelationLabelPrefix(text: String): Boolean {
    if (text.length > 80) return false
    var words = 0
    var i = 0
    while (i < text.length && ScriptNormalizer.isSpaceLike(text[i])) i++
    while (i < text.length && words < 3) {
      while (i < text.length && !ScriptNormalizer.isSpaceLike(text[i])) i++
      val end = i
      while (i < text.length && ScriptNormalizer.isSpaceLike(text[i])) i++
      words++
      if (words >= 2 && i < text.length && isRejectedRelationLabel(text.substring(0, end))) return true
    }
    return false
  }

  /**
   * Relation-label text that is not an accepted relation label: a rejected label, alone or as a
   * prefix, or a lone keyword. PD-017 review: never a value, and inside the relation region it
   * makes `relationType` unknown.
   */
  fun isRelationLabelNoise(text: String): Boolean =
      isRejectedRelationLabel(text) || hasRejectedRelationLabelPrefix(text) ||
          isLoneRelationKeyword(text)

  /**
   * [text] is or starts with relation-label text (accepted, rejected or a lone keyword). Used on
   * the value part of a merged `label value` block: `Husband Name Father Name` holds two labels.
   */
  fun startsWithRelationLabel(text: String): Boolean {
    if (match(text)?.label?.keyword != null) return true
    if (matchPrefix(text)?.label?.keyword != null) return true
    if (isRelationLabelNoise(text)) return true
    val trimmed = text.trimStart()
    var end = 0
    while (end < trimmed.length && !ScriptNormalizer.isSpaceLike(trimmed[end])) end++
    return end < trimmed.length && isLoneRelationKeyword(trimmed.substring(0, end))
  }

  /** Headers and other printed text that is never a field value. */
  fun isStaticText(text: String): Boolean {
    val stripped = ScriptNormalizer.stripBidi(text).trim()
    if (stripped in STATIC_URDU) return true
    val n = normalize(text) ?: return false
    return STATIC_LATIN.any { boundedDistance(n, it, 2) <= 2 }
  }

  /**
   * Relation labels only: the normalized text without the `rn`→`m` / `vv`→`w` folds, or null
   * when [folded] has no fold. The fold helps `Narne` but would turn `FatherName` into
   * `fathemame` and `Husbrnd` into `husbmd`, so relation labels take the better of the two.
   */
  private fun unfolded(text: String, folded: String): String? {
    if (folded.length == text.length) return null // cheap pre-check: nothing removed at all
    val raw = normalize(text, fold = false) ?: return null
    return if (raw == folded) null else raw
  }

  /** Normalized Latin label text, or null when the text cannot be an English label. */
  internal fun normalize(text: String, fold: Boolean = true): String? {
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
    if (!fold) return s
    if (s.contains("rn")) s = s.replace("rn", "m")
    if (s.contains("vv")) s = s.replace("vv", "w")
    return s
  }

  /** Levenshtein distance, or `max + 1` as soon as it must exceed [max]. */
  internal fun boundedDistance(a: String, b: String, max: Int): Int =
      boundedDistance(a, 0, a.length, b, max)

  /** [boundedDistance] on `a[from, to)` without a substring copy. */
  internal fun boundedDistance(a: String, from: Int, to: Int, b: String, max: Int): Int {
    val aLen = to - from
    if (kotlin.math.abs(aLen - b.length) > max) return max + 1
    var prev = IntArray(b.length + 1) { it }
    var cur = IntArray(b.length + 1)
    for (i in 1..aLen) {
      cur[0] = i
      var rowMin = cur[0]
      val ca = a[from + i - 1]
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
