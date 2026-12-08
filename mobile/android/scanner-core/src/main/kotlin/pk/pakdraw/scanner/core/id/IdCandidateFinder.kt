package pk.pakdraw.scanner.core.id

import pk.pakdraw.scanner.core.ocr.Box
import pk.pakdraw.scanner.core.ocr.OcrBlock
import pk.pakdraw.scanner.core.text.CanonicalId
import pk.pakdraw.scanner.core.text.ScriptNormalizer

/**
 * PD-012: finds the 13-digit identity number among the numbers OCR reads on a card.
 *
 * Per block (never across blocks), digits of any script are grouped into runs separated by short
 * separators (spaces and at most one dash). A candidate is 13 digits laid out as:
 * - one run of 13 (`9999912345671`);
 * - runs 5/7/1 with both separators present (`99999-1234567-1`, `99999 1234567 1`);
 * - runs 5/8 or 12/1 when the single separator **is a dash** (`99999-12345671`).
 *
 * So a 12-digit serial is never padded to 13 with a neighbouring digit (`123456789012 3` has a
 * space-only separator at a non-ID boundary), and the 5-digit ghost number alone never matches.
 * Runs longer than 13 digits are rejected. No letter/digit substitution happens here.
 *
 * **MRZ lines are never a source** ([looksLikeMrzLine]): on a NICOP back the MRZ line 1 holds the
 * ID in its optional data. Without this rule the ID run is usually rejected only because the
 * document check digit touches it (a 14+ digit run); one OCR space there would make it a
 * candidate, and an MRZ-derived `BACK` read would then "confirm" the MRZ. MRZ digits reach the ID
 * consensus only through [IdConsensus.onMrz].
 */
object IdCandidateFinder {

  class Candidate internal constructor(
      /** Canonical `#####-#######-#`. */
      val id: String,
      val blockIndex: Int,
      /** Estimated box of the matched characters inside the block. */
      val box: Box,
      /** True when the read used non-ASCII digits or dash variants (informational). */
      val scriptFolded: Boolean,
  ) {
    override fun toString(): String = "Candidate(block=$blockIndex, value=<redacted>)"
  }

  sealed interface Result {
    /** Exactly one distinct ID. [occurrences] counts repeated reads (e.g. front and back). */
    class Found(val candidate: Candidate, val occurrences: Int) : Result {
      val id: String
        get() = candidate.id

      override fun toString(): String = "Found(occurrences=$occurrences)"
    }

    /** Two or more different IDs: no automatic choice (AC3). */
    class Ambiguous(val candidates: List<Candidate>) : Result {
      val ids: List<String>
        get() = candidates.map { it.id }.distinct()

      override fun toString(): String = "Ambiguous(count=${ids.size})"
    }

    data object None : Result
  }

  private const val MAX_SEPARATOR = 3

  fun find(blocks: List<OcrBlock>): Result {
    val all = ArrayList<Candidate>(2)
    for ((i, b) in blocks.withIndex()) collect(b.text, i, b.box, all)
    return summarize(all)
  }

  /** Convenience for plain OCR lines without geometry. */
  fun findInLines(lines: List<String>): Result = find(lines.map { OcrBlock(it, Box.ZERO) })

  fun summarize(all: List<Candidate>): Result {
    if (all.isEmpty()) return Result.None
    val distinct = all.distinctBy { it.id }
    return if (distinct.size == 1) Result.Found(all.first(), all.size)
    else Result.Ambiguous(distinct)
  }

  /** All candidates in one text, in reading order. */
  fun candidatesIn(text: String, blockIndex: Int = 0, box: Box = Box.ZERO): List<Candidate> {
    val out = ArrayList<Candidate>(1)
    collect(text, blockIndex, box, out)
    return out
  }

  /**
   * A TD1 MRZ line as OCR gives it: spaces ignored, at least [MRZ_MIN_LENGTH] characters, only
   * `A–Z`, `0–9` and `<`, and at least one `<` filler (every TD1 line 1 has one: `I<PAK…` and the
   * optional-data filler). Printed ID blocks have a dash or fewer characters and never `<`.
   * Residual risk: an MRZ line whose every `<` was misread as a letter is not caught here (the
   * MRZ locator would not find it either); its ID run is then still glued to the check digit.
   */
  fun looksLikeMrzLine(text: String): Boolean {
    var n = 0
    var filler = false
    for (c in text) {
      when {
        c == ' ' -> {}
        c == '<' -> {
          filler = true
          n++
        }
        c in 'A'..'Z' || c in '0'..'9' -> n++
        else -> return false
      }
    }
    return filler && n >= MRZ_MIN_LENGTH
  }

  /** TD1 lines are 30; the PD-027 locator tolerates 28–32. Lower bound with OCR drops. */
  private const val MRZ_MIN_LENGTH = 25

  private class Run(val start: Int, val end: Int) {
    val length: Int
      get() = end - start
  }

  /** Separator between run k-1 and run k: 0 = none/adjacent, 1 = spaces only, 2 = has a dash. */
  private fun collect(raw: String, blockIndex: Int, box: Box, out: MutableList<Candidate>) {
    if (raw.length < 13) return
    if (looksLikeMrzLine(raw)) return
    val s = ScriptNormalizer.foldDigitsAndDashes(raw)
    val folded = s != raw

    // Build chains of digit runs joined by short separators.
    var i = 0
    val runs = ArrayList<Run>(4)
    val seps = ArrayList<Int>(4) // seps[k] = separator kind before runs[k]; seps[0] unused
    fun flush() {
      if (runs.isNotEmpty()) scanChain(s, runs, seps, blockIndex, box, folded, out)
      runs.clear()
      seps.clear()
    }
    while (i < s.length) {
      val c = s[i]
      if (c in '0'..'9') {
        val start = i
        while (i < s.length && s[i] in '0'..'9') i++
        if (runs.isEmpty()) seps.add(0)
        runs.add(Run(start, i))
        // Look ahead for a separator followed by a digit.
        var j = i
        var dashes = 0
        while (j < s.length && (s[j] == ' ' || s[j] == '-') && j - i < MAX_SEPARATOR) {
          if (s[j] == '-') dashes++
          j++
        }
        val sepLen = j - i
        if (sepLen in 1..MAX_SEPARATOR && dashes <= 1 && j < s.length && s[j] in '0'..'9') {
          seps.add(if (dashes == 1) 2 else 1)
          i = j
        } else {
          flush()
        }
      } else {
        i++
      }
    }
    flush()
  }

  private fun scanChain(
      s: String,
      runs: List<Run>,
      seps: List<Int>,
      blockIndex: Int,
      box: Box,
      folded: Boolean,
      out: MutableList<Candidate>,
  ) {
    var k = 0
    while (k < runs.size) {
      val r = runs[k]
      var matchedEnd = -1 // index of the last run used
      when {
        r.length == 13 -> matchedEnd = k
        r.length == 5 && k + 2 < runs.size && runs[k + 1].length == 7 && runs[k + 2].length == 1 ->
            matchedEnd = k + 2
        r.length == 5 && k + 1 < runs.size && runs[k + 1].length == 8 && seps[k + 1] == 2 ->
            matchedEnd = k + 1
        r.length == 12 && k + 1 < runs.size && runs[k + 1].length == 1 && seps[k + 1] == 2 ->
            matchedEnd = k + 1
      }
      if (matchedEnd >= 0) {
        val digits = CharArray(13)
        var n = 0
        for (m in k..matchedEnd) for (p in runs[m].start until runs[m].end) digits[n++] = s[p]
        val start = r.start
        val end = runs[matchedEnd].end
        out.add(
            Candidate(
                id = CanonicalId.format(digits),
                blockIndex = blockIndex,
                box = box.sliceX(start, end, s.length),
                scriptFolded = folded,
            ),
        )
        digits.fill('0')
        k = matchedEnd + 1
      } else {
        k++
      }
    }
  }
}
