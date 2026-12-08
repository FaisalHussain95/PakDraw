package pk.pakdraw.scanner.core.mrz

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertTrue
import kotlin.test.fail
import pk.pakdraw.scanner.core.model.FieldStatus
import pk.pakdraw.scanner.core.testing.SyntheticMrz
import pk.pakdraw.scanner.core.text.CardDate

/**
 * PD-027 on fictitious Smart NICOP TD1 triplets (SyntheticMrz, PD-010 style; IDs 99999-).
 * Supplementary for AC6/AC8: the sweep over the full PD-010 valid set is
 * [Td1MrzLocatorFixturesSweepTest]; AC9 is [RepairedMrzConsensusTest].
 *
 * The optimized search is checked against an independent brute-force oracle: every insert of any
 * MRZ character / every delete, the PD-014 parser, the documented ICAO rules, and readings
 * compared on parsed fields. Expected outcome: 0 readings → not located, 1 → that reading,
 * 2+ → ambiguous.
 */
class Td1MrzLocatorTest {

  private val fixtures =
      listOf(
          SyntheticMrz.build(),
          SyntheticMrz.build(documentNumber = "XK0042719", optional1 = "9999976543212<", dob = "000229",
              sex = 'M', expiry = "310601", surname = "TESTWALA", given = "ZARIN"),
          SyntheticMrz.build(documentNumber = "QA77", optional1 = "9999924681355<", dob = "720817",
              expiry = "320505", surname = "MOCKFORD", given = "BILAL OMER"),
      )

  private val strays = listOf('<', 'K', '7', 'X')
  private val all = (('A'..'Z') + ('0'..'9') + '<').toList()

  // ---- oracle ----

  private data class Key(
      val documentCode: String,
      val issuingState: String,
      val documentNumber: String,
      val optionalData1: String,
      val dob: String,
      val sex: Char,
      val expiry: String,
      val nationality: String,
      val surname: String,
      val given: String,
  ) {
    override fun toString() = "Key(<redacted>)"
  }

  private fun key(m: Td1Mrz) =
      Key(m.documentCode, m.issuingState, m.documentNumber, m.optionalData1, m.dateOfBirthRaw,
          m.sex, m.dateOfExpiryRaw, m.nationality, m.surname, m.givenNames)

  private val nameGrammar = Regex("^[A-Z]+(<[A-Z]+)*(<<[A-Z]+(<[A-Z]+)*)?<*$")
  private val datePattern = Regex("^(\\d{6}|\\d{4}<<|\\d{2}<{4}|<{6})$")
  private val alphaFiller = Regex("^[A-Z<]*$")

  private fun variants(line: String): Set<String> =
      when (line.length) {
        30 -> setOf(line)
        31 -> (0 until 31).mapTo(HashSet()) { line.removeRange(it, it + 1) }
        29 -> buildSet { for (p in 0..29) for (c in all) add(line.substring(0, p) + c + line.substring(p)) }
        else -> fail("oracle covers one edit per line")
      }

  private fun oracle(lines: List<String>): Set<Key> {
    val out = HashSet<Key>()
    val edited3 = lines[2].length != 30
    for (a in variants(lines[0])) for (b in variants(lines[1])) for (c in variants(lines[2])) {
      val m = (Td1MrzParser.parse(listOf(a, b, c)) as? Td1Result.Parsed)?.mrz ?: continue
      if (!m.valid) continue
      if (m.documentCode.isEmpty() || m.documentCode[0] !in "ACI") continue
      if (!alphaFiller.matches(m.documentCode + m.issuingState + m.nationality)) continue
      if (!datePattern.matches(m.dateOfBirthRaw) || !datePattern.matches(m.dateOfExpiryRaw)) continue
      if (edited3) {
        val l3 = c.toCharArray().also { Td1MrzParser.fixLine3(it, null) }
        if (!nameGrammar.matches(String(l3))) continue
      }
      out.add(key(m))
    }
    return out
  }

  private fun insert(lines: List<String>, line: Int, pos: Int, c: Char) =
      lines.mapIndexed { i, l -> if (i == line) l.substring(0, pos) + c + l.substring(pos) else l }

  private fun delete(lines: List<String>, line: Int, pos: Int) =
      lines.mapIndexed { i, l -> if (i == line) l.removeRange(pos, pos + 1) else l }

  private fun originalKey(lines: List<String>) =
      key((Td1MrzParser.parse(lines) as Td1Result.Parsed).mrz)

  private class Tally {
    var unique = 0
    var ambiguous = 0
    var weak = 0
    var none = 0
    var maxTried = 0

    override fun toString() =
        "repaired=$unique ambiguous=$ambiguous insufficientEvidence=$weak none=$none maxTried=$maxTried"
  }

  /** Checks one damaged read against the oracle and AC6. Returns the outcome. */
  private fun check(original: List<String>, damaged: List<String>, t: Tally, label: String): Td1Locate {
    val r = Td1MrzLocator.locate(listOf("PRESENT ADDRESS") + damaged + "123456789012")
    t.maxTried = maxOf(t.maxTried, r.candidatesTried)
    val expected = oracle(damaged)
    when (r) {
      is Td1Locate.Repaired -> {
        t.unique++
        assertEquals(1, expected.size, "$label: oracle disagrees (unique)")
        // AC6: 0 wrong MRZ. A unique reading is the original, field for field.
        assertEquals(originalKey(original), key(r.mrz), "$label: WRONG MRZ")
        assertTrue(r.mrz.valid, label)
        assertTrue(r.mrz.repairs.isNotEmpty(), label)
      }
      is Td1Locate.AmbiguousRepair -> {
        if (r.insufficientEvidence) {
          // One reading passed (the truth, on a single-error read) but not significantly.
          t.weak++
          assertEquals(setOf(originalKey(original)), expected, "$label: oracle disagrees (weak)")
        } else {
          t.ambiguous++
          assertTrue(expected.size >= 2, "$label: oracle disagrees (ambiguous, ${expected.size})")
        }
        assertTrue(originalKey(original) in expected, "$label: truth not among readings")
      }
      is Td1Locate.NotLocated -> {
        t.none++
        assertEquals(MrzNotLocatedReason.NO_VALID_REPAIR, r.reason, label)
        assertEquals(0, expected.size, "$label: oracle disagrees (none)")
      }
      is Td1Locate.Exact -> fail("$label: a non-30 line must not take the exact path")
    }
    return r
  }

  // ---- AC1 / AC5 ----

  @Test
  fun exactLinesTakeThePd014PathWithNoRepair() {
    for (lines in fixtures) {
      val r = assertIs<Td1Locate.Exact>(Td1MrzLocator.locate(lines))
      assertEquals(0, r.candidatesTried)
      assertEquals(MrzLocateStatus.LOCATED, r.status)
      val parsed = assertIs<Td1Result.Parsed>(r.result).mrz
      assertEquals(originalKey(lines), key(parsed))
      assertTrue(parsed.repairs.isEmpty())
    }
    // A 30-char triplet with a failed check stays exactly the PD-014 result: no repair is tried.
    val bad = SyntheticMrz.corruptOnlyCheck(fixtures[0], 1, 29)
    val r = assertIs<Td1Locate.Exact>(Td1MrzLocator.locate(bad))
    val m = assertIs<Td1Result.Parsed>(r.result).mrz
    assertEquals(Td1MrzParser.parse(bad).let { (it as Td1Result.Parsed).mrz.checks }, m.checks)
    assertFalse(m.valid)
  }

  @Test
  fun linesOutside28To32AreNotLocated() {
    val good = fixtures[0]
    for (lines in listOf(
        insert(insert(insert(good, 0, 3, 'K'), 0, 9, 'K'), 0, 20, '7'), // 33
        delete(delete(delete(good, 1, 20), 1, 20), 1, 20), // 27
    )) {
      val r = assertIs<Td1Locate.NotLocated>(Td1MrzLocator.locate(lines))
      assertEquals(MrzNotLocatedReason.NO_CANDIDATE_LINES, r.reason)
      assertEquals(0, r.candidatesTried)
    }
    // The PD-014 finder still needs exactly 30.
    assertEquals(null, Td1MrzLocator.find(insert(good, 0, 0, 'K')))
  }

  // ---- AC2 / AC6: one stray or missing character, every position of every line ----

  @Test
  fun strayCharacterAtEveryPositionOfEveryLine() {
    val t = Tally()
    for ((f, lines) in fixtures.withIndex()) for (line in 0..2) for (pos in 0..30) for (c in strays) {
      check(lines, insert(lines, line, pos, c), t, "fixture $f stray line $line pos $pos")
    }
    println("PD-027 stray x1 (${fixtures.size * 3 * 31 * strays.size} reads): $t")
    assertTrue(t.unique > 0)
    assertEquals(0, t.none, "the truth always passes on a single-error read")
  }

  @Test
  fun missingCharacterAtEveryPositionOfEveryLine() {
    val t = Tally()
    for ((f, lines) in fixtures.withIndex()) for (line in 0..2) for (pos in 0..29) {
      check(lines, delete(lines, line, pos), t, "fixture $f missing line $line pos $pos")
    }
    println("PD-027 missing x1 (${fixtures.size * 3 * 30} reads): $t")
    assertTrue(t.maxTried <= Td1MrzLocator.SINGLE_EDIT_WORST_CASE)
    // A dropped character is never pinned down by the check digits alone: review, not a guess.
    assertEquals(0, t.unique)
    assertEquals(0, t.none)
  }

  @Test
  fun ownerFindingStrayCharacterOnLine1() {
    // D-10 finding 2: one stray character on line 1 (31 chars) used to hide the whole MRZ.
    val good = fixtures[0]
    // Start: only deleting the stray leaves a valid document code, so the repair is certain.
    for (c in strays) {
      val r = Td1MrzLocator.locate(insert(good, 0, 0, c))
      val rep = assertIs<Td1Locate.Repaired>(r, "start $c")
      assertEquals(originalKey(good), key(rep.mrz))
      assertEquals(listOf(MrzLineRepair(line = 0, inserted = 0, deleted = 1)), rep.mrz.repairs)
      assertEquals(MrzLocateStatus.REPAIRED, r.status)
      assertTrue(r.candidatesTried in 1..62)
    }
    // Middle and end: optional data 1 (the ID) is covered by the composite only, so another
    // deletion also passes, or could pass by luck. Located, but sent to review, never guessed.
    for ((pos, c) in listOf(15 to 'X', 20 to '7', 30 to '7', 30 to 'K')) {
      val r = assertIs<Td1Locate.AmbiguousRepair>(Td1MrzLocator.locate(insert(good, 0, pos, c)))
      assertEquals(MrzLocateStatus.AMBIGUOUS_REPAIR, r.status)
    }
  }

  @Test
  fun strayAtStartMiddleEndOfLines2And3() {
    val good = fixtures[0]
    // Line 2: start (before DOB), middle (inside expiry), end (after composite).
    for (pos in listOf(0, 10, 30)) {
      val r = assertIs<Td1Locate.Repaired>(Td1MrzLocator.locate(insert(good, 1, pos, 'K')), "l2 $pos")
      assertEquals(originalKey(good), key(r.mrz))
      assertEquals(listOf(MrzLineRepair(1, 0, 1)), r.mrz.repairs)
    }
    // Line 3 has no check digit: only the name grammar can rule candidates out. A stray in the
    // trailing filler is repaired; a stray inside a name cannot be told apart and goes to review.
    for (pos in listOf(25, 30)) {
      val tail = assertIs<Td1Locate.Repaired>(Td1MrzLocator.locate(insert(good, 2, pos, 'K')))
      assertEquals(originalKey(good), key(tail.mrz))
    }
    for (pos in listOf(0, 3, 15)) {
      assertIs<Td1Locate.AmbiguousRepair>(Td1MrzLocator.locate(insert(good, 2, pos, 'K')), "l3 $pos")
    }
  }

  @Test
  fun missingCharacterGoesToReview() {
    val good = fixtures[0]
    // A digit dropped from the DOB, the expiry, the document number and the ID.
    for ((line, pos) in listOf(1 to 2, 1 to 11, 0 to 8, 0 to 20)) {
      val r = Td1MrzLocator.locate(delete(good, line, pos))
      assertIs<Td1Locate.AmbiguousRepair>(r, "line $line pos $pos")
      assertTrue(r.candidatesTried > 0)
    }
  }

  @Test
  fun weakUniqueRepairIsFlaggedInsufficientEvidence() {
    // Exactly one reading passes (the oracle agrees), but the alternatives are weakly constrained.
    val damaged = delete(fixtures[0], 1, 0)
    assertEquals(1, oracle(damaged).size)
    val r = assertIs<Td1Locate.AmbiguousRepair>(Td1MrzLocator.locate(damaged))
    assertTrue(r.insufficientEvidence)
    // Without the gate the same read is repaired (to the truth, here).
    val ungated = Td1MrzLocator.locate(damaged, maxExpectedLuckyPasses = 1e9)
    assertEquals(originalKey(fixtures[0]), key(assertIs<Td1Locate.Repaired>(ungated).mrz))
  }

  // ---- AC4: ambiguous ----

  @Test
  fun constructedAmbiguousRepairGoesToReview() {
    // Line 1 ends `…1<<`. A stray 'K' at the end: deleting it, or deleting either '<', both pass
    // every check ('K' and '<' weigh 0 mod 10) but give different optional data 1.
    val damaged = insert(fixtures[0], 0, 30, 'K')
    assertTrue(oracle(damaged).size >= 2)
    val r = assertIs<Td1Locate.AmbiguousRepair>(Td1MrzLocator.locate(damaged))
    assertEquals(MrzLocateStatus.AMBIGUOUS_REPAIR, r.status)
    assertTrue(r.candidatesTried > 0)
  }

  // ---- AC3: two errors are never accepted ----

  @Test
  fun twoErrorsAreNotAccepted() {
    val good = fixtures[0]
    val cases =
        listOf(
            // stray on line 1 + a substituted DOB digit
            SyntheticMrz.mutate(insert(good, 0, 0, 'K'), 1, 3, '8'),
            // stray on line 1 + substituted ID digit
            SyntheticMrz.mutate(insert(good, 0, 31 - 1, '7'), 0, 18, '0'),
            // missing DOB digit + substituted expiry digit
            SyntheticMrz.mutate(delete(good, 1, 2), 1, 9, '0'),
            // stray on line 1 + stray on line 1 elsewhere is a 32-char line: two deletes allowed,
            // so instead combine a stray with a missing character on the same line (30 chars).
            delete(insert(good, 0, 20, '7'), 0, 8),
        )
    for ((i, lines) in cases.withIndex()) {
      val r = Td1MrzLocator.locate(lines)
      when (r) {
        is Td1Locate.Repaired -> fail("two-error case $i accepted")
        is Td1Locate.Exact -> assertFalse(assertIs<Td1Result.Parsed>(r.result).mrz.valid, "case $i")
        else -> {}
      }
    }
  }

  /** A character whose check value differs mod 10 (a substitution every check detects). */
  private fun detectableSubstitute(c: Char): Char {
    val v = Td1MrzParser.checkDigitValue(c)
    return all.first {
      it != c && (Td1MrzParser.checkDigitValue(it) - v).mod(10) != 0 &&
          (c in '0'..'9') == (it in '0'..'9')
    }
  }

  @Test
  fun twoErrorSweepNeverYieldsAWrongMrz() {
    // One stray or missing character on line 1 or 2, plus one detectable substitution anywhere a
    // check digit covers. Without the significance gate, 1 in 18 of these gave a wrong MRZ.
    val checked = (5..29).map { 0 to it } + ((0..6) + (8..14) + (18..29)).map { 1 to it }
    var reads = 0
    var repairedToTruth = 0
    for (lines in fixtures) {
      val o = originalKey(lines)
      for ((sl, sp) in checked) {
        val sub = SyntheticMrz.mutate(lines, sl, sp, detectableSubstitute(lines[sl][sp]))
        for (el in 0..1) for (ep in 0 until 30) for (missing in listOf(false, true)) {
          val damaged = if (missing) delete(sub, el, ep) else insert(sub, el, ep, '7')
          reads++
          val r = Td1MrzLocator.locate(damaged)
          if (r is Td1Locate.Repaired) {
            // Possible only when the edit removed the substituted character itself.
            assertEquals(o, key(r.mrz), "WRONG MRZ: sub ($sl,$sp) edit ($el,$ep) missing=$missing")
            repairedToTruth++
          }
        }
      }
    }
    println("PD-027 two-error sweep: reads=$reads wrong=0 repairedToTruth=$repairedToTruth")
    assertEquals(18_360, reads)
  }

  // ---- lengths 28 and 32, budget ----

  @Test
  fun twoStrayCharactersOnOneLine() {
    val good = fixtures[0]
    // Line 3: two digits (not MRZ name characters) can only be the strays.
    val r = assertIs<Td1Locate.Repaired>(Td1MrzLocator.locate(insert(insert(good, 2, 0, '7'), 2, 31, '7')))
    assertEquals(originalKey(good), key(r.mrz))
    assertEquals(listOf(MrzLineRepair(2, 0, 2)), r.mrz.repairs)
    assertTrue(r.candidatesTried <= 31 + 496)
    // Line 1: never guessed.
    for (lines in fixtures) for ((p, q) in listOf(0 to 31, 5 to 20, 14 to 15)) {
      val d = insert(insert(lines, 0, p, '7'), 0, q, 'K') // 32 chars
      val out = Td1MrzLocator.locate(d)
      if (out is Td1Locate.Repaired) assertEquals(originalKey(lines), key(out.mrz))
    }
  }

  @Test
  fun twoMissingCharactersStayBoundedAndAreNeverGuessed() {
    for (lines in fixtures) for (line in 0..2) for (pos in listOf(0, 9, 17, 27)) {
      val damaged = delete(delete(lines, line, pos), line, pos) // 28 chars
      val r = Td1MrzLocator.locate(damaged)
      assertTrue(r.candidatesTried <= Td1MrzLocator.DEFAULT_MAX_REPAIR_CANDIDATES)
      if (r is Td1Locate.Repaired) assertEquals(originalKey(lines), key(r.mrz))
    }
  }

  @Test
  fun budgetIsHardAndExhaustionIsNotAGuess() {
    val damaged = delete(delete(fixtures[0], 1, 3), 1, 3)
    for (budget in listOf(1, 10, 100)) {
      val r = Td1MrzLocator.locate(damaged, maxCandidates = budget)
      assertTrue(r.candidatesTried <= budget)
      assertFalse(r is Td1Locate.Repaired && budget < 10, "budget $budget")
    }
    val r = Td1MrzLocator.locate(insert(fixtures[0], 0, 0, 'K'), maxCandidates = 1)
    val nl = assertIs<Td1Locate.NotLocated>(r)
    assertEquals(MrzNotLocatedReason.BUDGET_EXHAUSTED, nl.reason)
  }

  @Test
  fun worstCaseTiming() {
    val good = fixtures[0]
    // Worst exact decision: one character missing on every line (search + significance pass).
    val single = delete(delete(delete(good, 0, 20), 1, 25), 2, 29)
    // Worst overall: a 28-char line no insert pair can make valid, so the whole budget is spent.
    val exhaust = listOf(good[0], good[1], "3".repeat(27) + "<")
    fun time(lines: List<String>): Pair<Double, Td1Locate> {
      repeat(20) { Td1MrzLocator.locate(lines) } // warm-up
      val runs = 50
      var last: Td1Locate? = null
      val t0 = System.nanoTime()
      repeat(runs) { last = Td1MrzLocator.locate(lines) }
      return (System.nanoTime() - t0) / 1e6 / runs to last!!
    }
    val (ms1, r1) = time(single)
    val (ms2, r2) = time(exhaust)
    println("PD-027 timing (desktop JVM, ms per locate): singleEditEachLine=${"%.3f".format(ms1)} " +
        "tried=${r1.candidatesTried}; budgetExhausted=${"%.3f".format(ms2)} tried=${r2.candidatesTried}")
    assertTrue(r1.candidatesTried <= Td1MrzLocator.SINGLE_EDIT_WORST_CASE)
    val nl = assertIs<Td1Locate.NotLocated>(r2)
    assertEquals(MrzNotLocatedReason.BUDGET_EXHAUSTED, nl.reason)
    assertEquals(Td1MrzLocator.DEFAULT_MAX_REPAIR_CANDIDATES, nl.candidatesTried)
  }

  // ---- NICOP mapping and privacy ----

  @Test
  fun repairedMrzIsUncertainAndMarksRepairedLinesCorrected() {
    val good = fixtures[0]
    val r = assertIs<Td1Locate.Repaired>(Td1MrzLocator.locate(insert(good, 0, 0, 'K')))
    val id = NicopMrz.toIdentity(r.mrz, CardDate(2026, 12, 7))
    assertEquals("99999-1234567-1", id.identityNumber.value)
    // PD-027 AC9: a repaired MRZ never confirms on its own (was CONFIRMED before the fix).
    assertTrue(id.repaired)
    assertEquals(FieldStatus.UNCERTAIN, id.identityNumber.status)
    assertEquals(FieldStatus.UNCERTAIN, id.dateOfBirth.status)
    assertTrue(id.identityNumber.corrected)
    assertFalse(id.dateOfBirth.corrected)
  }

  @Test
  fun resultsCarryNoLineContent() {
    val good = fixtures[0]
    val results =
        listOf(
            Td1MrzLocator.locate(good),
            Td1MrzLocator.locate(insert(good, 0, 0, 'K')),
            Td1MrzLocator.locate(insert(good, 0, 30, 'K')),
            Td1MrzLocator.locate(listOf("NOTHING HERE")),
        )
    for (r in results) {
      val s = r.toString()
      for (secret in listOf("99999", "SAMPLE", "AB1234567", "900703", "PAK")) {
        assertFalse(s.contains(secret), "$s leaks")
      }
    }
  }
}
