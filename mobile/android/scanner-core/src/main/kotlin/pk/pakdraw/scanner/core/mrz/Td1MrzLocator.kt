package pk.pakdraw.scanner.core.mrz

/** Locator outcome for the bench (`mrzStatus`, PD-030) and the review flow. */
enum class MrzLocateStatus(val wire: String) {
  /** Three 30-character lines: the PD-014 parse, unchanged (PD-027 AC5). */
  LOCATED("located"),
  /** Exactly one length repair passes every check digit (PD-027 AC2). */
  REPAIRED("repaired"),
  /** More than one passing repair with different field values: review, nothing confirmed (AC4). */
  AMBIGUOUS_REPAIR("ambiguous_repair"),
  NOT_LOCATED("not_located"),
}

enum class MrzNotLocatedReason(val wire: String) {
  /** No 3 consecutive lines of 28–32 MRZ characters. */
  NO_CANDIDATE_LINES("no_candidate_lines"),
  /** Candidate lines found, but no repair passes every check digit (AC3). */
  NO_VALID_REPAIR("no_valid_repair"),
  /** The candidate budget ran out before the result was proven. Never a guess. */
  BUDGET_EXHAUSTED("budget_exhausted"),
}

/**
 * Result of [Td1MrzLocator.locate]. Carries no line, position or character (PD-027 AC7): only the
 * status, the parse when there is exactly one reading, and [candidatesTried] as an integer.
 */
sealed interface Td1Locate {
  val status: MrzLocateStatus

  /** Number of repaired line variants evaluated (PD-030 `mrzRepairCandidates`). */
  val candidatesTried: Int

  /** PD-014 path: [result] is exactly what [Td1MrzParser.parse] returns for the three lines. */
  class Exact(val result: Td1Result) : Td1Locate {
    override val status = MrzLocateStatus.LOCATED
    override val candidatesTried = 0

    override fun toString(): String = "Exact(result=$result)"
  }

  /** The unique reading. [mrz] is valid (every check digit) and lists its line repairs. */
  class Repaired(val mrz: Td1Mrz, override val candidatesTried: Int) : Td1Locate {
    override val status = MrzLocateStatus.REPAIRED

    override fun toString(): String = "Repaired(mrz=$mrz, candidatesTried=$candidatesTried)"
  }

  /**
   * Review, nothing confirmed. [insufficientEvidence]: exactly one repair passed, but its
   * alternatives were so weakly constrained that one of them could have passed by luck on a read
   * with a further error ([Td1MrzLocator.DEFAULT_MAX_EXPECTED_LUCKY_PASSES]).
   */
  data class AmbiguousRepair(
      override val candidatesTried: Int,
      val insufficientEvidence: Boolean = false,
  ) : Td1Locate {
    override val status = MrzLocateStatus.AMBIGUOUS_REPAIR
  }

  data class NotLocated(val reason: MrzNotLocatedReason, override val candidatesTried: Int) :
      Td1Locate {
    override val status = MrzLocateStatus.NOT_LOCATED
  }
}

/**
 * Finds a TD1 triplet among OCR text lines (uppercased, spaces removed, `«` read as `<`).
 *
 * PD-027: lines of 28–32 characters are candidates. A line that is not 30 characters is repaired
 * with exactly |length − 30| single-character deletes (too long) or inserts (too short). A repaired
 * triplet is kept only if every check digit (document number, DOB, expiry, composite) is valid.
 *
 * Safety argument: a candidate is kept only if the PD-014 parse would mark it all-valid and it
 * follows ICAO 9303 rules the true MRZ always satisfies: document code `A|C|I`, letters or `<` in
 * the document code, issuing state and nationality, dates as `YYMMDD`, `YYMM<<`, `YY<<<<` or
 * `<<<<<<`, sex `M|F|<`, and the name-line grammar on an edited line 3. No other preference. So when the read has only the assumed length errors,
 * the true reading is among the candidates, and a unique survivor is the true reading. Several
 * survivors give [Td1Locate.AmbiguousRepair]; we never pick one. Readings are compared on every
 * parsed field except line-2 optional data, which no supported family uses (`docs/card-layouts.md`)
 * and which the composite check cannot pin down in a filler run (`<`, `0`, `A`, `K`, `U` all weigh 0
 * mod 10); when only that field differs it is returned empty.
 *
 * A unique passing repair is accepted only if it is significant: when its alternatives are so
 * weakly constrained that one of them could have passed by luck on a read with one more error
 * (expected count E > [DEFAULT_MAX_EXPECTED_LUCKY_PASSES]), the result is
 * [Td1Locate.AmbiguousRepair] with `insufficientEvidence`. Without this gate, 1 in 18 reads with a
 * length error plus one substitution yielded a wrong MRZ on the synthetic sweep.
 *
 * Work bound: [DEFAULT_MAX_REPAIR_CANDIDATES] line variants (each a 30-char copy, fix and check
 * scan, no per-candidate allocation except for the few survivors and the significance pass). Any
 * triplet with at most one insert or up to two deletes per line needs at most
 * [SINGLE_EDIT_WORST_CASE] = 4134 (search + significance pass) and is always decided exactly. Two
 * inserts on one line (28 chars) can need ~5·10^5; those end ambiguous as soon as two readings are
 * found, or [MrzNotLocatedReason.BUDGET_EXHAUSTED] otherwise.
 *
 * Privacy: lines and candidates stay in memory; candidate buffers are zeroed after the search.
 * Nothing is logged.
 */
object Td1MrzLocator {
  const val MIN_LINE_LENGTH = 28
  const val MAX_LINE_LENGTH = 32
  const val DEFAULT_MAX_REPAIR_CANDIDATES = 8192

  /**
   * Significance gate T on E, the expected number of alternatives passing by luck (see
   * [Td1RepairSearch]). Measured on the synthetic sweep (3 fixtures, one length error plus one
   * check-detectable substitution in lines 1–2, 18 360 reads): no gate → 1 024 wrong MRZs accepted;
   * T = 0.05 → 25; T = 0.02 and 0.01 → 0. Single stray character: 307 of 1 116 repaired at 0.01
   * (544 without the gate; the rest go to review). A dropped character is never repaired at T ≤ 0.2.
   */
  const val DEFAULT_MAX_EXPECTED_LUCKY_PASSES = 0.01

  /**
   * One insert per line, alphabet sizes summed over the 30 slots. Line 1: 3 + 27·4 + 37·9 + 10 +
   * 37·15 = 1009; line 2: 11·12 + 10·3 + 3 + 27·3 + 37·11 = 653; line 3: 27·30 = 810. Two deletes
   * cost C(32, 2) = 496 per line, one delete ≤ 31. The significance pass walks lines 1 and 2 once
   * more: + 1009 + 653.
   */
  const val SINGLE_EDIT_WORST_CASE = 1009 + 653 + 810 + 1009 + 653

  private fun clean(line: String): String {
    val sb = StringBuilder(line.length)
    for (c in line) {
      when {
        c == ' ' || c == '\u00A0' -> {}
        c == '\u00AB' || c == '\u2039' || c == '\uFF1C' -> sb.append('<')
        else -> sb.append(c.uppercaseChar())
      }
    }
    return sb.toString()
  }

  private fun mrzCharsetWithFiller(s: String): Boolean =
      s.all { it in 'A'..'Z' || it in '0'..'9' || it == '<' } && s.any { it == '<' }

  private fun looksLikeMrz(s: String): Boolean =
      s.length == Td1MrzParser.LINE_LENGTH && mrzCharsetWithFiller(s)

  private fun looksLikeMrzCandidate(s: String): Boolean =
      s.length in MIN_LINE_LENGTH..MAX_LINE_LENGTH && mrzCharsetWithFiller(s)

  private fun exactWindow(cleaned: List<String>): List<String>? {
    for (i in 0..cleaned.size - 3) {
      val a = cleaned[i]
      if (a.isEmpty() || a[0] !in "ACI") continue
      if (looksLikeMrz(a) && looksLikeMrz(cleaned[i + 1]) && looksLikeMrz(cleaned[i + 2])) {
        return listOf(a, cleaned[i + 1], cleaned[i + 2])
      }
    }
    return null
  }

  /** PD-014 behaviour: the first 3 consecutive 30-char MRZ lines, line 1 starting with A, C or I. */
  fun find(ocrLines: List<String>): List<String>? = exactWindow(ocrLines.map(::clean))

  /**
   * PD-027: exact triplet first (PD-014 result, no repair tried), then repairs on windows of 28–32
   * character lines, in reading order. The first window with at least one passing repair decides.
   */
  fun locate(
      ocrLines: List<String>,
      maxCandidates: Int = DEFAULT_MAX_REPAIR_CANDIDATES,
      maxExpectedLuckyPasses: Double = DEFAULT_MAX_EXPECTED_LUCKY_PASSES,
  ): Td1Locate {
    require(maxCandidates >= 1)
    require(maxExpectedLuckyPasses >= 0.0)
    val cleaned = ocrLines.map(::clean)
    exactWindow(cleaned)?.let { return Td1Locate.Exact(Td1MrzParser.parse(it)) }

    val search = Td1RepairSearch(maxCandidates, maxExpectedLuckyPasses)
    var anyWindow = false
    try {
      for (i in 0..cleaned.size - 3) {
        val a = cleaned[i]
        val b = cleaned[i + 1]
        val c = cleaned[i + 2]
        if (!looksLikeMrzCandidate(a) || !looksLikeMrzCandidate(b) || !looksLikeMrzCandidate(c)) {
          continue
        }
        // All three at 30 but not located above (line 1 not A/C/I): PD-014 does not locate it.
        if (a.length == 30 && b.length == 30 && c.length == 30) continue
        anyWindow = true
        when (search.run(a, b, c)) {
          Td1RepairSearch.Outcome.UNIQUE ->
              return search.uniqueReading()?.let { Td1Locate.Repaired(it, search.tried) }
                  ?: Td1Locate.NotLocated(MrzNotLocatedReason.NO_VALID_REPAIR, search.tried)
          Td1RepairSearch.Outcome.AMBIGUOUS -> return Td1Locate.AmbiguousRepair(search.tried)
          Td1RepairSearch.Outcome.WEAK ->
              return Td1Locate.AmbiguousRepair(search.tried, insufficientEvidence = true)
          Td1RepairSearch.Outcome.EXHAUSTED ->
              return Td1Locate.NotLocated(MrzNotLocatedReason.BUDGET_EXHAUSTED, search.tried)
          Td1RepairSearch.Outcome.NONE -> {}
        }
      }
    } finally {
      search.wipe()
    }
    return Td1Locate.NotLocated(
        if (anyWindow) MrzNotLocatedReason.NO_VALID_REPAIR
        else MrzNotLocatedReason.NO_CANDIDATE_LINES,
        search.tried,
    )
  }
}

/**
 * Check-digit-gated length repair of one TD1 window. Not thread-safe; one instance per call.
 *
 * Lines are searched separately with their line-local checks (line 1: document number; line 2:
 * DOB and expiry), then joined on the composite, which is linear: composite = (A(line 1) + B(line
 * 2)) mod 10. Line-2 survivors are bucketed by the residue they need from line 1, so the join costs
 * one lookup per line-1 survivor instead of a cross product. Line 3 has no check digit; only the
 * count of distinct valid variants (0, 1 or "2 or more") matters.
 */
internal class Td1RepairSearch(private val budget: Int, private val maxLuck: Double) {
  enum class Outcome { UNIQUE, AMBIGUOUS, WEAK, NONE, EXHAUSTED }

  private enum class Walk { COMPLETED, STOPPED, EXHAUSTED }

  var tried = 0
    private set

  private val buf = CharArray(LINE)
  private val fixed = CharArray(LINE)

  /** Every array allocated for survivors, zeroed by [wipe]. */
  private val allocated = ArrayList<CharArray>()

  private class Key(val a: CharArray) {
    override fun equals(other: Any?): Boolean = other is Key && a.contentEquals(other.a)

    override fun hashCode(): Int = a.contentHashCode()

    override fun toString(): String = "Key(<redacted>)"
  }

  /** Line-2 readings needing line-1 residue r, keyed by the line with optional data 2 masked. */
  private class Line2Entry(val raw: CharArray) {
    var variants = 1
  }

  private val buckets = Array(10) { LinkedHashMap<Key, Line2Entry>() }

  private var raw1: CharArray? = null
  private var entry2: Line2Entry? = null
  private var raw3: CharArray? = null
  private val repairs = ArrayList<MrzLineRepair>(3)

  fun run(a: String, b: String, c: String): Outcome {
    resetWindow()
    for ((i, s) in listOf(a, b, c).withIndex()) {
      if (s.length != LINE) {
        repairs.add(
            MrzLineRepair(i, inserted = maxOf(0, LINE - s.length), deleted = maxOf(0, s.length - LINE)))
      }
    }

    // Line 2: keep every locally valid variant, bucketed by the line-1 residue it needs.
    val w2 = walk(b, 1) { v ->
      val need = evalLine2(v)
      if (need >= 0) {
        val masked = copyOf(fixed).also { m -> for (k in OPT2) m[k] = '<' }
        val key = Key(masked)
        val e = buckets[need][key]
        if (e == null) buckets[need][key] = Line2Entry(copyOf(v)) else e.variants++
      }
      true
    }
    if (w2 == Walk.EXHAUSTED) return Outcome.EXHAUSTED
    if (buckets.all { it.isEmpty() }) return Outcome.NONE

    // Line 1: stream variants, join on the composite, stop at two readings.
    var pairs = 0
    val seen1 = HashSet<Key>()
    val w1 = walk(a, 0) { v ->
      val r = evalLine1(v)
      if (r < 0 || buckets[r].isEmpty()) return@walk true
      if (!seen1.add(Key(copyOf(fixed)))) return@walk true
      if (pairs == 0) {
        raw1 = copyOf(v)
        entry2 = buckets[r].values.first()
      }
      pairs += buckets[r].size
      pairs < 2
    }
    if (w1 == Walk.EXHAUSTED && pairs < 2) return Outcome.EXHAUSTED
    if (pairs == 0) return Outcome.NONE

    // Line 3: distinct valid variants, stop at two.
    var n3 = 0
    val seen3 = HashSet<Key>()
    val edited3 = c.length != LINE
    val w3 = walk(c, 2) { v ->
      if (!evalLine3(v, edited3)) return@walk true
      if (!seen3.add(Key(copyOf(fixed)))) return@walk true
      if (n3 == 0) raw3 = copyOf(v)
      n3++
      n3 < 2
    }
    if (n3 == 0) return if (w3 == Walk.EXHAUSTED) Outcome.EXHAUSTED else Outcome.NONE
    if (pairs >= 2 || n3 >= 2) return Outcome.AMBIGUOUS
    if (w3 == Walk.EXHAUSTED || w1 == Walk.EXHAUSTED) return Outcome.EXHAUSTED

    // Significance: could one of the failed alternatives have passed by luck?
    val luck = expectedLuckyPasses(a, b) ?: return Outcome.EXHAUSTED
    return if (luck > maxLuck) Outcome.WEAK else Outcome.UNIQUE
  }

  /**
   * E = Σ over distinct alternatives of 10^-k, where k is the number of check digits (document,
   * DOB, expiry, composite) whose covered characters differ between the alternative and the
   * winning line. Each check passes a wrong line with probability 1/10, so E is the expected number
   * of alternatives that would pass if the read had one more error than the edit model assumes.
   * Alternatives that break a structural rule cannot pass and are not counted; neither are those
   * that differ from the winner only in line-2 optional data **and** pass (the same reading). One
   * that differs only there but fails is counted: that filler could absorb an error elsewhere.
   * Lines 1 and 2
   * combine as E1 + E2 + 10·E1·E2 (the composite is shared). Line 3 has no check digit: with a
   * unique line 3 it adds nothing. Null when the budget runs out.
   */
  private fun expectedLuckyPasses(a: String, b: String): Double? {
    val win1 = copyOf(raw1!!).also { Td1MrzParser.fixLine1(it, null) }
    val win2 = copyOf(entry2!!.raw).also { Td1MrzParser.fixLine2(it, null) }
    val r1 = evalLine1(raw1!!)
    val e1 = if (a.length != LINE) lineLuck(a, 0, win1, r1) ?: return null else 0.0
    if (e1 > maxLuck) return e1
    val e2 = if (b.length != LINE) lineLuck(b, 1, win2, r1) ?: return null else 0.0
    return e1 + e2 + 10 * e1 * e2
  }

  private fun lineLuck(src: String, line: Int, winner: CharArray, residue1: Int): Double? {
    var e = 0.0
    val seen = HashSet<Key>()
    val w = walk(src, line) { v ->
      v.copyInto(fixed)
      val ok =
          if (line == 0) {
            Td1MrzParser.fixLine1(fixed, null)
            structural1(fixed)
          } else {
            Td1MrzParser.fixLine2(fixed, null)
            structural2(fixed)
          }
      if (!ok) return@walk true
      var doc = false
      var dob = false
      var exp = false
      var comp = false
      var outsideOpt2 = false
      var differs = false
      for (k in 0 until LINE) {
        if (fixed[k] == winner[k]) continue
        differs = true
        if (line == 0) {
          if (k in 5..14) doc = true
          if (k >= 5) comp = true
          outsideOpt2 = true
        } else {
          if (k in 0..6) dob = true
          if (k in 8..14) exp = true
          if (k != 7 && k !in 15..17) comp = true
          if (k !in OPT2) outsideOpt2 = true
        }
      }
      if (!differs) return@walk true // the winner itself
      // Line 2: the same reading (differs only in optional data 2) and passes. evalLine2 reuses
      // `fixed`, so it runs only here, after the comparison.
      if (line == 1 && !outsideOpt2 && evalLine2(v) == residue1) return@walk true
      if (line == 1 && !outsideOpt2) {
        // Failing same-reading variant: re-fix `fixed` for the dedupe key below.
        v.copyInto(fixed)
        Td1MrzParser.fixLine2(fixed, null)
      }
      if (!seen.add(Key(copyOf(fixed)))) return@walk true
      var checks = 0
      if (doc) checks++
      if (dob) checks++
      if (exp) checks++
      if (comp) checks++
      e += NEG_POW10[checks]
      e <= maxLuck
    }
    return if (w == Walk.EXHAUSTED) null else e
  }

  /** The unique reading after [run] returned [Outcome.UNIQUE], parsed by PD-014. */
  fun uniqueReading(): Td1Mrz? {
    val l1 = raw1 ?: return null
    val e2 = entry2 ?: return null
    val l3 = raw3 ?: return null
    val parsed = Td1MrzParser.parse(listOf(String(l1), String(e2.raw), String(l3)))
    val mrz = (parsed as? Td1Result.Parsed)?.mrz ?: return null
    if (!mrz.valid) return null // defensive: the local checks mirror the parser
    return mrz.withRepairs(repairs.toList(), optionalData2Unknown = e2.variants > 1)
  }

  fun wipe() {
    for (a in allocated) a.fill('\u0000')
    allocated.clear()
    buf.fill('\u0000')
    fixed.fill('\u0000')
    for (b in buckets) b.clear()
    raw1 = null
    entry2 = null
    raw3 = null
  }

  private fun resetWindow() {
    wipe()
    repairs.clear()
  }

  private fun copyOf(a: CharArray): CharArray = a.copyOf().also { allocated.add(it) }

  // ---- variant enumeration ----

  /** Calls [visit] with each variant of [src] at 30 chars; [visit] returns false to stop. */
  private inline fun walk(src: String, line: Int, visit: (CharArray) -> Boolean): Walk {
    val n = src.length
    when (n) {
      LINE -> {
        if (!spend()) return Walk.EXHAUSTED
        for (k in 0 until LINE) buf[k] = src[k]
        if (!visit(buf)) return Walk.STOPPED
      }
      LINE + 1 ->
          for (p in 0 until n) {
            // Deleting either of two equal neighbours gives the same line.
            if (p > 0 && src[p] == src[p - 1]) continue
            if (!spend()) return Walk.EXHAUSTED
            var o = 0
            for (k in 0 until n) if (k != p) buf[o++] = src[k]
            if (!visit(buf)) return Walk.STOPPED
          }
      LINE + 2 ->
          for (p in 0 until n) for (q in p + 1 until n) {
            if (!spend()) return Walk.EXHAUSTED
            var o = 0
            for (k in 0 until n) if (k != p && k != q) buf[o++] = src[k]
            if (!visit(buf)) return Walk.STOPPED
          }
      LINE - 1 ->
          for (p in 0 until LINE) {
            for (ch in alphabet(line, p)) {
              if (!spend()) return Walk.EXHAUSTED
              var o = 0
              for (k in 0 until LINE) buf[k] = if (k == p) ch else src[o++]
              if (!visit(buf)) return Walk.STOPPED
            }
          }
      LINE - 2 ->
          for (p in 0 until LINE) for (q in p + 1 until LINE) {
            for (cp in alphabet(line, p)) for (cq in alphabet(line, q)) {
              if (!spend()) return Walk.EXHAUSTED
              var o = 0
              for (k in 0 until LINE) {
                buf[k] =
                    when (k) {
                      p -> cp
                      q -> cq
                      else -> src[o++]
                    }
              }
              if (!visit(buf)) return Walk.STOPPED
            }
          }
      else -> return Walk.COMPLETED // not a candidate length; never reached via locate()
    }
    return Walk.COMPLETED
  }

  private fun spend(): Boolean {
    if (tried >= budget) return false
    tried++
    return true
  }

  // ---- line-local checks (mirror Td1MrzParser.parse; `fixed` holds the fixed line) ----

  /** Line 1 valid locally → composite contribution A mod 10; else -1. */
  private fun evalLine1(v: CharArray): Int {
    v.copyInto(fixed)
    Td1MrzParser.fixLine1(fixed, null)
    if (!structural1(fixed)) return -1
    if (Td1MrzParser.checkDigit(fixed, 5, 14) != fixed[14] - '0') return -1
    var sum = 0
    for (k in 0 until 25) sum += Td1MrzParser.checkDigitValue(fixed[5 + k]) * Td1MrzParser.weight(k)
    return sum % 10
  }

  /** Line 2 valid locally → the line-1 residue the composite needs; else -1. */
  private fun evalLine2(v: CharArray): Int {
    v.copyInto(fixed)
    Td1MrzParser.fixLine2(fixed, null)
    if (!structural2(fixed)) return -1
    if (Td1MrzParser.checkDigit(fixed, 0, 6) != fixed[6] - '0') return -1
    if (Td1MrzParser.checkDigit(fixed, 8, 14) != fixed[14] - '0') return -1
    // Composite input offsets: line1[5..29] → 0..24, line2[0..6] → 25..31, [8..14] → 32..38,
    // [18..28] → 39..49.
    var sum = 0
    for (k in 0..6) sum += Td1MrzParser.checkDigitValue(fixed[k]) * Td1MrzParser.weight(25 + k)
    for (k in 0..6) sum += Td1MrzParser.checkDigitValue(fixed[8 + k]) * Td1MrzParser.weight(32 + k)
    for (k in 0..10) sum += Td1MrzParser.checkDigitValue(fixed[18 + k]) * Td1MrzParser.weight(39 + k)
    return ((fixed[29] - '0' - sum % 10) + 10) % 10
  }

  private fun evalLine3(v: CharArray, edited: Boolean): Boolean {
    v.copyInto(fixed)
    Td1MrzParser.fixLine3(fixed, null)
    for (k in 0 until LINE) if (fixed[k] !in 'A'..'Z' && fixed[k] != '<') return false
    return !edited || nameGrammar(fixed)
  }

  /** Line 1 rules other than check digits (fixed line). */
  private fun structural1(f: CharArray): Boolean {
    if (f[0] != 'A' && f[0] != 'C' && f[0] != 'I') return false
    for (k in 1..4) if (!alphaOrFiller(f[k])) return false
    return f[14] in '0'..'9'
  }

  /** Line 2 rules other than check digits (fixed line). */
  private fun structural2(f: CharArray): Boolean {
    if (!datePattern(f, 0) || !datePattern(f, 8)) return false
    if (f[6] !in '0'..'9' || f[14] !in '0'..'9' || f[29] !in '0'..'9') return false
    if (f[7] != 'M' && f[7] != 'F' && f[7] != '<') return false
    for (k in 15..17) if (!alphaOrFiller(f[k])) return false
    return true
  }

  private fun alphaOrFiller(c: Char): Boolean = c in 'A'..'Z' || c == '<'

  /**
   * ICAO 9303 date: `YYMMDD`, or unknown parts as filler from the right by whole 2-char units
   * (`YYMM<<`, `YY<<<<`, `<<<<<<`).
   */
  private fun datePattern(f: CharArray, from: Int): Boolean {
    var unknown = false
    for (g in 0 until 3) {
      val a = f[from + 2 * g]
      val b = f[from + 2 * g + 1]
      when {
        a == '<' && b == '<' -> unknown = true
        a in '0'..'9' && b in '0'..'9' -> if (unknown) return false
        else -> return false
      }
    }
    return true
  }

  /**
   * ICAO 9303 name line: `PRIMARY(<PART)*(<<SECONDARY(<PART)*)?<*`. Applied only to an edited
   * line 3, which no check digit covers.
   */
  private fun nameGrammar(f: CharArray): Boolean {
    if (f[0] !in 'A'..'Z') return false
    var separatorUsed = false
    var i = 0
    while (i < LINE) {
      while (i < LINE && f[i] in 'A'..'Z') i++
      if (i == LINE) return true
      var j = i
      while (j < LINE && f[j] == '<') j++
      if (j == LINE) return true // trailing filler
      when (j - i) {
        1 -> {}
        2 -> if (separatorUsed) return false else separatorUsed = true
        else -> return false
      }
      i = j
    }
    return true
  }

  companion object {
    private const val LINE = Td1MrzParser.LINE_LENGTH
    private val OPT2 = 18..28
    private val NEG_POW10 = doubleArrayOf(1.0, 0.1, 0.01, 0.001, 0.0001)

    private val DIGITS = ('0'..'9').toList().toCharArray()
    private val DATE = (('0'..'9') + '<').toCharArray()
    private val ALPHA_F = (('A'..'Z') + '<').toCharArray()
    private val ALNUM_F = (('A'..'Z') + ('0'..'9') + '<').toCharArray()
    private val DOC_CODE = charArrayOf('A', 'C', 'I')
    private val SEX = charArrayOf('M', 'F', '<')

    /** Characters an insert may put at final position [p] of [line]: ICAO class of the slot. */
    fun alphabet(line: Int, p: Int): CharArray =
        when (line) {
          0 ->
              when (p) {
                0 -> DOC_CODE
                in 1..4 -> ALPHA_F
                14 -> DIGITS
                else -> ALNUM_F
              }
          1 ->
              when (p) {
                in 0..5, in 8..13 -> DATE
                6, 14, 29 -> DIGITS
                7 -> SEX
                in 15..17 -> ALPHA_F
                else -> ALNUM_F
              }
          else -> ALPHA_F
        }
  }
}
