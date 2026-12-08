package pk.pakdraw.scanner.core.id

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue
import pk.pakdraw.scanner.core.model.FieldStatus
import pk.pakdraw.scanner.core.mrz.MrzIdentity
import pk.pakdraw.scanner.core.mrz.NicopMrz
import pk.pakdraw.scanner.core.mrz.Td1Locate
import pk.pakdraw.scanner.core.mrz.Td1MrzLocator
import pk.pakdraw.scanner.core.mrz.Td1Result
import pk.pakdraw.scanner.core.testing.Pd010Fixtures
import pk.pakdraw.scanner.core.text.CardDate

/**
 * PD-027 AC9 (dev tests): frame identity in [IdConsensus], a repaired MRZ as a supporting read,
 * and [NicopMrz] never confirming a repaired MRZ. PD-010 fictitious MRZs only.
 */
class IdConsensusFrameTest {

  private val fx = Pd010Fixtures.validMrz.first { it.str("identityNumber") != null }
  private val truth = fx.str("identityNumber")!!
  private val ref: CardDate =
      fx.referenceDate!!.split('-').map(String::toInt).let { (y, m, d) -> CardDate(y, m, d) }

  private fun exact(): MrzIdentity {
    val r = assertIs<Td1Locate.Exact>(Td1MrzLocator.locate(fx.lines))
    return NicopMrz.toIdentity(assertIs<Td1Result.Parsed>(r.result).mrz, ref)
  }

  private fun repaired(): MrzIdentity {
    for (pos in 0..30) for (c in listOf('<', 'K', '7')) {
      val damaged = fx.lines.mapIndexed { i, l -> if (i == 2) l.substring(0, pos) + c + l.substring(pos) else l }
      val r = Td1MrzLocator.locate(damaged)
      if (r is Td1Locate.Repaired) {
        val id = NicopMrz.toIdentity(r.mrz, ref)
        if (id.identityNumber.value == truth) return id
      }
    }
    error("no repaired sample")
  }

  private val other = truth.substring(0, 14) + ((truth.last() - '0' + 1) % 10)

  // --- Frame identity ---------------------------------------------------------------------------

  @Test
  fun sameFrameSameSourceCountsOnce() {
    val c = IdConsensus()
    repeat(3) { c.onRead(IdSource.FRONT, truth, frame = 7) }
    assertEquals(1, c.snapshot().agreeingReads)
    assertEquals(IdStatus.PENDING, c.snapshot().status)
    c.onRead(IdSource.FRONT, truth, frame = 8)
    c.onRead(IdSource.FRONT, truth, frame = 9)
    assertEquals(IdStatus.PROPOSED, c.snapshot().status)
    assertEquals(truth, c.value())
  }

  @Test
  fun sameFrameDifferentIdMakesThatFrameAmbiguous() {
    val c = IdConsensus()
    c.onRead(IdSource.FRONT, truth, frame = 1)
    c.onRead(IdSource.FRONT, other, frame = 1)
    assertEquals(IdStatus.UNCERTAIN, c.snapshot().status)
    assertNull(c.value())
  }

  @Test
  fun sameFrameKeyInAnotherSourceIsAnotherRead() {
    val c = IdConsensus()
    c.onRead(IdSource.FRONT, truth, frame = 3)
    c.onRead(IdSource.BACK, truth, frame = 3)
    assertEquals(IdStatus.CONFIRMED, c.snapshot().status)
  }

  @Test
  fun noFrameKeepsPd026BehaviourAndNegativeFramesAreRejected() {
    val c = IdConsensus()
    repeat(3) { c.onRead(IdSource.FRONT, truth) }
    assertEquals(IdStatus.PROPOSED, c.snapshot().status)
    assertFailsWith<IllegalArgumentException> { c.onRead(IdSource.FRONT, truth, frame = -5) }
    assertFailsWith<IllegalArgumentException> { c.onMrz(exact(), frame = -1) }
  }

  @Test
  fun resetForgetsFrames() {
    val c = IdConsensus()
    c.onRead(IdSource.FRONT, truth, frame = 1)
    c.reset()
    c.onRead(IdSource.FRONT, other, frame = 1)
    assertEquals(IdStatus.PENDING, c.snapshot().status)
    assertEquals(1, c.snapshot().agreeingReads)
  }

  /** Security LOW 3: a frame key fed again after its read left the window is not counted again. */
  @Test
  fun evictedFrameKeyIsStillRememberedUntilReset() {
    val c = IdConsensus()
    for (f in 0L..5L) c.onRead(IdSource.FRONT, truth, frame = f) // window 3 holds 3, 4, 5
    val before = c.snapshot()
    repeat(3) { c.onRead(IdSource.FRONT, truth, frame = 0) }
    assertEquals(before, c.snapshot())
    // Same for the MRZ: one result instance re-fed long after eviction.
    val m = IdConsensus()
    val first = exact()
    m.onMrz(first)
    for (f in 0L..5L) m.onMrz(exact(), frame = f)
    val snap = m.snapshot()
    m.onMrz(first)
    assertEquals(snap, m.snapshot())
    // The memory is bounded: a key older than SEEN_KEYS frames of that source counts again.
    val b = IdConsensus()
    for (f in 0L..IdConsensus.SEEN_KEYS.toLong()) b.onRead(IdSource.FRONT, truth, frame = f)
    b.onRead(IdSource.FRONT, other, frame = 0)
    assertEquals(IdStatus.UNCERTAIN, b.snapshot().status)
    // reset() forgets every key.
    c.reset()
    c.onRead(IdSource.FRONT, truth, frame = 0)
    assertEquals(1, c.snapshot().agreeingReads)
  }

  // --- Security MEDIUM 1: MRZ reads only through onMrz -----------------------------------------

  @Test
  fun onReadRejectsTheMrzSourceWithoutLeakingTheValue() {
    val c = IdConsensus()
    val e1 = assertFailsWith<IllegalArgumentException> { c.onRead(IdSource.MRZ, truth) }
    val e2 = assertFailsWith<IllegalArgumentException> {
      c.onRead(IdSource.MRZ, IdCandidateFinder.findInLines(listOf(truth)), frame = 1)
    }
    for (e in listOf(e1, e2)) {
      val msg = e.message ?: ""
      assertFalse(msg.any { it in '0'..'9' }, "message carries digits")
    }
    assertEquals(IdStatus.MISSING, c.snapshot().status)
    // The supported path for the MRZ.
    c.onMrz(exact(), frame = 0)
    assertEquals(setOf(IdSource.MRZ), c.snapshot().agreeingSources)
  }

  // --- Decision 2: BACK + MRZ of one back image -------------------------------------------------

  /**
   * A back whose only ID is in the MRZ yields no BACK read, whatever OCR does to spacing, so one
   * MRZ can never be its own second source. Fictitious PD-010 lines.
   */
  @Test
  fun backImageWhoseOnlyIdIsInTheMrzGivesNoBackRead() {
    for (m in Pd010Fixtures.mrz.filter { it.lines.size == 3 && it.lines[0].length == 30 }) {
      val l1 = m.lines[0]
      val variants = listOf(
          m.lines,
          // OCR splits the check digit from the optional data, or spaces every field.
          listOf(l1.substring(0, 15) + " " + l1.substring(15), m.lines[1], m.lines[2]),
          listOf(l1.replace("<", " <"), m.lines[1], m.lines[2]),
          listOf(l1.substring(0, 15) + "  " + l1.substring(15, 28) + " " + l1.substring(28)),
      )
      for (lines in variants) {
        assertEquals(IdCandidateFinder.Result.None, IdCandidateFinder.findInLines(lines), m.id)
        val c = IdConsensus()
        c.onRead(IdSource.BACK, IdCandidateFinder.findInLines(lines), frame = 0)
        assertEquals(IdStatus.MISSING, c.snapshot().status, m.id)
      }
    }
  }

  @Test
  fun printedIdOnTheBackStillReadsAndAgreesWithTheExactMrz() {
    val c = IdConsensus()
    val r = IdCandidateFinder.findInLines(listOf(truth.replace("-", "")))
    assertIs<IdCandidateFinder.Result.Found>(r)
    c.onRead(IdSource.BACK, r, frame = 0)
    c.onMrz(exact(), frame = 0)
    assertEquals(IdStatus.CONFIRMED, c.snapshot().status)
    // A wrong MRZ (ICAO double-edit case) disagrees with the printed ID: uncertain.
    val w = IdConsensus()
    w.onRead(IdSource.BACK, IdCandidateFinder.findInLines(listOf(other)), frame = 0)
    w.onMrz(exact(), frame = 0)
    assertEquals(IdStatus.UNCERTAIN, w.snapshot().status)
    assertNull(w.value())
    assertFalse(IdCandidateFinder.looksLikeMrzLine(truth))
    assertFalse(IdCandidateFinder.looksLikeMrzLine("IDENTITY NUMBER 9999912345671"))
  }

  // --- Repaired MRZ: supporting read ------------------------------------------------------------

  @Test
  fun repairedMrzWithFrameKeysAcrossManyFramesStaysPending() {
    val c = IdConsensus()
    for (f in 0L until 10L) c.onMrz(repaired(), frame = f)
    val snap = c.snapshot()
    assertEquals(IdStatus.PENDING, snap.status)
    assertNull(c.value())
    assertNull(c.toField().value)
    assertEquals(FieldStatus.UNCERTAIN, c.toField().status)
  }

  @Test
  fun repairedMrzConfirmsOnlyWithAFrontRead() {
    val front = IdConsensus()
    front.onMrz(repaired(), frame = 0)
    front.onRead(IdSource.FRONT, truth, frame = 0)
    assertEquals(IdStatus.CONFIRMED, front.snapshot().status)
    assertEquals(setOf(IdSource.FRONT, IdSource.MRZ), front.snapshot().agreeingSources)
    // Back + repaired MRZ: the back alone counts, the repaired MRZ is no second source (AC9: a
    // front read must agree).
    val back = IdConsensus()
    back.onMrz(repaired(), frame = 0)
    back.onRead(IdSource.BACK, truth, frame = 0)
    assertEquals(IdStatus.PENDING, back.snapshot().status)
  }

  @Test
  fun repairedMrzContradictingAFrontWindowMakesItUncertain() {
    val c = IdConsensus()
    for (f in 0L..2L) c.onRead(IdSource.FRONT, other, frame = f)
    assertEquals(IdStatus.PROPOSED, c.snapshot().status)
    c.onMrz(repaired(), frame = 3)
    assertEquals(IdStatus.UNCERTAIN, c.snapshot().status)
    assertNull(c.value())
  }

  @Test
  fun repairedMrzNeverAddsToTheFrontCountOrMakesFrontProposedEarlier() {
    val c = IdConsensus()
    c.onRead(IdSource.FRONT, truth, frame = 0)
    // One front read + repaired MRZ is confirmed (two sources agree), but two repaired MRZs and
    // no front read stay pending.
    val m = IdConsensus()
    m.onMrz(repaired(), frame = 0)
    m.onMrz(repaired(), frame = 1)
    assertEquals(IdStatus.PENDING, m.snapshot().status)
    assertEquals(2, m.snapshot().agreeingReads)
    assertEquals(IdStatus.PENDING, c.snapshot().status)
  }

  @Test
  fun sameMrzInstanceFedTwiceIsOneRead_exactOrRepaired() {
    for (id in listOf(exact(), repaired())) {
      val c = IdConsensus()
      repeat(5) { c.onMrz(id) }
      assertEquals(1, c.snapshot().agreeingReads, id.toString())
    }
  }

  @Test
  fun exactReadOfAFrameOutranksItsRepairedCopy() {
    val c = IdConsensus()
    c.onMrz(repaired(), frame = 0)
    c.onMrz(exact(), frame = 0)
    assertEquals(1, c.snapshot().agreeingReads)
    // The frame now holds a primary MRZ read: exact MRZ behaviour (see below) applies.
    c.onMrz(exact(), frame = 1)
    c.onMrz(exact(), frame = 2)
    assertEquals(IdStatus.PROPOSED, c.snapshot().status)
  }

  // --- Front parse fed twice ---------------------------------------------------------------------

  @Test
  fun frontParseFedTwiceIsOneRead() {
    val parse = pk.pakdraw.scanner.core.front.FrontParser().parse(
        pk.pakdraw.scanner.core.testing.SyntheticFronts.all.first { "clean" in it.variants }.blocks)
    val c = IdConsensus()
    repeat(3) { parse.feed(c) }
    assertEquals(1, c.snapshot().agreeingReads)
    assertEquals(IdStatus.PENDING, c.snapshot().status)
    // With explicit frames, the caller decides (three frames of the same image).
    val d = IdConsensus()
    for (f in 0L..2L) parse.feed(d, frame = f)
    assertEquals(IdStatus.PROPOSED, d.snapshot().status)
  }

  // --- NicopMrz ---------------------------------------------------------------------------------

  @Test
  fun repairedMrzFieldsAreUncertain_exactAreProposed() {
    val r = repaired()
    assertTrue(r.repaired)
    for (f in listOf(r.identityNumber, r.dateOfBirth, r.dateOfExpiry, r.sex, r.name)) {
      if (f.value != null) {
        assertEquals(FieldStatus.UNCERTAIN, f.status)
        assertEquals(NicopMrz.CONFIDENCE_REPAIRED_MRZ, f.confidence)
      }
    }
    val e = exact()
    assertFalse(e.repaired)
    // D-27: an exact MRZ alone is proposed at field level, never confirmed.
    for (f in listOf(e.identityNumber, e.dateOfBirth, e.dateOfExpiry, e.sex, e.name)) {
      if (f.value != null) assertEquals(FieldStatus.PROPOSED, f.status)
    }
    assertFalse(r.toString().contains(truth.substring(0, 5)))
    assertTrue(r.toString().contains("repaired=true"))
  }

  // --- Exact MRZ alone (owner decision D-27: may propose, never confirm) ------------------------

  /**
   * D-27 with PD-026 AC2: three distinct frames of an exact, check-valid MRZ give `proposed`
   * (the agent confirms it, PD-026 AC7), never `confirmed` without a front read, however many
   * frames.
   */
  @Test
  fun exactMrzAloneAcrossNFramesIsProposedNeverConfirmed() {
    val c = IdConsensus()
    for (f in 0L..2L) c.onMrz(exact(), frame = f)
    assertEquals(IdStatus.PROPOSED, c.snapshot().status)
    assertEquals(FieldStatus.PROPOSED, c.toField().status)
    for (f in 3L..20L) c.onMrz(exact(), frame = f)
    assertEquals(IdStatus.PROPOSED, c.snapshot().status)
    // One frame alone: pending.
    val one = IdConsensus()
    one.onMrz(exact(), frame = 0)
    assertEquals(IdStatus.PENDING, one.snapshot().status)
    // One exact MRZ + a front read: confirmed (PD-026 AC3), unchanged.
    val d = IdConsensus()
    d.onMrz(exact(), frame = 0)
    d.onRead(IdSource.FRONT, truth, frame = 0)
    assertEquals(IdStatus.CONFIRMED, d.snapshot().status)
  }

  // --- D-27: confirmed needs a second source (fields other than the ID) -------------------------

  @Test
  fun dobIsConfirmedOnlyWhenFrontAndMrzAgree() {
    val mrzDob = exact().dateOfBirth
    assertEquals(FieldStatus.PROPOSED, mrzDob.status)
    val dob = mrzDob.value!!
    val front = pk.pakdraw.scanner.core.model.Field(dob, 0.9, FieldStatus.PROPOSED,
        pk.pakdraw.scanner.core.model.FieldSource.FRONT)
    val R = pk.pakdraw.scanner.core.fusion.FieldReconciler
    // Front + exact MRZ agree: two sources → confirmed.
    assertEquals(FieldStatus.CONFIRMED, R.reconcile(front, mrzDob).field.status)
    // Two front captures agree: one source → proposed.
    assertEquals(FieldStatus.PROPOSED, R.reconcile(front, front.copy(confidence = 0.8)).field.status)
    // Front + repaired MRZ (uncertain): not two solid sources → proposed.
    assertEquals(FieldStatus.PROPOSED, R.reconcile(front, repaired().dateOfBirth).field.status)
    // A fused result reconciled again with the MRZ does not count the MRZ twice as a new source.
    val fusedFront = front.copy(source = pk.pakdraw.scanner.core.model.FieldSource.FUSED)
    assertEquals(FieldStatus.PROPOSED, R.reconcile(fusedFront, mrzDob).field.status)
    // Disagreement: conflict, no value.
    val other = front.copy(value = CardDate(dob.year - 1, dob.month, dob.day))
    val out = R.reconcile(other, mrzDob)
    assertTrue(out.conflict)
    assertNull(out.field.value)
  }
}
