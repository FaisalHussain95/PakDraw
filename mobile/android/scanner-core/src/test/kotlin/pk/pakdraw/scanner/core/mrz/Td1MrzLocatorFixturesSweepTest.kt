package pk.pakdraw.scanner.core.mrz

import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import org.junit.Ignore
import pk.pakdraw.scanner.core.id.IdConsensus
import pk.pakdraw.scanner.core.id.IdSource
import pk.pakdraw.scanner.core.id.IdStatus
import pk.pakdraw.scanner.core.model.FieldStatus
import pk.pakdraw.scanner.core.testing.Pd010Fixtures
import pk.pakdraw.scanner.core.text.CardDate

/**
 * PD-027 AC8 (SR-M4, D-26): the AC6 repair sweep over the FULL PD-010 valid MRZ set
 * (`fixtures/synthetic/mrz.json`, every fixture with `status: ok`), on lines 1, 2 AND 3:
 * - every single insert (6 stray characters) and every single delete at every position;
 * - double edits (insert/insert, insert/delete, delete/delete, same line or two lines), a seeded
 *   sample of [DOUBLE_EDITS_PER_FIXTURE] per fixture (the exhaustive set is ~10^9 reads).
 *
 * Ground truth is the fixture `expected` object (JS generator), not a Kotlin parse. A **wrong MRZ**
 * is a `repaired` result, or an exact (30/30/30) parse with every check valid, whose fields differ
 * from the truth. Required: 0. Output is counts only.
 *
 * The 3-MRZ sweeps in [Td1MrzLocatorTest] (with the brute-force oracle) stay as supplementary.
 */
class Td1MrzLocatorFixturesSweepTest {

  private data class Key(
      val documentCode: String,
      val issuingState: String,
      val documentNumber: String,
      val optionalData1: String,
      val dob: String,
      val sex: String,
      val expiry: String,
      val nationality: String,
      val surname: String,
      val given: String,
  ) {
    override fun toString() = "Key(<redacted>)"
  }

  @Suppress("UNCHECKED_CAST")
  private fun truthKey(fx: Pd010Fixtures.Mrz): Key {
    val e = fx.expected
    return Key(e["documentCode"] as String, e["issuingState"] as String,
        e["documentNumber"] as String, e["optionalData1"] as String, e["dateOfBirthRaw"] as String,
        e["sex"] as String, e["dateOfExpiryRaw"] as String, e["nationality"] as String,
        e["surname"] as String, (e["givenNames"] as List<String>).joinToString(" "))
  }

  private fun key(m: Td1Mrz) =
      Key(m.documentCode, m.issuingState, m.documentNumber, m.optionalData1, m.dateOfBirthRaw,
          m.sex.toString(), m.dateOfExpiryRaw, m.nationality, m.surname, m.givenNames)

  /** Line-2 optional data: compared only when the locator could determine it (non-empty). */
  private fun opt2Ok(fx: Pd010Fixtures.Mrz, m: Td1Mrz): Boolean =
      m.optionalData2.isEmpty() || m.optionalData2 == fx.str("optionalData2")

  private class Tally(val name: String) {
    var cases = 0
    var repaired = 0
    var ambiguous = 0
    var insufficientEvidence = 0
    var notLocated = 0
    var budgetExhausted = 0
    var exactValidTruth = 0
    var exactPd014Failure = 0
    /** PD-027 repair path: a `repaired` result that is not the truth. Must be 0. */
    val wrongRepaired = mutableListOf<String>()
    /**
     * PD-014 exact path (the damage nets back to 30/30/30, so PD-027 AC5 forbids a repair): every
     * check digit passes but a field differs. Split by whether a check digit covers the field.
     */
    var exactWrongProtected = 0
    var exactWrongUnprotectedOnly = 0
    var exactWrongId = 0
    var exactWrongDob = 0
    var maxTried = 0
    /** The exact-path MRZs that pass every check with other values, with their fixture. */
    val exactWrongSamples = mutableListOf<Pair<Pd010Fixtures.Mrz, Td1Mrz>>()

    val wrong: Int
      get() = wrongRepaired.size + exactWrongProtected + exactWrongUnprotectedOnly

    override fun toString() =
        "$name: cases=$cases repaired=$repaired ambiguous=${ambiguous + insufficientEvidence} " +
            "(insufficientEvidence=$insufficientEvidence) not_located=$notLocated " +
            "(budgetExhausted=$budgetExhausted) exact[valid=truth=$exactValidTruth, " +
            "pd014Failure=$exactPd014Failure] wrongRepaired=${wrongRepaired.size} " +
            "exactPathWrong[checkProtectedField=$exactWrongProtected, " +
            "uncheckedFieldsOnly=$exactWrongUnprotectedOnly, wrongId=$exactWrongId, " +
            "wrongDob=$exactWrongDob] maxCandidatesTried=$maxTried"
  }

  private val noiseBefore = listOf("PRESENT ADDRESS", "HOUSE NO. 1, FARZI NAGAR")
  private val noiseAfter = listOf("123456789012")

  /** Runs one damaged read and counts it. Labels carry the fixture id and edit kind only. */
  private fun run(fx: Pd010Fixtures.Mrz, damaged: List<String>, t: Tally, label: () -> String) {
    t.cases++
    val r = Td1MrzLocator.locate(noiseBefore + damaged + noiseAfter)
    t.maxTried = maxOf(t.maxTried, r.candidatesTried)
    val truth = truthKey(fx)
    when (r) {
      is Td1Locate.Repaired -> {
        t.repaired++
        if (key(r.mrz) != truth || !opt2Ok(fx, r.mrz) || !r.mrz.valid || r.mrz.repairs.isEmpty()) {
          t.wrongRepaired += label()
        }
      }
      is Td1Locate.AmbiguousRepair ->
          if (r.insufficientEvidence) t.insufficientEvidence++ else t.ambiguous++
      is Td1Locate.NotLocated -> {
        t.notLocated++
        if (r.reason == MrzNotLocatedReason.BUDGET_EXHAUSTED) t.budgetExhausted++
      }
      is Td1Locate.Exact -> {
        val m = (r.result as? Td1Result.Parsed)?.mrz
        when {
          m == null || !m.valid -> t.exactPd014Failure++
          key(m) == truth && opt2Ok(fx, m) -> t.exactValidTruth++
          else -> {
            val km = key(m)
            // Covered by a check digit: document number (own check + composite), optional data 1
            // and 2 (composite), DOB and expiry (own check + composite).
            val protected =
                km.documentNumber != truth.documentNumber || km.optionalData1 != truth.optionalData1 ||
                    km.dob != truth.dob || km.expiry != truth.expiry
            if (protected) t.exactWrongProtected++ else t.exactWrongUnprotectedOnly++
            val id = NicopMrz.identityFromOptionalData(m.optionalData1)
            if (id != null && id != fx.str("identityNumber")) t.exactWrongId++
            if (km.dob != truth.dob) t.exactWrongDob++
            t.exactWrongSamples += fx to m
          }
        }
      }
    }
  }

  private fun insert(lines: List<String>, line: Int, pos: Int, c: Char) =
      lines.mapIndexed { i, l -> if (i == line) l.substring(0, pos) + c + l.substring(pos) else l }

  private fun delete(lines: List<String>, line: Int, pos: Int) =
      lines.mapIndexed { i, l -> if (i == line) l.removeRange(pos, pos + 1) else l }

  private val valid: List<Pd010Fixtures.Mrz> by lazy {
    Pd010Fixtures.validMrz.also {
      assertEquals(Pd010Fixtures.counts.getValue("mrzValid"), it.size, "full PD-010 valid set")
      for (fx in it) {
        val p = Td1MrzParser.parse(fx.lines)
        assertTrue(p is Td1Result.Parsed && p.mrz.valid && key(p.mrz) == truthKey(fx), "${fx.id}: baseline")
      }
    }
  }

  @Test
  fun ac8_singleInsertAtEveryPositionOfEveryLine() {
    val perLine = Array(3) { Tally("line ${it + 1}") }
    val t0 = System.nanoTime()
    for (fx in valid) for (line in 0..2) for (pos in 0..30) for (c in STRAYS) {
      run(fx, insert(fx.lines, line, pos, c), perLine[line]) { "${fx.id} insert line ${line + 1} pos $pos" }
    }
    val ms = (System.nanoTime() - t0) / 1_000_000
    println("PD-027 AC8 single insert (fixtures=${valid.size}, strays=${STRAYS.size}, ${ms} ms):")
    perLine.forEach { println("  $it") }
    val total = perLine.sumOf { it.cases }
    assertEquals(valid.size * 3 * 31 * STRAYS.size, total)
    assertEquals(emptyList(), perLine.flatMap { it.wrongRepaired }, "WRONG MRZ (repaired)")
    assertEquals(0, perLine.sumOf { it.wrong })
    // No single-edit read takes the exact path, and every one is decided within the documented bound.
    assertEquals(0, perLine.sumOf { it.exactValidTruth + it.exactPd014Failure + it.wrong })
    assertTrue(perLine.all { it.maxTried <= Td1MrzLocator.SINGLE_EDIT_WORST_CASE })
    assertEquals(0, perLine.sumOf { it.budgetExhausted })
  }

  @Test
  fun ac8_singleDeleteAtEveryPositionOfEveryLine() {
    val perLine = Array(3) { Tally("line ${it + 1}") }
    val t0 = System.nanoTime()
    for (fx in valid) for (line in 0..2) for (pos in 0..29) {
      run(fx, delete(fx.lines, line, pos), perLine[line]) { "${fx.id} delete line ${line + 1} pos $pos" }
    }
    val ms = (System.nanoTime() - t0) / 1_000_000
    println("PD-027 AC8 single delete (fixtures=${valid.size}, ${ms} ms):")
    perLine.forEach { println("  $it") }
    assertEquals(valid.size * 3 * 30, perLine.sumOf { it.cases })
    assertEquals(emptyList(), perLine.flatMap { it.wrongRepaired }, "WRONG MRZ (repaired)")
    assertEquals(0, perLine.sumOf { it.wrong })
    assertEquals(0, perLine.sumOf { it.exactValidTruth + it.exactPd014Failure + it.wrong })
    assertTrue(perLine.all { it.maxTried <= Td1MrzLocator.SINGLE_EDIT_WORST_CASE })
    assertEquals(0, perLine.sumOf { it.budgetExhausted })
  }

  private data class Edit(val line: Int, val insert: Boolean, val pos: Int, val c: Char)

  private fun apply(lines: List<String>, e: Edit): List<String> {
    val len = lines[e.line].length
    return if (e.insert) insert(lines, e.line, e.pos % (len + 1), e.c)
    else delete(lines, e.line, e.pos % len)
  }

  /** The seeded double-edit sample, tallied by kind. Deterministic (same seed, same reads). */
  private fun doubleEditSweep(): Pair<Map<String, Tally>, Long> {
    val kinds = linkedMapOf(
        "insert+insert same line" to Tally("insert+insert same line"),
        "delete+delete same line" to Tally("delete+delete same line"),
        "insert+delete same line" to Tally("insert+delete same line"),
        "two lines" to Tally("two lines"),
    )
    val rnd = Random(DOUBLE_EDIT_SEED)
    val t0 = System.nanoTime()
    for (fx in valid) repeat(DOUBLE_EDITS_PER_FIXTURE) { k ->
      val l1 = rnd.nextInt(3)
      val sameLine = k % 2 == 0 // half on one line (lengths 28/30/32), half across two lines
      val l2 = if (sameLine) l1 else (l1 + 1 + rnd.nextInt(2)) % 3
      val e1 = Edit(l1, rnd.nextBoolean(), rnd.nextInt(32), ALPHABET[rnd.nextInt(ALPHABET.size)])
      val e2 = Edit(l2, rnd.nextBoolean(), rnd.nextInt(32), ALPHABET[rnd.nextInt(ALPHABET.size)])
      val damaged = apply(apply(fx.lines, e1), e2)
      val kind =
          when {
            !sameLine -> "two lines"
            e1.insert && e2.insert -> "insert+insert same line"
            !e1.insert && !e2.insert -> "delete+delete same line"
            else -> "insert+delete same line"
          }
      run(fx, damaged, kinds.getValue(kind)) { "${fx.id} double edit #$k ($kind)" }
    }
    return kinds to (System.nanoTime() - t0) / 1_000_000
  }

  /**
   * The double-edit sweep, computed once per test run and shared by every test that needs it.
   * JUnit 4 makes a new instance per test, so the cache lives in the companion. The sweep is
   * deterministic (fixed seed, fixtures loaded from disk) and its tallies are never mutated after
   * it completes, so the result does not depend on which test runs first. The time returned is
   * the one of the first (computing) call.
   */
  private fun sharedDoubleEditSweep(): Pair<Map<String, Tally>, Long> =
      sweepCache
          ?: synchronized(SWEEP_LOCK) { sweepCache ?: doubleEditSweep().also { sweepCache = it } }

  @Test
  fun ac8_doubleEdits_seededSample() {
    val (kinds, ms) = sharedDoubleEditSweep()
    println("PD-027 AC8 double edits (seed=$DOUBLE_EDIT_SEED, fixtures=${valid.size}, " +
        "perFixture=$DOUBLE_EDITS_PER_FIXTURE, ${ms} ms):")
    kinds.values.forEach { println("  $it") }
    assertEquals(valid.size * DOUBLE_EDITS_PER_FIXTURE, kinds.values.sumOf { it.cases })
    // AC8 on the repair path: 0 wrong MRZ.
    assertEquals(emptyList(), kinds.values.flatMap { it.wrongRepaired }, "WRONG MRZ (repaired)")
    // Exact path (insert+delete on one line nets 30 chars, PD-027 AC5: PD-014 result, no repair):
    // only there can a two-error read pass every check digit with other values: a known ICAO TD1
    // limit (ac8_icaoLimit_...), mitigated per D-27 (ac8_icaoLimit_exactPathWrongMrzAlone_...).
    for ((k, t) in kinds) if (k != "insert+delete same line") assertEquals(0, t.wrong, k)
    assertTrue(kinds.values.all { it.maxTried <= Td1MrzLocator.DEFAULT_MAX_REPAIR_CANDIDATES })
  }

  /**
   * KNOWN ICAO TD1 LIMIT, not a defect (accepted by the coordinator, 2026-12-08). Kept @Ignore'd as
   * the measurement of AC8 read literally ("double edits ... still with 0 wrong MRZs").
   *
   * Two edits on one line that cancel out in length (insert + delete = 30 chars) take the exact
   * PD-014 path by PD-027 AC5 (Td1MrzLocator.kt:168, `exactWindow(cleaned)?.let { ... }`), so no
   * repair gate applies. Fields no check digit covers (name line 3, issuing state, nationality, sex,
   * filler), or a check-digit collision, then give an MRZ that passes every check with other
   * values. Mitigation (D-27): an MRZ alone may propose but never confirms without a front
   * read, see [ac8_icaoLimit_exactPathWrongMrzAlone_neverConfirms_wrongIdConflictsWithFrontRead].
   */
  @Ignore("Known ICAO TD1 limit (accepted): same-line insert+delete keeps 30 chars and can pass every check; measurement only")
  @Test
  fun ac8_icaoLimit_sameLineInsertDeleteCanPassEveryCheckWithOtherValues() {
    val (kinds, _) = sharedDoubleEditSweep()
    assertEquals(0, kinds.values.sumOf { it.wrong })
  }

  /**
   * Mitigation of the ICAO limit above, per owner decision D-27 ("an MRZ alone may PROPOSE, never
   * CONFIRM"). For every exact-path MRZ of the double-edit sample that passes every check with
   * other values:
   * - fed alone (no front read) as 3 distinct analysis frames (`frame` 0, 1, 2), the ID is never
   *   `confirmed` (`proposed` is allowed: PD-026 AC2, the agent confirms per AC7);
   * - the MRZ's own ID and DOB fields ([NicopMrz.toIdentity]) are never `confirmed`;
   * - companion: when the MRZ carries a wrong ID and a CORRECT front read is also fed, the ID ends
   *   `uncertain` (conflict) with no value, never `confirmed`.
   * Counts only: how many reach `proposed` alone (the residual risk the agent's confirmation must
   * catch) and how many end `uncertain` with a front read.
   */
  @Test
  fun ac8_icaoLimit_exactPathWrongMrzAlone_neverConfirms_wrongIdConflictsWithFrontRead() {
    val (kinds, _) = sharedDoubleEditSweep()
    val samples = kinds.values.flatMap { it.exactWrongSamples }
    assertEquals(kinds.values.sumOf { it.exactWrongProtected + it.exactWrongUnprotectedOnly }, samples.size)
    val aloneStatus = sortedMapOf<String, Int>()
    var proposedAlone = 0
    var proposedAloneWrongId = 0
    var wrongIdCases = 0
    var wrongIdUncertainWithFront = 0
    var fieldIdConfirmed = 0
    var fieldDobConfirmed = 0
    val bad = mutableListOf<String>()
    for ((fx, m) in samples) {
      val (y, mo, d) = fx.referenceDate!!.split('-').map(String::toInt)
      val ref = CardDate(y, mo, d)
      // The ID the undamaged MRZ holds (null on the `identity-number-absent` fixture).
      val truthId = fx.str("identityNumber")
      val identity = NicopMrz.toIdentity(m, ref)
      if (identity.identityNumber.status == FieldStatus.CONFIRMED) fieldIdConfirmed++
      if (identity.dateOfBirth.status == FieldStatus.CONFIRMED) fieldDobConfirmed++

      // Alone: three distinct frames, each reading the same exact MRZ.
      val alone = IdConsensus()
      repeat(IdConsensus.DEFAULT_REQUIRED_READS) { f ->
        alone.onMrz(NicopMrz.toIdentity(m, ref), frame = f.toLong())
      }
      val st = alone.snapshot().status
      aloneStatus.merge(st.wire, 1, Int::plus)
      if (st == IdStatus.CONFIRMED) bad += "${fx.id}:alone-confirmed"
      if (st == IdStatus.PROPOSED) {
        proposedAlone++
        if (alone.value() != truthId) proposedAloneWrongId++
      }

      // Companion: a wrong ID in the MRZ against a correct front read.
      val mrzId = identity.identityNumber.value
      if (mrzId != null && truthId != null && mrzId != truthId) {
        wrongIdCases++
        val c = IdConsensus()
        repeat(IdConsensus.DEFAULT_REQUIRED_READS) { f ->
          c.onMrz(NicopMrz.toIdentity(m, ref), frame = f.toLong())
        }
        val s2 = c.onRead(IdSource.FRONT, truthId, frame = 0)
        if (s2.status == IdStatus.UNCERTAIN && c.value() == null && c.toField().value == null) {
          wrongIdUncertainWithFront++
        } else {
          bad += "${fx.id}:withFront-${s2.status.wire}"
        }
      }
    }
    println("PD-027 AC8 ICAO limit (D-27), exact-path wrong MRZs: samples=${samples.size} " +
        "alone x${IdConsensus.DEFAULT_REQUIRED_READS} frames idStatuses=$aloneStatus " +
        "proposedAlone=$proposedAlone (wrongId=$proposedAloneWrongId) " +
        "fieldIdConfirmed=$fieldIdConfirmed fieldDobConfirmed=$fieldDobConfirmed; " +
        "wrongIdCases=$wrongIdCases uncertainWithCorrectFront=$wrongIdUncertainWithFront")
    assertTrue(samples.isNotEmpty())
    assertTrue(wrongIdCases > 0, "the sample must hold wrong-ID cases")
    assertEquals(0, fieldIdConfirmed, "MRZ ID field confirmed without a front read")
    assertEquals(0, fieldDobConfirmed, "MRZ DOB field confirmed without a front read")
    assertEquals(emptyList(), bad.take(20), "${bad.size} cases")
    assertEquals(wrongIdCases, wrongIdUncertainWithFront)
  }

  companion object {
    /** Stray characters: filler, letter, digit, and the O/0 and I/1 OCR pairs. */
    private val STRAYS = listOf('<', 'K', '7', '0', 'O', 'I')
    private val ALPHABET = (('A'..'Z') + ('0'..'9') + '<').toList()
    private const val DOUBLE_EDIT_SEED = 20261208
    private const val DOUBLE_EDITS_PER_FIXTURE = 1000

    private val SWEEP_LOCK = Any()
    @Volatile private var sweepCache: Pair<Map<String, Tally>, Long>? = null
  }
}
