package pk.pakdraw.scanner.core.mrz

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import pk.pakdraw.scanner.core.id.IdConsensus
import pk.pakdraw.scanner.core.id.IdSource
import pk.pakdraw.scanner.core.id.IdStatus
import pk.pakdraw.scanner.core.model.FieldStatus
import pk.pakdraw.scanner.core.testing.Pd010Fixtures
import pk.pakdraw.scanner.core.text.CardDate

/**
 * PD-027 AC9 (SR-M4): a `repaired` MRZ alone never makes the ID or the DOB `proposed` (it needs a
 * front read to agree, PD-026), and the same repaired MRZ from one frame counts as one read, never
 * three. Repaired MRZs come from the PD-010 valid set (`mrz.json`) with one stray character, every
 * `Td1Locate.Repaired` outcome of the AC8 single-insert sweep on lines 1, 2 and 3.
 *
 * The 3 AC9 tests first pinned with @Ignore (defects) run since the android-native-dev fix (2026-12-08).
 */
class RepairedMrzConsensusTest {

  private class Sample(val fx: Pd010Fixtures.Mrz, val mrz: Td1Mrz, val line: Int) {
    override fun toString() = "${fx.id} line ${line + 1}"
  }

  private fun ref(fx: Pd010Fixtures.Mrz): CardDate {
    val (y, m, d) = fx.referenceDate!!.split('-').map(String::toInt)
    return CardDate(y, m, d)
  }

  /** Every repaired outcome of single inserts (6 strays, every position, every line). */
  private val repaired: List<Sample> by lazy {
    val out = ArrayList<Sample>()
    for (fx in Pd010Fixtures.validMrz) for (line in 0..2) for (pos in 0..30) {
      for (c in listOf('<', 'K', '7', '0', 'O', 'I')) {
        val damaged =
            fx.lines.mapIndexed { i, l -> if (i == line) l.substring(0, pos) + c + l.substring(pos) else l }
        val r = Td1MrzLocator.locate(damaged)
        if (r is Td1Locate.Repaired) out += Sample(fx, r.mrz, line)
      }
    }
    out
  }

  /** Repaired samples whose MRZ holds a 13-digit ID (all but the `identity-number-absent` fixture). */
  private fun withId(): List<Pair<Sample, MrzIdentity>> =
      repaired.map { it to NicopMrz.toIdentity(it.mrz, ref(it.fx)) }
          .filter { it.second.identityNumber.value != null }

  @Test
  fun samplesCoverEveryLine() {
    val perLine = IntArray(3)
    for (s in repaired) perLine[s.line]++
    println("PD-027 AC9 repaired samples: total=${repaired.size} line1=${perLine[0]} line2=${perLine[1]} line3=${perLine[2]} withId=${withId().size}")
    assertTrue(perLine.all { it > 0 })
  }

  /** One repaired MRZ fed once to a fresh consensus: one read, `pending`, no value. PASSES. */
  @Test
  fun ac9_oneRepairedMrz_fedOnce_isOneRead_neverProposed() {
    for ((s, identity) in withId()) {
      val c = IdConsensus()
      val snap = c.onMrz(identity)
      assertEquals(1, snap.agreeingReads, "$s")
      assertEquals(IdStatus.PENDING, snap.status, "$s")
      assertNull(c.value(), "$s")
      assertNull(c.toField().value, "$s")
    }
  }

  /** With an agreeing front read the ID may be confirmed; with a different one it is uncertain. PASSES. */
  @Test
  fun ac9_repairedMrzNeedsAFrontReadToAgree() {
    for ((s, identity) in withId()) {
      val truth = s.fx.str("identityNumber")!!
      val agree = IdConsensus()
      agree.onMrz(identity)
      val snap = agree.onRead(IdSource.FRONT, truth)
      assertEquals(IdStatus.CONFIRMED, snap.status, "$s")
      assertEquals(truth, agree.value(), "$s")

      val other = truth.substring(0, 14) + ((truth.last() - '0' + 1) % 10)
      val conflict = IdConsensus()
      conflict.onMrz(identity)
      assertEquals(IdStatus.UNCERTAIN, conflict.onRead(IdSource.FRONT, other).status, "$s")
      assertNull(conflict.value(), "$s")
    }
  }

  /**
   * "The same repaired MRZ from one frame counts as one read, never three": one frame's result
   * delivered three times (e.g. re-emitted by the analyzer, or fed once per MRZ line).
   *
   * BUG PD-027-AC9-one-frame: IdConsensus.kt:115 (`onMrz`) pushes every call as a new MRZ read; it
   * has no frame identity and no rule for repaired MRZs, so 3 calls give 3 agreeing reads and
   * `proposed` with no front read. Nothing in scanner-core (or the app module, which does not call
   * `onMrz` yet) enforces one read per frame.
   */
  @Test
  fun ac9_sameRepairedMrzFromOneFrame_countsAsOneRead_neverThree() {
    for ((s, identity) in withId()) {
      val c = IdConsensus()
      repeat(3) { c.onMrz(identity) }
      val snap = c.snapshot()
      assertEquals(1, snap.agreeingReads, "$s")
      assertTrue(snap.status != IdStatus.PROPOSED && snap.status != IdStatus.CONFIRMED, "$s")
    }
  }

  /**
   * "A repaired MRZ alone never makes the ID proposed": three frames, each locating and repairing
   * the same MRZ, and no front read.
   *
   * BUG PD-027-AC9-mrz-alone: IdConsensus.kt:115 treats a repaired MRZ like an exact one (the
   * `corrected` flag only lowers the confidence), so N = 3 MRZ reads reach `proposed` without a
   * front read.
   */
  @Test
  fun ac9_repairedMrzAlone_acrossFrames_neverProposesTheId() {
    for ((s, _) in withId()) {
      val c = IdConsensus()
      repeat(3) { c.onMrz(NicopMrz.toIdentity(s.mrz, ref(s.fx))) }
      val st = c.snapshot().status
      assertTrue(st != IdStatus.PROPOSED && st != IdStatus.CONFIRMED, "$s: ${st.wire}")
      assertNull(c.toField().value, "$s")
    }
  }

  /**
   * "A repaired MRZ alone never makes the DOB proposed".
   *
   * BUG PD-027-AC9-dob: NicopMrz.kt:78-79 maps the DOB of every check-valid MRZ, repaired or not,
   * to `confirmed` (only `corrected` is set, and only when line 2 was repaired). The ID field of
   * [MrzIdentity] is `confirmed` too (NicopMrz.kt:76); the existing
   * Td1MrzLocatorTest.repairedMrzConfirmsAndMarksRepairedLinesCorrected asserts that behaviour.
   */
  @Test
  fun ac9_repairedMrzAlone_neverMakesTheDobProposed() {
    for (s in repaired) {
      val dob = NicopMrz.toIdentity(s.mrz, ref(s.fx)).dateOfBirth
      assertTrue(dob.status != FieldStatus.PROPOSED && dob.status != FieldStatus.CONFIRMED, "$s: ${dob.status.wire}")
    }
  }

  /** Current behaviour, measured (counts only) so the defects above carry numbers. */
  @Test
  fun ac9_measureCurrentBehaviour() {
    var threeCallsProposed = 0
    var threeCallsReads3 = 0
    var dobSolid = 0
    var idFieldConfirmed = 0
    val samples = withId()
    for ((s, identity) in samples) {
      val c = IdConsensus()
      repeat(3) { c.onMrz(identity) }
      val snap = c.snapshot()
      if (snap.status == IdStatus.PROPOSED || snap.status == IdStatus.CONFIRMED) threeCallsProposed++
      if (snap.agreeingReads == 3) threeCallsReads3++
      if (identity.identityNumber.status == FieldStatus.CONFIRMED) idFieldConfirmed++
    }
    for (s in repaired) {
      val dob = NicopMrz.toIdentity(s.mrz, ref(s.fx)).dateOfBirth
      if (dob.status == FieldStatus.PROPOSED || dob.status == FieldStatus.CONFIRMED) dobSolid++
    }
    println("PD-027 AC9 current behaviour: repairedWithId=${samples.size} " +
        "threeOnMrzCalls->proposedOrConfirmed=$threeCallsProposed agreeingReads==3:$threeCallsReads3 " +
        "mrzIdentityIdConfirmed=$idFieldConfirmed; repaired=${repaired.size} dobProposedOrConfirmed=$dobSolid")
  }
}
