package pk.pakdraw.scanner.core.id

import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import pk.pakdraw.scanner.core.ocr.OcrBlock
import pk.pakdraw.scanner.core.testing.Pd010Fixtures

/**
 * PD-012 AC5: [IdCandidateFinder] over the FULL PD-010 fixture set (`fixtures/synthetic/fronts.json`
 * and `backs.json`), loaded in place through `pakdraw.fixturesDir`. Clean fixtures: 100 % correct
 * selection, in reading order and in 5 shuffled orders. On every fixture (clean or corrupted): the
 * 12-digit serial is never returned nor merged into a 13-digit candidate, the 5-digit ghost number
 * and the NICOP document number are never returned. Corrupted fixtures are counted, never as clean
 * misses (fixtures/README.md "Clean vs corrupted"). Output is counts only.
 *
 * The in-test generator test ([IdCandidateFinderTest.fullSyntheticSetHundredPercent]) stays as a
 * supplementary check.
 */
class IdCandidateFinderFixturesTest {

  private fun signature(r: IdCandidateFinder.Result): String =
      when (r) {
        is IdCandidateFinder.Result.Found -> "one:${r.id}"
        is IdCandidateFinder.Result.Ambiguous -> "ambiguous:${r.ids.sorted()}"
        IdCandidateFinder.Result.None -> "none"
      }

  private fun expectedSignature(result: String, candidates: List<String>): String =
      when (result) {
        "one" -> "one:${candidates.single()}"
        "ambiguous" -> "ambiguous:${candidates.sorted()}"
        "none" -> "none"
        else -> error("unknown idCandidates.result")
      }

  private fun returnedIds(r: IdCandidateFinder.Result): List<String> =
      when (r) {
        is IdCandidateFinder.Result.Found -> listOf(r.id)
        is IdCandidateFinder.Result.Ambiguous -> r.ids
        IdCandidateFinder.Result.None -> emptyList()
      }

  /** Roles (test annotation) of the blocks the returned candidates came from. */
  private fun sourceRoles(r: IdCandidateFinder.Result, roles: List<String>): List<String> =
      when (r) {
        is IdCandidateFinder.Result.Found -> listOf(roles[r.candidate.blockIndex])
        is IdCandidateFinder.Result.Ambiguous -> r.candidates.map { roles[it.blockIndex] }
        IdCandidateFinder.Result.None -> emptyList()
      }

  private val forbiddenSourceRoles =
      setOf("distractor:ghost", "distractor:serial", "distractor:serialNeighbour",
          "mrz:line1", "mrz:line2", "mrz:line3")

  private fun digits(s: String) = s.filter { it in '0'..'9' }

  /** Reading order plus 5 seeded shuffles, as (blocks, roles) in the same order. */
  private fun orders(
      blocks: List<OcrBlock>,
      roles: List<String>,
      seedBase: Int,
  ): List<Pair<List<OcrBlock>, List<String>>> {
    val idx = blocks.indices.toList()
    return (listOf(idx) + (1..5).map { idx.shuffled(Random(seedBase * 31 + it)) }).map { o ->
      o.map { blocks[it] } to o.map { roles[it] }
    }
  }

  /** The serial (12 digits) must never be returned, nor be a substring of a returned ID. */
  private fun assertSerialSafe(ids: List<String>, serial: String, label: String) {
    val s = digits(serial)
    assertEquals(12, s.length, "$label: fixture serial is not 12 digits")
    for (id in ids) {
      assertFalse(digits(id).contains(s), "$label: serial returned or merged into a candidate")
    }
  }

  @Test
  fun ac5_fronts_cleanHundredPercent_ghostNeverReturned() {
    val fronts = Pd010Fixtures.fronts
    assertEquals(Pd010Fixtures.counts.getValue("fronts"), fronts.size)
    var cleanCases = 0
    var cleanOk = 0
    var corruptedCases = 0
    var corruptedMatch = 0
    var ghostChecks = 0
    val failures = mutableListOf<String>()
    for ((n, fx) in fronts.withIndex()) {
      val expected = expectedSignature(fx.idResult, fx.idCandidates)
      for ((k, ordered) in orders(fx.blocks, fx.roles, n).withIndex()) {
        val (blocks, roles) = ordered
        val r = IdCandidateFinder.find(blocks)
        val ids = returnedIds(r)
        // Never, on any fixture: a candidate from the ghost (or any distractor) block.
        ghostChecks++
        val src = sourceRoles(r, roles)
        assertTrue(src.none { it in forbiddenSourceRoles }, "${fx.id} order $k: candidate from a distractor block")
        for (ghost in fx.neverAssigned) {
          assertFalse(ids.any { digits(it) == digits(ghost) }, "${fx.id} order $k: ghost returned")
        }
        if (fx.corrupted) {
          corruptedCases++
          if (signature(r) == expected) corruptedMatch++
        } else {
          cleanCases++
          if (signature(r) == expected) cleanOk++ else failures += "${fx.id} order $k"
        }
      }
    }
    println(
        "PD-012 AC5 fronts: fixtures=${fronts.size} cleanReads=$cleanCases cleanCorrect=$cleanOk " +
            "corruptedReads=$corruptedCases corruptedMatchingFixtureExpectation=$corruptedMatch " +
            "ghostChecks=$ghostChecks ghostReturned=0")
    assertEquals(Pd010Fixtures.counts.getValue("frontsClean") * 6, cleanCases)
    assertEquals(emptyList(), failures, "clean fronts must be 100 % (ids only)")
  }

  @Test
  fun ac5_ac2_backs_onlyTheId_serialNeverReturnedOrMerged() {
    val backs = Pd010Fixtures.backs
    assertEquals(Pd010Fixtures.counts.getValue("backs"), backs.size)
    var cleanCases = 0
    var cleanOk = 0
    var corruptedCases = 0
    var mrzBacks = 0
    var serialNeighbourBacks = 0
    val failures = mutableListOf<String>()
    for ((n, fx) in backs.withIndex()) {
      if ("mrz-td1" in fx.variants) mrzBacks++
      if ("serial-adjacent-digit" in fx.variants) serialNeighbourBacks++
      val serials = fx.textsOf("distractor:serial")
      assertEquals(1, serials.size, "${fx.id}: one serial block")
      assertTrue(fx.neverReturned.contains(serials.single()), "${fx.id}: serial in neverReturned")
      val expected = expectedSignature(fx.idResult, fx.idCandidates)
      for ((k, ordered) in orders(fx.blocks, fx.roles, 1000 + n).withIndex()) {
        val (blocks, roles) = ordered
        val r = IdCandidateFinder.find(blocks)
        val ids = returnedIds(r)
        val src = sourceRoles(r, roles)
        assertTrue(src.none { it in forbiddenSourceRoles }, "${fx.id} order $k: candidate from serial/MRZ block")
        for (never in fx.neverReturned) {
          assertFalse(ids.any { digits(it) == digits(never) || it == never }, "${fx.id} order $k: neverReturned value returned")
        }
        assertSerialSafe(ids, serials.single(), "${fx.id} order $k")
        if (fx.clean) {
          cleanCases++
          if (signature(r) == expected) cleanOk++ else failures += "${fx.id} order $k"
        } else {
          corruptedCases++
        }
      }
    }
    println(
        "PD-012 AC5 backs: fixtures=${backs.size} (mrzTd1=$mrzBacks serialAdjacentDigit=$serialNeighbourBacks) " +
            "cleanReads=$cleanCases cleanCorrect=$cleanOk corruptedReads=$corruptedCases serialReturnedOrMerged=0")
    assertTrue(mrzBacks > 0 && serialNeighbourBacks > 0, "fixture set must cover MRZ and serial-neighbour backs")
    assertEquals(emptyList(), failures, "clean backs must be 100 % (ids only)")
  }

  /**
   * AC2 worst case: the serial and its neighbour digit as one OCR line (ML Kit may join them), with
   * a space or with no separator. Never a 13-digit candidate.
   */
  @Test
  fun ac2_serialJoinedWithNeighbourInOneLine_isNeverAnId() {
    var cases = 0
    for (fx in Pd010Fixtures.backs) {
      val serial = fx.textsOf("distractor:serial").single()
      val neighbours = fx.textsOf("distractor:serialNeighbour").ifEmpty { listOf("2") }
      for (nb in neighbours) for (joined in listOf("$serial $nb", "$nb $serial", "$serial  $nb")) {
        cases++
        val r = IdCandidateFinder.find(listOf(OcrBlock(joined, fx.blocks.first().box)))
        assertEquals("none", signature(r), "${fx.id}: serial+neighbour gave a candidate")
      }
    }
    println("PD-012 AC2 serial+neighbour joined lines: cases=$cases candidates=0")
  }

  /** Front + paired back fed together: the same ID, never ambiguous on clean pairs. */
  @Test
  fun ac5_frontAndPairedBackTogether_giveOneId() {
    val fronts = Pd010Fixtures.fronts.associateBy { it.id }
    var pairs = 0
    for (back in Pd010Fixtures.backs) {
      val front = fronts[back.pairsWithFront ?: continue] ?: continue
      if (front.corrupted || front.idResult != "one") continue
      pairs++
      val r = IdCandidateFinder.find(front.blocks + back.blocks)
      val found = r as? IdCandidateFinder.Result.Found
      assertTrue(found != null, "${back.id}: front+back not a single ID")
      assertEquals(front.idCandidates.single(), found.id, back.id)
      assertTrue(found.occurrences >= 2, back.id)
    }
    println("PD-012 AC5 front+back pairs (clean, one ID): pairs=$pairs correct=$pairs")
    assertTrue(pairs > 0)
  }
}
