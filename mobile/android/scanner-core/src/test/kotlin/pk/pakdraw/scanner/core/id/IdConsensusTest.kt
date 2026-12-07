package pk.pakdraw.scanner.core.id

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import pk.pakdraw.scanner.core.model.FieldSource
import pk.pakdraw.scanner.core.model.FieldStatus
import pk.pakdraw.scanner.core.mrz.MrzIdentity
import pk.pakdraw.scanner.core.mrz.NicopMrz
import pk.pakdraw.scanner.core.mrz.Td1MrzParser
import pk.pakdraw.scanner.core.mrz.Td1Result
import pk.pakdraw.scanner.core.testing.SyntheticCards
import pk.pakdraw.scanner.core.testing.SyntheticMrz
import pk.pakdraw.scanner.core.text.CardDate

/**
 * PD-026. Every ID is fictitious (99999- prefix). Reads go through [IdCandidateFinder] on
 * synthetic card text so the misreads are ones the finder really returns as `Found`.
 */
class IdConsensusTest {

  private val ref = CardDate(2026, 12, 7)
  private val truths = SyntheticCards.PEOPLE.map { it.id }

  private fun found(id: String, style: SyntheticCards.IdStyle = SyntheticCards.IdStyle.DASHED) =
      IdCandidateFinder.findInLines(listOf("Identity Number", SyntheticCards.styleId(id, style)))

  private fun digits(id: String) = id.filter { it in '0'..'9' }

  private fun canon(d: String) = d.substring(0, 5) + "-" + d.substring(5, 12) + "-" + d.substring(12)

  /**
   * PD-026 AC5 misreads that still form a valid 13-digit ID: one digit substituted (every
   * position), two adjacent digits transposed, one digit dropped and one added elsewhere.
   * The 99999 prefix is kept so the data stays fictitious.
   */
  private fun misreads(truth: String): List<String> {
    val d = digits(truth)
    val out = LinkedHashSet<String>()
    for (i in 5 until 13) {
      val sub = d.toCharArray().also { it[i] = '0' + (it[i] - '0' + 1) % 10 }
      out.add(String(sub))
    }
    for (i in 5 until 12) {
      if (d[i] == d[i + 1]) continue
      val t = d.toCharArray().also { val x = it[i]; it[i] = it[i + 1]; it[i + 1] = x }
      out.add(String(t))
    }
    for (drop in 5 until 13) for (add in 5 until 13) {
      val dropped = d.removeRange(drop, drop + 1)
      val extra = if (dropped[add - 1] == '9') '0' else '9'
      out.add(dropped.substring(0, add) + extra + dropped.substring(add))
    }
    out.remove(d)
    return out.map(::canon).also { list -> list.forEach { check(it.startsWith("99999-")) } }
  }

  private fun mrzIdentity(id: String, corruptComposite: Boolean = false): MrzIdentity {
    var lines = SyntheticMrz.build(optional1 = digits(id) + "<")
    if (corruptComposite) lines = SyntheticMrz.corruptOnlyCheck(lines, 1, 29)
    val mrz = (Td1MrzParser.parse(lines) as Td1Result.Parsed).mrz
    return NicopMrz.toIdentity(mrz, ref)
  }

  /** The one invariant: anything proposed or confirmed is the true ID. */
  private fun assertNeverWrong(c: IdConsensus, truth: String, label: String) {
    val st = c.snapshot().status
    if (st == IdStatus.PROPOSED || st == IdStatus.CONFIRMED) {
      assertEquals(truth, c.value(), "wrong ID reached ${st.wire}: $label")
    } else {
      assertNull(c.value(), label)
      assertNull(c.toField().value, label)
    }
  }

  @Test
  fun singleUnambiguousReadIsPendingNotProposed() {
    val c = IdConsensus()
    val snap = c.onRead(IdSource.FRONT, found(truths[0]))
    assertEquals(IdStatus.PENDING, snap.status)
    assertEquals(1, snap.agreeingReads)
    assertNull(c.value())
    val f = c.toField()
    assertEquals(FieldStatus.UNCERTAIN, f.status)
    assertNull(f.value)
  }

  @Test
  fun nAgreeingReadsArePropose() {
    val c = IdConsensus()
    c.onRead(IdSource.FRONT, found(truths[0]))
    c.onRead(IdSource.FRONT, found(truths[0], SyntheticCards.IdStyle.URDU_DIGITS))
    val snap = c.onRead(IdSource.FRONT, found(truths[0], SyntheticCards.IdStyle.PLAIN))
    assertEquals(IdStatus.PROPOSED, snap.status)
    assertEquals(3, snap.agreeingReads)
    assertEquals(setOf(IdSource.FRONT), snap.agreeingSources)
    val f = c.toField()
    assertEquals(FieldStatus.PROPOSED, f.status)
    assertEquals(truths[0], f.value)
    assertEquals(FieldSource.FRONT, f.source)
  }

  @Test
  fun singleReadConsensusIsRejected() {
    assertFailsWith<IllegalArgumentException> { IdConsensus(requiredReads = 1) }
    assertFailsWith<IllegalArgumentException> { IdConsensus(requiredReads = 3, window = 2) }
  }

  /** AC5 + AC2: misread first, last, in the middle or alone, over every generated misread. */
  @Test
  fun misreadSequencesNeverProposeAWrongId() {
    var sequences = 0
    var proposedOrConfirmed = 0
    val n = IdConsensus.DEFAULT_REQUIRED_READS
    for (truth in truths) {
      for (bad in misreads(truth)) {
        val windowSized =
            mapOf(
                "first" to listOf(bad) + List(n - 1) { truth },
                "last" to List(n - 1) { truth } + bad,
                "middle" to listOf(truth, bad, truth),
                "alone" to listOf(bad),
            )
        for ((label, seq) in windowSized) {
          val c = IdConsensus()
          for (id in seq) {
            c.onRead(IdSource.FRONT, found(id))
            assertNeverWrong(c, truth, label)
          }
          val end = c.snapshot().status
          assertTrue(end == IdStatus.UNCERTAIN || end == IdStatus.PENDING, "$label ended $end")
          sequences++
        }
        // Longer streams: the misread is pushed out, and only the truth may be proposed.
        for (seq in listOf(listOf(bad) + List(2 * n) { truth }, List(n) { truth } + bad + List(n) { truth })) {
          val c = IdConsensus()
          for (id in seq) {
            c.onRead(IdSource.FRONT, found(id))
            assertNeverWrong(c, truth, "stream")
          }
          if (c.snapshot().status == IdStatus.PROPOSED) proposedOrConfirmed++
          sequences++
        }
      }
    }
    assertTrue(sequences > 500, "covered $sequences sequences")
    assertTrue(proposedOrConfirmed > 0, "streams recover to the true ID")
  }

  @Test
  fun alternatingReadsStayUncertain() {
    val truth = truths[1]
    for (bad in misreads(truth).take(20)) {
      val c = IdConsensus()
      for (k in 0 until 12) {
        val snap = c.onRead(IdSource.FRONT, found(if (k % 2 == 0) truth else bad))
        if (k >= 1) assertEquals(IdStatus.UNCERTAIN, snap.status)
        assertNeverWrong(c, truth, "alternating")
      }
      assertNull(c.toField().value)
    }
  }

  @Test
  fun frontAndValidMrzAgreeingIsConfirmed() {
    val truth = truths[0]
    val c = IdConsensus()
    c.onRead(IdSource.FRONT, found(truth))
    val snap = c.onMrz(mrzIdentity(truth))
    // Two independent sources agree: confirmed without waiting for N front frames.
    assertEquals(IdStatus.CONFIRMED, snap.status)
    assertEquals(setOf(IdSource.FRONT, IdSource.MRZ), snap.agreeingSources)
    val f = c.toField()
    assertEquals(FieldStatus.CONFIRMED, f.status)
    assertEquals(FieldSource.FUSED, f.source)
    assertEquals(truth, f.value)
  }

  @Test
  fun frontMrzDisagreementIsUncertainAndNeitherWins() {
    val truth = truths[0]
    for (bad in misreads(truth)) {
      // Front proposed (N reads), then the MRZ disagrees.
      val c = IdConsensus()
      repeat(IdConsensus.DEFAULT_REQUIRED_READS) { c.onRead(IdSource.FRONT, found(truth)) }
      assertEquals(IdStatus.PROPOSED, c.snapshot().status)
      assertEquals(IdStatus.UNCERTAIN, c.onMrz(mrzIdentity(bad)).status)
      assertNull(c.toField().value)
      // More agreeing front reads do not outvote the other source.
      repeat(5) { c.onRead(IdSource.FRONT, found(truth)) }
      assertEquals(IdStatus.UNCERTAIN, c.snapshot().status)
      assertNull(c.value())

      // Systematic front misread (same wrong ID N times) is proposed on its own: the MRZ catches it.
      val s = IdConsensus()
      repeat(IdConsensus.DEFAULT_REQUIRED_READS) { s.onRead(IdSource.FRONT, found(bad)) }
      assertEquals(IdStatus.PROPOSED, s.snapshot().status)
      assertEquals(IdStatus.UNCERTAIN, s.onMrz(mrzIdentity(truth)).status)
      assertNull(s.value())
    }
  }

  @Test
  fun frontBackDisagreementIsUncertain() {
    val truth = truths[2]
    val bad = misreads(truth).first()
    val c = IdConsensus()
    repeat(3) { c.onRead(IdSource.FRONT, found(truth)) }
    c.onRead(IdSource.BACK, IdCandidateFinder.find(SyntheticCards.back(SyntheticCards.PEOPLE[2].copy(id = bad))))
    assertEquals(IdStatus.UNCERTAIN, c.snapshot().status)
    assertNull(c.toField().value)
  }

  @Test
  fun frontAndBackAgreeingIsConfirmed() {
    val p = SyntheticCards.PEOPLE[3]
    val c = IdConsensus()
    c.onRead(IdSource.FRONT, IdCandidateFinder.find(SyntheticCards.front(p)))
    val snap = c.onRead(IdSource.BACK, IdCandidateFinder.find(SyntheticCards.back(p)))
    assertEquals(IdStatus.CONFIRMED, snap.status)
    assertEquals(p.id, c.value())
  }

  @Test
  fun mrzWithAFailedCheckIsNotARead() {
    val truth = truths[0]
    val c = IdConsensus()
    c.onRead(IdSource.FRONT, found(truth))
    val snap = c.onMrz(mrzIdentity(misreads(truth).first(), corruptComposite = true))
    assertEquals(IdStatus.PENDING, snap.status)
    assertEquals(setOf(IdSource.FRONT), snap.agreeingSources)
  }

  @Test
  fun ambiguousFrameIsUncertain() {
    val c = IdConsensus()
    repeat(2) { c.onRead(IdSource.FRONT, found(truths[0])) }
    val amb = IdCandidateFinder.findInLines(listOf(truths[0], truths[1]))
    assertEquals(IdStatus.UNCERTAIN, c.onRead(IdSource.FRONT, amb).status)
    assertNull(c.value())
  }

  @Test
  fun noReadIsMissingAndResetClears() {
    val c = IdConsensus()
    assertEquals(IdStatus.MISSING, c.snapshot().status)
    assertEquals(FieldStatus.MISSING, c.toField().status)
    repeat(3) { c.onRead(IdSource.FRONT, found(truths[0])) }
    c.onRead(IdSource.FRONT, IdCandidateFinder.Result.None)
    assertEquals(IdStatus.PROPOSED, c.snapshot().status)
    c.reset()
    assertEquals(IdStatus.MISSING, c.snapshot().status)
    assertNull(c.value())
  }

  @Test
  fun snapshotAndFieldStringsCarryNoDigits() {
    val c = IdConsensus()
    repeat(3) { c.onRead(IdSource.FRONT, found(truths[0])) }
    c.onMrz(mrzIdentity(truths[0]))
    for (s in listOf(c.toString(), c.snapshot().toString(), c.toField().toString())) {
      assertFalse(s.contains("99999"), s)
      assertFalse(s.contains("1234567"), s)
    }
  }

  /** PD-016: a front read fixed at documented positions keeps the proposed field `corrected`. */
  @Test
  fun correctedFrontReadIsVisibleUntilItLeavesTheWindow() {
    val c = IdConsensus()
    val id = "99999-1234567-1"
    c.onRead(IdSource.FRONT, IdCandidateFinder.findInLines(listOf(id)), corrected = true)
    c.onRead(IdSource.FRONT, IdCandidateFinder.findInLines(listOf(id)))
    c.onRead(IdSource.FRONT, IdCandidateFinder.findInLines(listOf(id)))
    assertEquals(true, c.toField().corrected)
    c.onRead(IdSource.FRONT, IdCandidateFinder.findInLines(listOf(id))) // evicts the fixed read
    assertEquals(false, c.toField().corrected)
    c.onRead(IdSource.FRONT, IdCandidateFinder.findInLines(listOf(id)), corrected = true)
    c.reset()
    repeat(3) { c.onRead(IdSource.FRONT, IdCandidateFinder.findInLines(listOf(id))) }
    assertEquals(false, c.toField().corrected)
  }
}
