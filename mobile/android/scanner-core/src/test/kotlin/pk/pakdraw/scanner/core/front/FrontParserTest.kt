package pk.pakdraw.scanner.core.front

import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import pk.pakdraw.scanner.core.id.IdCandidateFinder
import pk.pakdraw.scanner.core.id.IdConsensus
import pk.pakdraw.scanner.core.model.Field
import pk.pakdraw.scanner.core.model.FieldStatus
import pk.pakdraw.scanner.core.model.Overall
import pk.pakdraw.scanner.core.ocr.Box
import pk.pakdraw.scanner.core.ocr.OcrBlock
import pk.pakdraw.scanner.core.testing.SyntheticCards
import pk.pakdraw.scanner.core.testing.SyntheticFronts

/** PD-016 on the PD-010 fictitious fronts (fixtures/synthetic/fronts.json). */
class FrontParserTest {

  private val parser = FrontParser()
  private val fronts = SyntheticFronts.all

  /** PD-026 path: N agreeing front reads (N = default), as N analysis frames would give. */
  private fun withConsensus(blocks: List<OcrBlock>): FrontFields {
    val consensus = IdConsensus()
    var last: FrontParse? = null
    repeat(consensus.requiredReads) {
      last = parser.parse(blocks).also { p -> p.feed(consensus) }
    }
    return last!!.toFrontFields(consensus.toField())
  }

  private fun FrontParse.idSignature(): String =
      when (val r = idRead) {
        is IdCandidateFinder.Result.Found -> "one:${r.id}"
        is IdCandidateFinder.Result.Ambiguous -> "ambiguous:${r.ids.sorted()}"
        IdCandidateFinder.Result.None -> "none"
      }

  private fun signature(p: FrontParse): String {
    val f = p.toFrontFields(Field.missing(pk.pakdraw.scanner.core.model.FieldSource.FRONT))
    return f.byWireName().entries.joinToString("|") { (k, v) ->
      "$k=${v.value}/${v.status.wire}/${v.confidence}/${v.corrected}"
    } + "|id=${p.idSignature()}/${p.idCorrected}|rel=${p.relationLabel}/${p.relationLabelEdits}"
  }

  // --- AC1 ---------------------------------------------------------------------------------------

  @Test
  fun ac1_everyFixtureMatchesExpectedFields_perFieldAccuracy() {
    assertEquals(50, fronts.size)
    val names = listOf("identityNumber", "name", "nameUrdu", "relationType", "relationName", "gender",
        "countryOfStay", "dateOfBirth", "dateOfIssue", "dateOfExpiry")
    val ok = mutableMapOf<String, IntArray>() // [cleanOk, cleanTotal, corruptOk, corruptTotal]
    val failures = mutableListOf<String>()
    for (fx in fronts) {
      val fields = withConsensus(fx.blocks)
      val wire = fields.byWireName()
      for (n in names) {
        val exp = fx.expectedFields.getValue(n)
        val got = wire.getValue(n)
        assertTrue(got.confidence in 0.0..1.0)
        val good = got.value == exp.value && got.status.wire == exp.status
        val c = ok.getOrPut(n) { IntArray(4) }
        val base = if (fx.corrupted) 2 else 0
        c[base + 1]++
        if (good) c[base]++ else failures += "${fx.id}:$n status=${got.status.wire}"
      }
      if (fields.overall.wire != fx.expectedOverall) failures += "${fx.id}:overall"
    }
    println("PD-016 per-field accuracy (clean ok/total, corrupted ok/total):")
    for (n in names) {
      val c = ok.getValue(n)
      println("  %-15s clean %d/%d  corrupted %d/%d".format(n, c[0], c[1], c[2], c[3]))
    }
    assertEquals(emptyList(), failures)
  }

  @Test
  fun ac1_idReadMatchesExpectedCandidates() {
    for (fx in fronts) {
      val p = parser.parse(fx.blocks)
      val expected =
          when (fx.idResult) {
            "one" -> "one:${fx.idCandidates.single()}"
            "ambiguous" -> "ambiguous:${fx.idCandidates.sorted()}"
            else -> "none"
          }
      assertEquals(expected, p.idSignature(), fx.id)
    }
  }

  /** Relation label as printed; NONE/BOTH map to `unknown` (never father). See also FrontRelationTest. */
  @Test
  fun relationLabelMatchesFixtureRelationType() {
    for (fx in fronts) {
      val expected = fx.expectedFields.getValue("relationType").value
      val got =
          when (parser.parse(fx.blocks).relationLabel) {
            RelationLabel.FATHER -> "father"
            RelationLabel.HUSBAND -> "husband"
            RelationLabel.BOTH,
            RelationLabel.CONFLICT,
            RelationLabel.NONE -> "unknown"
          }
      assertEquals(expected, got, fx.id)
    }
  }

  // --- PD-026: one parse is one read -------------------------------------------------------------

  @Test
  fun singleParseNeverProposesTheId() {
    for (fx in fronts) {
      val consensus = IdConsensus()
      val p = parser.parse(fx.blocks)
      p.feed(consensus)
      val id = consensus.toField()
      assertTrue(id.status != FieldStatus.PROPOSED && id.status != FieldStatus.CONFIRMED, fx.id)
      assertNull(id.value, fx.id)
      assertEquals(Overall.BLOCKED_ESSENTIAL_UNCERTAIN, p.toFrontFields(id).overall, fx.id)
    }
  }

  @Test
  fun twoDifferentIdsOnOneFrontAreUncertainEvenAfterNReads() {
    val fx = fronts.single { "two-different-ids" in it.variants }
    val fields = withConsensus(fx.blocks)
    assertEquals(FieldStatus.UNCERTAIN, fields.identityNumber.status)
    assertNull(fields.identityNumber.value)
    assertEquals(Overall.BLOCKED_ESSENTIAL_UNCERTAIN, fields.overall)
  }

  // --- AC2 ---------------------------------------------------------------------------------------

  @Test
  fun ac2_rotatedAndShuffledBlockOrderGivesIdenticalResults() {
    val rnd = Random(16)
    var runs = 0
    for (fx in fronts) {
      val reference = signature(parser.parse(fx.blocks))
      val n = fx.blocks.size
      for (k in 0 until n) { // every rotation
        val rotated = fx.blocks.drop(k) + fx.blocks.take(k)
        assertEquals(reference, signature(parser.parse(rotated)), "${fx.id} rot $k")
        runs++
      }
      assertEquals(reference, signature(parser.parse(fx.blocks.reversed())), fx.id)
      repeat(20) {
        assertEquals(reference, signature(parser.parse(fx.blocks.shuffled(rnd))), fx.id)
        runs++
      }
    }
    println("PD-016 AC2: $runs reordered parses, all identical")
  }

  // --- AC3 ---------------------------------------------------------------------------------------

  @Test
  fun ac3_missingDobFixtureIsMissingAndBlocked() {
    val fx = fronts.single { "missing-dob-value" in it.variants }
    val fields = withConsensus(fx.blocks)
    assertEquals(FieldStatus.MISSING, fields.dateOfBirth.status)
    assertNull(fields.dateOfBirth.value)
    assertEquals(FieldStatus.PROPOSED, fields.identityNumber.status) // ID alone is not enough
    assertEquals(Overall.BLOCKED_ESSENTIAL_UNCERTAIN, fields.overall)
  }

  @Test
  fun ac3_removingTheDobValueFromEveryFixtureBlocks() {
    for (fx in fronts.filter { it.roles.contains("value:dateOfBirth") }) {
      val fields = withConsensus(fx.without("value:dateOfBirth"))
      assertEquals(FieldStatus.MISSING, fields.dateOfBirth.status, fx.id)
      assertEquals(Overall.BLOCKED_ESSENTIAL_UNCERTAIN, fields.overall, fx.id)
      // Neighbouring dates are not pulled up into the empty slot.
      assertEquals(fx.expectedFields.getValue("dateOfExpiry").value, fields.dateOfExpiry.value)
    }
  }

  @Test
  fun ac3_unreadableDobIsUncertainAndBlocked() {
    val fx = fronts.first { !it.corrupted && it.roles.contains("value:dateOfBirth") }
    val i = fx.roles.indexOf("value:dateOfBirth")
    val blocks = fx.blocks.toMutableList()
    blocks[i] = OcrBlock("~~ ~~", blocks[i].box)
    val fields = withConsensus(blocks)
    assertEquals(FieldStatus.UNCERTAIN, fields.dateOfBirth.status)
    assertNull(fields.dateOfBirth.value)
    assertEquals(Overall.BLOCKED_ESSENTIAL_UNCERTAIN, fields.overall)
  }

  // --- AC4 ---------------------------------------------------------------------------------------

  @Test
  fun ac4_ghostNumberIsNeverAssigned() {
    for (fx in fronts) {
      assertTrue(fx.neverAssigned.isNotEmpty(), fx.id)
      val values = withConsensus(fx.blocks).byWireName().values.mapNotNull { it.value }
      for (ghost in fx.neverAssigned) {
        assertTrue(values.none { it.contains(ghost) }, fx.id)
      }
    }
  }

  @Test
  fun ac4_ghostMovedUnderAnEmptyLabelIsStillNeverAssigned() {
    for (fx in fronts.filter { it.roles.contains("value:dateOfBirth") }) {
      val dobBox = fx.blocks[fx.roles.indexOf("value:dateOfBirth")].box
      val ghost = fx.blocks[fx.roles.indexOf("distractor:ghost")]
      // Ghost exactly where the DOB value was, DOB value gone.
      val blocks = fx.without("value:dateOfBirth").map { if (it === ghost) OcrBlock(ghost.text, dobBox) else it }
      val fields = withConsensus(blocks)
      assertEquals(FieldStatus.MISSING, fields.dateOfBirth.status, fx.id)
      assertTrue(fields.byWireName().values.none { it.value?.contains(ghost.text) == true }, fx.id)
      assertEquals(parser.parse(fx.blocks).idSignature(), parser.parse(blocks).idSignature(), fx.id)
    }
  }

  // --- Labels ------------------------------------------------------------------------------------

  @Test
  fun labelsTolerateBoundedOcrNoise() {
    val cases =
        mapOf(
            "Narne" to FrontLabel.NAME,
            "NAME:" to FrontLabel.NAME,
            "Nme" to FrontLabel.NAME,
            "Date of Birlh" to FrontLabel.DATE_OF_BIRTH,
            "Date 0f Birth" to FrontLabel.DATE_OF_BIRTH,
            "Dale of Brth" to FrontLabel.DATE_OF_BIRTH,
            "ldentity Nurnber" to FrontLabel.IDENTITY_NUMBER,
            "Identity No." to null, // abbreviation is 4 edits away: not matched
            "Gendr" to FrontLabel.GENDER,
            "Fathr Name" to FrontLabel.FATHER_NAME,
            "HUSBAND NAME" to FrontLabel.HUSBAND_NAME,
            "Country of Stav" to FrontLabel.COUNTRY_OF_STAY,
            "Date of lssue" to FrontLabel.DATE_OF_ISSUE,
            "Date of Expirv" to FrontLabel.DATE_OF_EXPIRY,
            "Dxte xf Bxrth" to null,
            "Gxndxr" to null,
            "Date of" to null,
            "نام" to null,
        )
    for ((text, label) in cases) assertEquals(label, FrontLabels.match(text)?.label, text)
  }

  @Test
  fun noFixtureValueIsMistakenForALabel() {
    for (fx in fronts) for ((i, b) in fx.blocks.withIndex()) {
      if (fx.roles[i].startsWith("value:")) assertNull(FrontLabels.match(b.text), fx.id)
      if (fx.roles[i].startsWith("label:")) assertNotNull(FrontLabels.match(b.text), fx.id)
    }
  }

  private fun valuesOnly(f: FrontFields): String =
      f.byWireName().entries.joinToString("|") { (k, v) -> "$k=${v.value}/${v.status.wire}" }

  @Test
  fun noisyLabelsOnEveryFixtureGiveTheSameValues() {
    val noisy =
        mapOf(
            "Name" to "Narne",
            "Father Name" to "Fathcr Narne",
            "Husband Name" to "Husbnd Name",
            "Gender" to "Gendr",
            "Country of Stay" to "Countrv of Stay",
            "Identity Number" to "ldentity Nurnber",
            "Date of Birth" to "Date of Birlh",
            "Date of Issue" to "Date 0f lssue",
            "Date of Expiry" to "DATE OF EXPIRY:",
        )
    for (fx in fronts) {
      val blocks = fx.blocks.mapIndexed { i, b ->
        if (fx.roles[i].startsWith("label:")) OcrBlock(noisy[b.text] ?: b.text, b.box) else b
      }
      assertEquals(valuesOnly(withConsensus(fx.blocks)), valuesOnly(withConsensus(blocks)), fx.id)
    }
  }

  @Test
  fun resultsDoNotDependOnCaptureScale() {
    for (fx in fronts) for (k in listOf(0.64f, 1.712f, 3f)) {
      val scaled = fx.blocks.map {
        OcrBlock(it.text, Box(it.box.left * k, it.box.top * k, it.box.right * k, it.box.bottom * k))
      }
      assertEquals(valuesOnly(withConsensus(fx.blocks)), valuesOnly(withConsensus(scaled)), fx.id)
    }
  }

  // --- Corrections (PLAN §4.C.3) -----------------------------------------------------------------

  @Test
  fun letterForDigitFixesAreVisible() {
    for (fx in fronts.filter { it.corrupted }) {
      val p = parser.parse(fx.blocks)
      val fields = withConsensus(fx.blocks)
      val idFixed = fx.variants.any { it.startsWith("ocr-") } && fx.id.contains("-id-")
      val dobFixed = fx.id.contains("-dob-")
      assertEquals(idFixed, p.idCorrected, fx.id)
      assertEquals(idFixed, fields.identityNumber.corrected, fx.id)
      assertEquals(dobFixed, fields.dateOfBirth.corrected, fx.id)
      if (dobFixed) assertTrue(fields.dateOfBirth.confidence < p.dateOfIssue.confidence)
    }
    for (fx in fronts.filter { !it.corrupted }) {
      val fields = withConsensus(fx.blocks)
      assertTrue(fields.byWireName().values.none { it.corrected }, fx.id)
    }
  }

  @Test
  fun idZoneFixIsBoundedAndNeverInventsDigits() {
    val fx = fronts.first { "clean" in it.variants && it.roles.contains("value:identityNumber") }
    val i = fx.roles.indexOf("value:identityNumber")
    fun idWith(text: String): String {
      val blocks = fx.blocks.toMutableList()
      blocks[i] = OcrBlock(text, blocks[i].box)
      return parser.parse(blocks).idSignature()
    }
    assertEquals("one:99999-1234567-0", idWith("99999-1234567-O"))
    assertEquals("one:99999-1234567-0", idWith("99999-I234567-O"))
    assertEquals("none", idWith("99999-I2345S7-O")) // 3 fixes > budget
    assertEquals("none", idWith("99999-12345X7-0")) // X is not a documented confusion
    assertEquals("none", idWith("99999-123456-O")) // 12 digits
  }

  // --- Dates -------------------------------------------------------------------------------------

  @Test
  fun impossibleDateOrderMakesBothSidesUncertain() {
    val fx = fronts.first { "clean" in it.variants && it.roles.contains("value:dateOfBirth") }
    val iDob = fx.roles.indexOf("value:dateOfBirth")
    val blocks = fx.blocks.toMutableList()
    blocks[iDob] = OcrBlock("01.01.2099", blocks[iDob].box) // after issue and expiry
    val fields = withConsensus(blocks)
    assertEquals(FieldStatus.UNCERTAIN, fields.dateOfBirth.status)
    assertEquals(FieldStatus.UNCERTAIN, fields.dateOfIssue.status)
    assertEquals(Overall.BLOCKED_ESSENTIAL_UNCERTAIN, fields.overall)
  }

  @Test
  fun datesAreIsoWhateverTheDigitScript() {
    val fx = fronts.single { "dates-urdu-digits" in it.variants }
    val fields = withConsensus(fx.blocks)
    for (n in listOf("dateOfBirth", "dateOfIssue", "dateOfExpiry")) {
      val v = fields.byWireName().getValue(n).value
      assertNotNull(v)
      assertTrue(Regex("""\d{4}-\d{2}-\d{2}""").matches(v), n)
    }
  }

  // --- Other layouts -----------------------------------------------------------------------------

  @Test
  fun syntheticCardsIncludingMergedColumnRows() {
    for (person in SyntheticCards.PEOPLE) for (merge in listOf(false, true)) {
      for (rel in listOf(SyntheticCards.Relation.FATHER, SyntheticCards.Relation.HUSBAND)) {
        val blocks =
            SyntheticCards.front(person, SyntheticCards.FrontOptions(relation = rel, mergeRows = merge))
        val p = parser.parse(blocks)
        val f = withConsensus(blocks)
        val tag = "${person.name.length}/$merge/$rel"
        assertEquals(person.name, f.name.value, tag)
        assertEquals(person.nameUrdu, f.nameUrdu.value, tag)
        assertEquals(person.relationName, f.relationName.value, tag)
        assertEquals(person.gender, f.gender.value, tag)
        assertEquals(person.country, f.countryOfStay.value, tag)
        assertEquals(person.id, f.identityNumber.value, tag)
        assertEquals(FieldStatus.PROPOSED, f.dateOfBirth.status, tag)
        assertEquals(Overall.OK, f.overall, tag)
        assertEquals(if (rel == SyntheticCards.Relation.FATHER) RelationLabel.FATHER else RelationLabel.HUSBAND,
            p.relationLabel)
      }
    }
  }

  @Test
  fun noLabelsAtAllGivesMissingFieldsAndNoCrash() {
    val p = parser.parse(listOf(OcrBlock("Junaid Shah", Box(10f, 10f, 200f, 40f))))
    val f = p.toFrontFields(IdConsensus().toField())
    // relationType is `unknown`/`uncertain` without a relation label (PD-017 AC2), never missing.
    assertTrue(f.byWireName().filterKeys { it != "relationType" }.values.all { it.status == FieldStatus.MISSING })
    assertEquals("unknown", f.relationType.value)
    assertEquals(FieldStatus.UNCERTAIN, f.relationType.status)
    assertEquals(0, p.labelsFound)
    val empty = parser.parse(emptyList())
    assertEquals(IdCandidateFinder.Result.None, empty.idRead)
  }

  // --- Privacy -----------------------------------------------------------------------------------

  @Test
  fun toStringsAreRedacted() {
    for (fx in fronts) {
      val p = parser.parse(fx.blocks)
      val f = withConsensus(fx.blocks)
      val texts = listOf(p.toString(), f.toString(), parser.toString())
      val secrets =
          f.byWireName().values.mapNotNull { it.value }.filter { it.length > 1 } +
              fx.blocks.map { it.text }.filter { it.any(Char::isDigit) } + fx.neverAssigned
      for (t in texts) for (s in secrets) assertFalse(t.contains(s), "${fx.id} leaks a value")
    }
  }

  // --- AC5 ---------------------------------------------------------------------------------------

  @Test
  fun ac5_parseTimeP95WithinBudget() {
    val blocks = fronts.map { it.blocks }
    repeat(300) { for (b in blocks) parser.parse(b) } // JIT warm-up
    val samples = LongArray(blocks.size * 40)
    var k = 0
    repeat(40) { for (b in blocks) samples[k++] = parser.parse(b).parseNanos }
    samples.sort()
    val p50 = samples[samples.size / 2] / 1e6
    val p95 = samples[(samples.size * 95) / 100] / 1e6
    val max = samples.last() / 1e6
    println("PD-016 AC5 parse time over ${samples.size} parses: p50=%.3f ms p95=%.3f ms max=%.3f ms"
        .format(p50, p95, max))
    // Story budget 50 ms p95 (JVM). Generous for shared CI runners; real numbers are ~100x lower.
    assertTrue(p95 <= 50.0, "p95 $p95 ms")
  }
}
