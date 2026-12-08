package pk.pakdraw.scanner.core.id

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertSame
import kotlin.test.assertTrue
import pk.pakdraw.scanner.core.id.IdCandidateFinder.Result
import pk.pakdraw.scanner.core.testing.SyntheticCards
import pk.pakdraw.scanner.core.testing.SyntheticCards.FrontOptions
import pk.pakdraw.scanner.core.testing.SyntheticCards.IdStyle
import pk.pakdraw.scanner.core.testing.SyntheticCards.Relation

/** PD-012. Fictitious data only. */
class IdCandidateFinderTest {

  private fun found(r: Result): String = assertIs<Result.Found>(r).id

  @Test
  fun frontWithGhostNumberReturnsExactlyTheId() {
    val p = SyntheticCards.PEOPLE[0]
    assertEquals(p.id, found(IdCandidateFinder.find(SyntheticCards.front(p))))
  }

  @Test
  fun backReturnsIdNotSerial() {
    val p = SyntheticCards.PEOPLE[1]
    assertEquals(p.id, found(IdCandidateFinder.find(SyntheticCards.back(p))))
    // Serial followed by a digit in the same line, and a digit block next to it.
    val r = IdCandidateFinder.find(SyntheticCards.back(p, serialNextToDigit = true))
    assertEquals(p.id, found(r))
    assertEquals(1, (r as Result.Found).occurrences)
  }

  @Test
  fun serialAloneOrMergedIsNeverAnId() {
    for (t in listOf("123456789012", "123456789012 3", "3 123456789012", "1234 5678 9012 3",
        "12345678901234", "12345 67890123", "40417", "40417 12345678")) {
      assertSame(Result.None, IdCandidateFinder.findInLines(listOf(t)), "len=${t.length}")
    }
  }

  @Test
  fun tolerantFormats() {
    val canon = "99999-1234567-1"
    for (t in listOf("99999-1234567-1", "9999912345671", "99999 1234567 1", "99999 - 1234567 - 1",
        "99999–1234567–1", "99999−1234567−1", "99999-12345671",
        "999991234567-1", "Identity Number: 99999-1234567-1.",
        "۹۹۹۹۹-۱۲۳۴۵۶۷-۱",
        "٩٩٩٩٩١٢٣٤٥٦٧١")) {
      assertEquals(canon, found(IdCandidateFinder.findInLines(listOf(t))))
    }
  }

  @Test
  fun misgroupedDigitsAreRejected() {
    for (t in listOf("9999-91234567-1", "99999-123456-71", "999991234567 1", "99999 12345671",
        "99999-1234567-12", "199999-1234567-1", "99999--1234567-1")) {
      assertSame(Result.None, IdCandidateFinder.findInLines(listOf(t)), "case")
    }
  }

  @Test
  fun neverMergesAcrossBlocks() {
    assertSame(Result.None, IdCandidateFinder.findInLines(listOf("99999-1234567", "-1")))
    assertSame(Result.None, IdCandidateFinder.findInLines(listOf("999991234567", "1")))
  }

  @Test
  fun twoDifferentIdsAreAmbiguous() {
    val r = IdCandidateFinder.findInLines(listOf("99999-1234567-1", "x 99999-7654321-2"))
    val amb = assertIs<Result.Ambiguous>(r)
    assertEquals(listOf("99999-1234567-1", "99999-7654321-2"), amb.ids)
  }

  @Test
  fun sameIdTwiceIsFoundWithOccurrences() {
    val r = IdCandidateFinder.findInLines(listOf("99999-1234567-1", "9999912345671"))
    assertEquals(2, assertIs<Result.Found>(r).occurrences)
  }

  @Test
  fun noneWhenNoCandidate() {
    assertSame(Result.None, IdCandidateFinder.find(emptyList()))
    assertSame(Result.None, IdCandidateFinder.findInLines(listOf("Name", "Ayla Fictive", "40417")))
  }

  @Test
  fun candidateBoxPointsAtTheDigits() {
    val c = IdCandidateFinder.candidatesIn("No 99999-1234567-1", 3,
        pk.pakdraw.scanner.core.ocr.Box(0f, 0f, 180f, 20f)).single()
    assertEquals(3, c.blockIndex)
    assertEquals(30f, c.box.left)
    assertEquals(180f, c.box.right)
  }

  /**
   * Supplementary (in-test generator [SyntheticCards]). The PD-012 AC5 evidence is
   * [IdCandidateFinderFixturesTest], which runs over the PD-010 fronts and backs files.
   */
  @Test
  fun fullSyntheticSetHundredPercent() {
    var total = 0
    for (p in SyntheticCards.PEOPLE) {
      for (style in IdStyle.values()) for (rel in Relation.values()) for (merge in listOf(false, true)) {
        for (seed in listOf(null, 1, 2)) {
          val blocks = SyntheticCards.front(
              p, FrontOptions(relation = rel, idStyle = style, mergeRows = merge, shuffleSeed = seed))
          assertEquals(p.id, found(IdCandidateFinder.find(blocks)), "front ${style.name}")
          total++
        }
        assertEquals(p.id, found(IdCandidateFinder.find(SyntheticCards.back(p, true, style))))
        total++
      }
    }
    assertTrue(total > 500)
  }

  @Test
  fun resultsAreRedacted() {
    val r = IdCandidateFinder.findInLines(listOf("99999-1234567-1"))
    assertFalse(r.toString().contains("99999"))
    assertFalse((r as Result.Found).candidate.toString().contains("99999"))
  }
}
