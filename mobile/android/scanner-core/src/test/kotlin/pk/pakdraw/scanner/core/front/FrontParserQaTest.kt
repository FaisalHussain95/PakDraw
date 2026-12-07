package pk.pakdraw.scanner.core.front

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import pk.pakdraw.scanner.core.id.IdCandidateFinder
import pk.pakdraw.scanner.core.id.IdConsensus
import pk.pakdraw.scanner.core.model.FieldStatus
import pk.pakdraw.scanner.core.model.Overall
import pk.pakdraw.scanner.core.ocr.Box
import pk.pakdraw.scanner.core.ocr.OcrBlock

/**
 * QA regression tests for PD-016 (docs/qa/PD-016.md). Hand-built front on the PD-010 layout
 * (geometry of a 1000 x 631 rectified card, docs/card-layouts.md). Every value is fictitious:
 * the ID starts with 99999, names and the locality are invented.
 */
class FrontParserQaTest {

  private val parser = FrontParser()

  private companion object {
    const val NAME = "Farzi Ahmed Khan"
    const val NAME_UR = "فرضی احمد خان"
    const val REL = "Naqli Rauf Khan"
    const val REL_UR = "نقلی رؤف خان"
    const val ID = "99999-2468013-5"
    const val DOB = "15.03.1990"
    const val DOI = "10.01.2020"
    const val DOE = "10.01.2030"
    const val GHOST = "40417"
  }

  /** Mutable card: role -> block. Roles are test-only, the parser sees text and box. */
  private class Card {
    val blocks = linkedMapOf<String, OcrBlock>()

    fun put(role: String, text: String, l: Int, t: Int, r: Int, b: Int) {
      blocks[role] = OcrBlock(text, Box(l.toFloat(), t.toFloat(), r.toFloat(), b.toFloat()))
    }

    fun text(role: String, text: String) {
      blocks[role] = OcrBlock(text, blocks.getValue(role).box)
    }

    fun shiftX(role: String, dx: Int) {
      val o = blocks.getValue(role)
      blocks[role] = OcrBlock(o.text, Box(o.box.left + dx, o.box.top, o.box.right + dx, o.box.bottom))
    }

    fun list(): List<OcrBlock> = blocks.values.toList()
  }

  private fun card(): Card =
      Card().apply {
        put("header1", "PAKISTAN", 51, 17, 157, 45)
        put("header2", "National Identity Card", 52, 50, 247, 66)
        put("label:name", "Name", 262, 97, 296, 116)
        put("value:name", NAME, 265, 125, 411, 152)
        put("value:nameUrdu", NAME_UR, 265, 153, 382, 183)
        put("label:relation", "Father Name", 263, 202, 365, 222)
        put("value:relationName", REL, 259, 225, 389, 249)
        put("value:relationNameUrdu", REL_UR, 264, 251, 396, 280)
        put("label:gender", "Gender", 261, 297, 314, 315)
        put("label:countryOfStay", "Country of Stay", 440, 299, 575, 318)
        put("value:gender", "M", 263, 322, 289, 345)
        put("value:countryOfStay", "Pakistan", 439, 325, 540, 352)
        put("label:identityNumber", "Identity Number", 261, 370, 396, 386)
        put("label:dateOfBirth", "Date of Birth", 443, 365, 559, 384)
        put("value:identityNumber", ID, 262, 389, 458, 414)
        put("value:dateOfBirth", DOB, 445, 391, 578, 420)
        put("label:dateOfIssue", "Date of Issue", 264, 439, 382, 458)
        put("label:dateOfExpiry", "Date of Expiry", 445, 438, 568, 458)
        put("value:dateOfIssue", DOI, 260, 458, 390, 487)
        put("value:dateOfExpiry", DOE, 441, 461, 568, 490)
        put("distractor:ghost", GHOST, 38, 579, 106, 602)
        put("distractor:signature", "Holder's Signature", 691, 559, 855, 578)
      }

  private fun fields(blocks: List<OcrBlock>): FrontFields {
    val consensus = IdConsensus()
    var last: FrontParse? = null
    repeat(consensus.requiredReads) { last = parser.parse(blocks).also { it.feed(consensus) } }
    return last!!.toFrontFields(consensus.toField())
  }

  private fun values(f: FrontFields) = f.byWireName().mapValues { (_, v) -> v.value to v.status }

  // --- Baseline: the hand-built card parses fully (guards the helpers below) --------------------

  @Test
  fun baselineCardIsFullyProposed() {
    val f = fields(card().list())
    assertEquals(NAME, f.name.value)
    assertEquals(NAME_UR, f.nameUrdu.value)
    assertEquals(REL, f.relationName.value)
    assertEquals("M", f.gender.value)
    assertEquals("Pakistan", f.countryOfStay.value)
    assertEquals(ID, f.identityNumber.value)
    assertEquals("1990-03-15", f.dateOfBirth.value)
    assertEquals("2020-01-10", f.dateOfIssue.value)
    assertEquals("2030-01-10", f.dateOfExpiry.value)
    assertEquals("father", f.relationType.value) // PD-017
    assertTrue(f.byWireName().values.all { it.status == FieldStatus.PROPOSED })
    assertEquals(Overall.OK, f.overall)
  }

  // --- AC1: statuses are only proposed | uncertain | missing from the parser --------------------

  @Test
  fun ac1_parserNeverEmitsConfirmedOrOutOfRangeConfidence() {
    val p = parser.parse(card().list())
    val f = p.toFrontFields(IdConsensus().toField())
    for ((k, v) in f.byWireName()) {
      assertTrue(v.status in setOf(FieldStatus.PROPOSED, FieldStatus.UNCERTAIN, FieldStatus.MISSING), k)
      assertTrue(v.confidence in 0.0..1.0, k)
    }
  }

  // --- Geometry: value slightly left of its label -----------------------------------------------

  @Test
  fun valueSlightlyLeftOfItsLabelKeepsItsField() {
    val reference = values(fields(card().list()))
    val roles =
        listOf("value:name", "value:nameUrdu", "value:relationName", "value:gender",
            "value:countryOfStay", "value:identityNumber", "value:dateOfBirth",
            "value:dateOfIssue", "value:dateOfExpiry")
    for (role in roles) for (dx in listOf(-5, -10, -20, -30)) {
      val c = card().apply { shiftX(role, dx) }
      assertEquals(reference, values(fields(c.list())), "$role dx=$dx")
    }
  }

  @Test
  fun rightColumnValueShiftedLeftIsNotStolenByTheLeftColumn() {
    // DOB value pushed 40 px left: it now overlaps the Identity Number label's X tolerance.
    val c = card().apply { shiftX("value:dateOfBirth", -40) }
    val f = fields(c.list())
    assertEquals("1990-03-15", f.dateOfBirth.value)
    assertEquals(ID, f.identityNumber.value)
  }

  // --- Label and value merged in one OCR block --------------------------------------------------

  @Test
  fun nameLabelMergedWithValueNeverLeaksTheLabelIntoAValue() {
    val c = card().apply {
      blocks.remove("label:name")
      put("value:name", "Name $NAME", 262, 97, 450, 116)
    }
    val f = fields(c.list())
    for ((k, v) in f.byWireName()) {
      assertTrue(v.value?.startsWith("Name") != true, "$k carries the label text")
    }
    // Essential fields are not affected.
    assertEquals(ID, f.identityNumber.value)
    assertEquals("1990-03-15", f.dateOfBirth.value)
  }

  @Test
  fun dobLabelMergedWithValueIsNeverProposedFromAnotherZone() {
    val c = card().apply {
      blocks.remove("label:dateOfBirth")
      blocks.remove("value:dateOfBirth")
      put("value:dateOfBirth", "Date of Birth $DOB", 443, 365, 600, 384)
    }
    val f = fields(c.list())
    // Losing the label means DOB cannot be anchored: missing/uncertain and blocked, never another date.
    assertNotEquals(FieldStatus.PROPOSED, f.dateOfBirth.status)
    assertEquals(Overall.BLOCKED_ESSENTIAL_UNCERTAIN, f.overall)
    assertEquals("2020-01-10", f.dateOfIssue.value)
    assertEquals("2030-01-10", f.dateOfExpiry.value)
  }

  /**
   * Label merged with its value on the relation row: the merged block lands in the `Name` zone
   * (the nearest label above). Its text must not become relationName, even as `uncertain`.
   */
  @Test
  fun relationLabelMergedWithValueNeverLeaksTheLabelIntoAValue() {
    val c = card().apply {
      blocks.remove("label:relation")
      put("value:relationName", "Father Name $REL", 263, 202, 470, 222)
    }
    val f = fields(c.list())
    for ((k, v) in f.byWireName()) {
      assertTrue(v.value?.contains("Father Name") != true, "$k carries the label text")
    }
    assertEquals(NAME, f.name.value)
    assertEquals("father", f.relationType.value) // PD-017: the merged label still sets the type
  }

  @Test
  fun labelAndValueSeparatedByWideGapAreSplitAndNeverMisassigned() {
    val c = card().apply {
      blocks.remove("label:name")
      put("value:name", "Name    $NAME", 262, 97, 520, 116)
    }
    val f = fields(c.list())
    assertTrue(f.byWireName().values.none { it.value?.startsWith("Name") == true })
    assertTrue(f.name.value == null || f.name.value == NAME)
  }

  // --- Two-line names ---------------------------------------------------------------------------

  /**
   * A long name wrapped on two Latin lines. The parser must not *propose* the first line alone
   * as the holder's name (a truncated name is a wrong value the agent may just confirm).
   * Acceptable: the joined name, or a non-proposed status.
   */
  @Test
  fun twoLineNameIsJoinedOrNotProposed() {
    val line1 = "Farzi Ahmed Abdul"
    val line2 = "Rehman Khan"
    val c = card().apply {
      put("value:name", line1, 265, 122, 420, 146)
      put("value:name2", line2, 265, 148, 360, 172)
      put("value:nameUrdu", NAME_UR, 265, 174, 382, 198)
    }
    val f = fields(c.list())
    val ok = f.name.value == "$line1 $line2" || f.name.status != FieldStatus.PROPOSED
    assertTrue(ok, "name=${f.name.status.wire} len=${f.name.value?.length}")
    assertEquals(REL, f.relationName.value) // second line never becomes the relation
  }

  @Test
  fun twoLineNameWithoutRelationLabelIsNotTakenAsTheRelation() {
    val c = card().apply {
      blocks.remove("label:relation")
      put("value:name", "Farzi Ahmed Abdul", 265, 122, 420, 146)
      put("value:name2", "Rehman Khan", 265, 148, 360, 172)
      put("value:nameUrdu", NAME_UR, 265, 174, 382, 198)
    }
    val f = fields(c.list())
    // Unlabelled relation is at most uncertain (PD-017); it must never be proposed.
    assertNotEquals(FieldStatus.PROPOSED, f.relationName.status)
    assertEquals("unknown", f.relationType.value) // PD-017 AC2: never defaulted to father
    assertEquals(FieldStatus.UNCERTAIN, f.relationType.status)
  }

  // --- Date order: birth < issue < expiry -------------------------------------------------------

  private fun withDates(dob: String, doi: String, doe: String): FrontFields =
      fields(card().apply {
        text("value:dateOfBirth", dob)
        text("value:dateOfIssue", doi)
        text("value:dateOfExpiry", doe)
      }.list())

  @Test
  fun dateOrderExpiryBeforeIssueMakesBothUncertainButKeepsDob() {
    val f = withDates(DOB, "10.01.2030", "10.01.2020")
    assertEquals(FieldStatus.UNCERTAIN, f.dateOfIssue.status)
    assertEquals(FieldStatus.UNCERTAIN, f.dateOfExpiry.status)
    assertEquals(FieldStatus.PROPOSED, f.dateOfBirth.status)
    assertEquals(Overall.OK, f.overall)
  }

  @Test
  fun dateOrderEqualDatesAreViolations() {
    val sameIssue = withDates("10.01.2020", "10.01.2020", DOE)
    assertEquals(FieldStatus.UNCERTAIN, sameIssue.dateOfBirth.status)
    assertEquals(FieldStatus.UNCERTAIN, sameIssue.dateOfIssue.status)
    assertEquals(Overall.BLOCKED_ESSENTIAL_UNCERTAIN, sameIssue.overall)
    val sameExpiry = withDates(DOB, DOI, DOI)
    assertEquals(FieldStatus.UNCERTAIN, sameExpiry.dateOfIssue.status)
    assertEquals(FieldStatus.UNCERTAIN, sameExpiry.dateOfExpiry.status)
  }

  @Test
  fun dateOrderDobAfterExpiryOnlyIsCaughtWithoutIssue() {
    val c = card().apply {
      blocks.remove("value:dateOfIssue")
      text("value:dateOfBirth", "01.01.2040")
    }
    val f = fields(c.list())
    assertEquals(FieldStatus.UNCERTAIN, f.dateOfBirth.status)
    assertEquals(FieldStatus.UNCERTAIN, f.dateOfExpiry.status)
    assertEquals(FieldStatus.MISSING, f.dateOfIssue.status)
    assertEquals(Overall.BLOCKED_ESSENTIAL_UNCERTAIN, f.overall)
  }

  @Test
  fun dateOrderOneDayApartIsValid() {
    val f = withDates("09.01.2020", "10.01.2020", "11.01.2020")
    assertTrue(listOf(f.dateOfBirth, f.dateOfIssue, f.dateOfExpiry).all { it.status == FieldStatus.PROPOSED })
  }

  // --- Urdu / Arabic-Indic digits in dates ------------------------------------------------------

  @Test
  fun datesInExtendedArabicIndicAndArabicIndicDigits() {
    val urdu = withDates("۱۵.۰۳.۱۹۹۰", "۱۰.۰۱.۲۰۲۰", "۱۰.۰۱.۲۰۳۰") // U+06Fx (Urdu)
    val arabic = withDates("١٥.٠٣.١٩٩٠", "١٠.٠١.٢٠٢٠", "١٠.٠١.٢٠٣٠") // U+066x
    for (f in listOf(urdu, arabic)) {
      assertEquals("1990-03-15", f.dateOfBirth.value)
      assertEquals("2020-01-10", f.dateOfIssue.value)
      assertEquals("2030-01-10", f.dateOfExpiry.value)
      assertTrue(listOf(f.dateOfBirth, f.dateOfIssue, f.dateOfExpiry).all {
        it.status == FieldStatus.PROPOSED && !it.corrected
      })
      assertEquals(Overall.OK, f.overall)
    }
  }

  @Test
  fun datesWithMixedDigitScriptsAndOtherSeparators() {
    val f = withDates("۱5/03/۱990", "10-01-2020", "١٠.01.2030")
    assertEquals("1990-03-15", f.dateOfBirth.value)
    assertEquals("2020-01-10", f.dateOfIssue.value)
    assertEquals("2030-01-10", f.dateOfExpiry.value)
  }

  @Test
  fun dateWithBidiMarksAroundIsRead() {
    val f = withDates("‏$DOB‏", DOI, DOE)
    assertEquals("1990-03-15", f.dateOfBirth.value)
  }

  // --- Letter -> digit fixes capped at 2 (PLAN §4.C.3) ------------------------------------------

  @Test
  fun dateFixesUpToTwoAreCorrectedAndVisible() {
    for (printed in listOf("15.O3.1990", "1S.03.199O", "I5.03.l990")) {
      val f = withDates(printed, DOI, DOE)
      assertEquals("1990-03-15", f.dateOfBirth.value, printed)
      assertTrue(f.dateOfBirth.corrected, printed)
      assertTrue(f.dateOfBirth.confidence < f.dateOfIssue.confidence, printed)
    }
  }

  @Test
  fun dateWithThreeFixesIsNotRead() {
    for (printed in listOf("1S.O3.199O", "I5.O3.l990", "lS.O3.1990")) {
      val f = withDates(printed, DOI, DOE)
      assertNull(f.dateOfBirth.value, printed)
      assertEquals(FieldStatus.UNCERTAIN, f.dateOfBirth.status, printed)
      assertEquals(Overall.BLOCKED_ESSENTIAL_UNCERTAIN, f.overall, printed)
    }
  }

  @Test
  fun dateWithNonConfusableLetterIsNotRead() {
    val f = withDates("15.X3.1990", DOI, DOE)
    assertNull(f.dateOfBirth.value)
    assertEquals(FieldStatus.UNCERTAIN, f.dateOfBirth.status)
  }

  @Test
  fun idFixesCappedAtTwoAndCorrectedFlagSurvivesConsensus() {
    fun idWith(text: String) = fields(card().apply { text("value:identityNumber", text) }.list())
    val two = idWith("99999-24680I3-S")
    assertEquals(ID, two.identityNumber.value)
    assertEquals(FieldStatus.PROPOSED, two.identityNumber.status)
    assertTrue(two.identityNumber.corrected)
    val three = idWith("99999-2468OI3-S") // O, I, S: three fixes
    assertNull(three.identityNumber.value)
    assertNotEquals(FieldStatus.PROPOSED, three.identityNumber.status)
    assertEquals(Overall.BLOCKED_ESSENTIAL_UNCERTAIN, three.overall)
  }

  @Test
  fun letterFixesNeverApplyOutsideIdAndDateZones() {
    // Name made of confusable letters stays text; it is never turned into digits.
    val c = card().apply { text("value:name", "Bilal Sohail") }
    val f = fields(c.list())
    assertEquals("Bilal Sohail", f.name.value)
    assertTrue(!f.name.corrected)
  }

  // --- AC4: ghost variants ----------------------------------------------------------------------

  @Test
  fun ghostInUrduDigitsOrWithLetterConfusionIsNeverAssigned() {
    for (ghost in listOf("۴۰۴۱۷", "4O417", "40 417")) {
      val c = card().apply { text("distractor:ghost", ghost) }
      val p = parser.parse(c.list())
      val f = fields(c.list())
      assertTrue(f.byWireName().values.none { v -> v.value?.let { "4" in it && "417" in it } == true }, ghost)
      assertEquals(ID, (p.idRead as? IdCandidateFinder.Result.Found)?.id, ghost)
    }
  }

  @Test
  fun ghostDirectlyUnderTheIdLabelWithIdValueMissingIsNotTheId() {
    val c = card().apply {
      blocks.remove("value:identityNumber")
      put("distractor:ghost", GHOST, 262, 389, 330, 414)
    }
    val f = fields(c.list())
    assertNull(f.identityNumber.value)
    assertEquals(Overall.BLOCKED_ESSENTIAL_UNCERTAIN, f.overall)
    assertTrue(f.byWireName().values.none { it.value?.contains(GHOST) == true })
  }

  // --- AC6 boundary: fully Urdu fronts are out of scope, but must fail safe ---------------------

  @Test
  fun fullyUrduFrontProposesNoTextOrDateFieldAndBlocks() {
    val urduLabels =
        mapOf("label:name" to "نام", "label:relation" to "والد کا نام", "label:gender" to "جنس",
            "label:countryOfStay" to "رہائش کا ملک", "label:identityNumber" to "شناختی نمبر",
            "label:dateOfBirth" to "تاریخ پیدائش", "label:dateOfIssue" to "تاریخ اجراء",
            "label:dateOfExpiry" to "تاریخ تنسیخ")
    val c = card().apply {
      for ((role, t) in urduLabels) text(role, t)
      text("value:name", NAME_UR)
      text("value:relationName", REL_UR)
    }
    val f = fields(c.list())
    for ((k, v) in f.byWireName()) {
      if (k != "identityNumber") assertNotEquals(FieldStatus.PROPOSED, v.status, k)
    }
    assertEquals("unknown", f.relationType.value) // Urdu labels are not read (PD-017)
    assertEquals(Overall.BLOCKED_ESSENTIAL_UNCERTAIN, f.overall)
  }
}
