package pk.pakdraw.scanner.core.front

import java.lang.reflect.Modifier
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import pk.pakdraw.scanner.core.id.IdCandidateFinder
import pk.pakdraw.scanner.core.id.IdConsensus
import pk.pakdraw.scanner.core.id.IdStatus
import pk.pakdraw.scanner.core.model.FieldStatus
import pk.pakdraw.scanner.core.model.Overall
import pk.pakdraw.scanner.core.ocr.Box
import pk.pakdraw.scanner.core.ocr.OcrBlock
import pk.pakdraw.scanner.core.testing.SyntheticFronts

/** PD-016 security review follow-ups (items 1–5). Fictitious PD-010 fronts only. */
class FrontParserReviewTest {

  private val parser = FrontParser()
  private val fronts = SyntheticFronts.all

  private fun withConsensus(blocks: List<OcrBlock>, reads: Int = 3): FrontFields {
    val consensus = IdConsensus()
    repeat(reads - 1) { parser.parse(blocks).feed(consensus) }
    return parser.parse(blocks).also { it.feed(consensus) }.toFrontFields(consensus.toField())
  }

  private fun FrontParse.idSignature(): String =
      when (val r = idRead) {
        is IdCandidateFinder.Result.Found -> "one:${r.id}"
        is IdCandidateFinder.Result.Ambiguous -> "ambiguous"
        IdCandidateFinder.Result.None -> "none"
      }

  private fun replace(fx: SyntheticFronts.Front, role: String, text: String): List<OcrBlock> =
      fx.blocks.mapIndexed { i, b -> if (fx.roles[i] == role) OcrBlock(text, b.box) else b }

  private fun dropRoles(fx: SyntheticFronts.Front, vararg roles: String): List<OcrBlock> =
      fx.blocks.filterIndexed { i, _ -> fx.roles[i] !in roles }

  // --- 1. MEDIUM: a farther block never fills a date ---------------------------------------------

  @Test
  fun item1_expiryNeverBecomesTheDobWhenDobValueDoeLabelAndDoiAreMissing() {
    var n = 0
    for (fx in fronts.filter { it.roles.contains("value:dateOfExpiry") }) {
      val expiry = fx.expectedFields.getValue("dateOfExpiry").value
      // (a) DOB value gone; (b) DOB value unreadable. Both with DOE label and DOI value gone.
      val gone = dropRoles(fx, "value:dateOfBirth", "label:dateOfExpiry", "value:dateOfIssue")
      val unreadable =
          dropRoles(fx, "label:dateOfExpiry", "value:dateOfIssue").map {
            if (fx.blocks.indexOf(it).let { i -> i >= 0 && fx.roles[i] == "value:dateOfBirth" })
                OcrBlock("~~.~~", it.box)
            else it
          }
      for (blocks in listOf(gone, unreadable)) {
        val f = withConsensus(blocks)
        assertTrue(f.dateOfBirth.status == FieldStatus.MISSING ||
            f.dateOfBirth.status == FieldStatus.UNCERTAIN, fx.id)
        assertNull(f.dateOfBirth.value, fx.id)
        assertNotEquals(expiry, f.dateOfBirth.value, fx.id)
        assertEquals(Overall.BLOCKED_ESSENTIAL_UNCERTAIN, f.overall, fx.id)
        // No other field picks the orphaned expiry date up either.
        assertTrue(f.byWireName().values.none { it.value == expiry }, fx.id)
        n++
      }
    }
    assertTrue(n >= 90, "ran $n cases")
  }

  @Test
  fun item1_unreadableNearestBlockMakesTheDateUncertainEvenWithAValidDateJustBelow() {
    for (fx in fronts.filter { "clean" in it.variants && it.roles.contains("value:dateOfBirth") }) {
      val i = fx.roles.indexOf("value:dateOfBirth")
      val box = fx.blocks[i].box
      val h = box.height
      val blocks = fx.blocks.toMutableList()
      blocks[i] = OcrBlock("~~ ~~", box) // nearest: unreadable
      // A valid date one line further down, still within one row of the label.
      blocks += OcrBlock("01.01.1980", Box(box.left, box.bottom + 2f, box.right, box.bottom + 2f + h * 0.6f))
      val f = withConsensus(blocks)
      assertEquals(FieldStatus.UNCERTAIN, f.dateOfBirth.status, fx.id)
      assertNull(f.dateOfBirth.value, fx.id)
    }
  }

  @Test
  fun item1_singleValueFieldsUseTheNearestBlockOnly() {
    for (fx in fronts.filter { "clean" in it.variants && it.roles.contains("value:gender") }) {
      // Gender value unreadable: the country value of the next column/row is not borrowed.
      val f = withConsensus(replace(fx, "value:gender", "??"))
      assertEquals(FieldStatus.UNCERTAIN, f.gender.status, fx.id)
      assertNull(f.gender.value, fx.id)
    }
  }

  // --- 2. LOW: fix penalty on a corrected proposed ID; serial + letter ---------------------------

  @Test
  fun item2_serialPlusOneConfusableLetterInTheIdZoneIsNeverARead() {
    val cards = fronts.filter {
      "clean" in it.variants && it.roles.contains("value:identityNumber") &&
          !it.roles.contains("distractor:secondId") // that card prints another ID elsewhere
    }
    for (fx in cards) {
      for (text in listOf("12345678901O", "O12345678901", "1234567890l2", "123456789012 O")) {
        val blocks = replace(fx, "value:identityNumber", text)
        assertEquals("none", parser.parse(blocks).idSignature(), "${fx.id}")
        val c = IdConsensus()
        repeat(10) { parser.parse(blocks).feed(c) }
        assertEquals(IdStatus.MISSING, c.snapshot().status, fx.id)
        val f = parser.parse(blocks).toFrontFields(c.toField())
        assertNull(f.identityNumber.value)
        assertEquals(Overall.BLOCKED_ESSENTIAL_UNCERTAIN, f.overall)
      }
    }
  }

  @Test
  fun item2_fixedIdNeedsNAgreeingReadsThenIsCorrectedWithLowerConfidence() {
    val fx = fronts.first { "clean" in it.variants && it.roles.contains("value:identityNumber") }
    val blocks = replace(fx, "value:identityNumber", "99999-1234567-O")
    val c = IdConsensus()
    for (k in 1 until c.requiredReads) {
      parser.parse(blocks).feed(c)
      val id = c.toField()
      assertNotEquals(FieldStatus.PROPOSED, id.status, "after $k reads")
      assertNull(id.value)
    }
    parser.parse(blocks).feed(c)
    val id = c.toField()
    assertEquals(FieldStatus.PROPOSED, id.status)
    assertEquals("99999-1234567-0", id.value)
    assertTrue(id.corrected)
    assertEquals(IdConsensus.CONFIDENCE_PROPOSED_CORRECTED, id.confidence)
    assertTrue(id.confidence < IdConsensus.CONFIDENCE_PROPOSED)
    // An unfixed read of the same card keeps the normal confidence.
    val clean = withConsensus(fx.blocks).identityNumber
    assertFalse(clean.corrected)
    assertEquals(IdConsensus.CONFIDENCE_PROPOSED, clean.confidence)
  }

  // --- 3. LOW: idRead not reachable from the app module ------------------------------------------

  @Test
  fun item3_idReadHasNoPublicAccessor() {
    val publicGetters =
        FrontParse::class.java.methods
            .filter { Modifier.isPublic(it.modifiers) }
            .map { it.name }
    assertFalse("getIdRead" in publicGetters, "idRead must be internal (mangled), not public API")
    assertTrue(FrontParse::class.java.declaredMethods.any { it.name.startsWith("getIdRead$") })
  }

  // --- 4. LOW: DoS caps --------------------------------------------------------------------------

  @Test
  fun item4_tooManyBlocksAreIgnoredAndCountedWithoutChangingTheCard() {
    for (fx in fronts) {
      val reference = withConsensus(fx.blocks).byWireName().mapValues { it.value.value to it.value.status }
      // Junk far below the card: last in geometry order, so it is what the cap drops.
      val junk = List(300) { OcrBlock("x$it", Box(10f, 5000f + it, 40f, 5010f + it)) }
      val blocks = (junk + fx.blocks).shuffled(kotlin.random.Random(4))
      val p = parser.parse(blocks)
      assertEquals(blocks.size - parser.config.maxBlocks, p.ignoredBlocks, fx.id)
      val f = withConsensus(blocks).byWireName().mapValues { it.value.value to it.value.status }
      assertEquals(reference, f, fx.id)
      assertEquals(0, parser.parse(fx.blocks).ignoredBlocks, fx.id)
    }
  }

  @Test
  fun item4_overlongBlockIsIgnoredNotTruncated() {
    val fx = fronts.first { "clean" in it.variants }
    // 300 characters ending in a valid-looking ID: must not be read (no truncation, no ID).
    val long = OcrBlock("A".repeat(285) + "99999-7654321-2", Box(10f, 5000f, 900f, 5020f))
    val p = parser.parse(fx.blocks + long)
    assertEquals(1, p.ignoredBlocks)
    assertEquals(parser.parse(fx.blocks).idSignature(), p.idSignature())
    assertTrue(p.toString().contains("ignored=1"))
  }

  @Test
  fun item4_floodOfBlocksStaysFast() {
    val fx = fronts.first { "clean" in it.variants }
    val flood = fx.blocks + List(20_000) { OcrBlock("Name", Box(0f, it.toFloat(), 30f, it + 10f)) }
    repeat(3) { parser.parse(flood) } // warm-up
    val t0 = System.nanoTime()
    val p = parser.parse(flood)
    val ms = (System.nanoTime() - t0) / 1e6
    assertEquals(flood.size - parser.config.maxBlocks, p.ignoredBlocks)
    println("PD-016 review item 4: ${flood.size} blocks parsed in %.2f ms".format(ms))
    assertTrue(ms < 500.0, "flood took $ms ms")
  }

  // --- 5. relationType present, never defaulted to father (wired by PD-017) ----------------------

  @Test
  fun item5_relationTypeFollowsTheLabelAndIsNeverDefaultedToFather() {
    for (fx in fronts) {
      val f = withConsensus(fx.blocks)
      val expected = fx.expectedFields.getValue("relationType")
      assertEquals(expected.value, f.relationType.value, fx.id)
      assertEquals(expected.status, f.relationType.status.wire, fx.id)
      if (expected.value == "unknown") {
        assertEquals(FieldStatus.UNCERTAIN, f.relationType.status, fx.id) // AC2: not `missing`
        assertEquals(0.0, f.relationType.confidence)
      }
      assertFalse(f.relationType.corrected)
      assertEquals(fx.expectedOverall, f.overall.wire, fx.id) // not an essential field
      val keys = f.byWireName().keys.toList()
      assertEquals(
          listOf("identityNumber", "name", "nameUrdu", "relationType", "relationName", "gender",
              "countryOfStay", "dateOfBirth", "dateOfIssue", "dateOfExpiry"),
          keys)
      // Only relationType ever carries `father` / `husband`.
      assertTrue(
          f.byWireName().filterKeys { it != "relationType" }.values
              .none { it.value == "father" || it.value == "husband" },
          fx.id)
    }
  }

  // --- QA-PD016-1: wrapped names ------------------------------------------------------------------

  private fun nameCard(fx: SyntheticFronts.Front, line1: String, line2: String, gap: Float, shift: Float): List<OcrBlock> {
    val i = fx.roles.indexOf("value:name")
    val b = fx.blocks[i].box
    val h = b.height
    val second = OcrBlock(line2, Box(b.left + shift, b.bottom + gap, b.left + shift + 150f, b.bottom + gap + h))
    // Push the Urdu name below the second line, as on a card with a wrapped name.
    return fx.blocks.mapIndexed { k, o ->
      when (fx.roles[k]) {
        "value:name" -> OcrBlock(line1, b)
        "value:nameUrdu" -> OcrBlock(o.text, Box(o.box.left, second.box.bottom + 1f, o.box.right, second.box.bottom + 1f + o.box.height))
        else -> o
      }
    } + second
  }

  @Test
  fun qa1_wrappedNameIsJoinedWithOneSpaceAndProposed() {
    for (fx in fronts.filter { "clean" in it.variants && it.roles.contains("label:relation") }) {
      val f = withConsensus(nameCard(fx, "Farzi Ahmed  Abdul", "Rehman Khan", 1f, 2f))
      assertEquals("Farzi Ahmed Abdul Rehman Khan", f.name.value, fx.id)
      assertEquals(FieldStatus.PROPOSED, f.name.status, fx.id)
      assertEquals(fx.expectedFields.getValue("relationName").value, f.relationName.value, fx.id)
    }
  }

  @Test
  fun qa1_unclearSecondLineMakesTheNameUncertainNeverTruncatedAndProposed() {
    for (fx in fronts.filter { "clean" in it.variants && it.roles.contains("label:relation") }) {
      val h = fx.blocks[fx.roles.indexOf("value:name")].box.height
      // Indented (not left-aligned), then too far down for a wrap but close: both unsure.
      for ((gap, shift) in listOf(1f to h * 1.5f, h * 0.6f to 0f)) {
        val f = withConsensus(nameCard(fx, "Farzi Ahmed Abdul", "Rehman Khan", gap, shift))
        assertNotEquals(FieldStatus.PROPOSED, f.name.status, "${fx.id} $gap/$shift")
        assertNotEquals("Rehman Khan", f.relationName.value, fx.id)
      }
    }
  }

  // --- QA-PD016-2: label merged with its value ---------------------------------------------------

  @Test
  fun qa2_prefixMatchingIsStricterThanFullLabels() {
    fun pm(t: String) = FrontLabels.matchPrefix(t)?.let { it.label to t.substring(it.valueStart) }
    assertEquals(FrontLabel.FATHER_NAME to "Naqli Khan", pm("Father Name Naqli Khan"))
    assertEquals(FrontLabel.FATHER_NAME to "Naqli Khan", pm("Fathr Name: Naqli Khan"))
    assertEquals(FrontLabel.HUSBAND_NAME to "Naqli Khan", pm("HUSBAND NAME Naqli Khan"))
    assertEquals(FrontLabel.NAME to "Farzi Khan", pm("Name Farzi Khan"))
    assertEquals(FrontLabel.DATE_OF_BIRTH to "15.03.1990", pm("Date of Birth 15.03.1990"))
    assertNull(pm("Nama Khan")) // one-word label: exact only, a name is never cut
    assertNull(pm("Fxthxr Name Naqli")) // 2 edits on a prefix: no (PD-017 budget is 1)
    assertNull(pm("Father Name")) // no value part
    assertNull(pm("Naqli Rauf Khan"))
    for (fx in fronts) for ((k, b) in fx.blocks.withIndex()) {
      if (fx.roles[k].startsWith("value:")) assertNull(FrontLabels.matchPrefix(b.text), fx.id)
    }
  }

  @Test
  fun qa2_mergedLabelValuesAreUncertainAndNeverCarryTheLabel() {
    val merges = mapOf(
        "relation" to "relationName", "dateOfBirth" to "dateOfBirth", "name" to "name",
        "dateOfExpiry" to "dateOfExpiry", "countryOfStay" to "countryOfStay")
    for (fx in fronts.filter { "clean" in it.variants && it.roles.contains("label:relation") }) {
      for ((labelRole, field) in merges) {
        val li = fx.roles.indexOf("label:$labelRole")
        val vi = fx.roles.indexOf("value:$field")
        if (li < 0 || vi < 0) continue
        val label = fx.blocks[li]
        val value = fx.blocks[vi]
        val text = label.text + " " + value.text
        val mergedBlock = OcrBlock(text, Box(label.box.left, label.box.top, label.box.left + text.length * 9f, label.box.bottom))
        val blocks = fx.blocks.filterIndexed { k, _ -> k != li && k != vi } + mergedBlock
        val f = withConsensus(blocks)
        val got = f.byWireName().getValue(field)
        assertEquals(FieldStatus.UNCERTAIN, got.status, "${fx.id} $field")
        assertEquals(withConsensus(fx.blocks).byWireName().getValue(field).value, got.value, "${fx.id} $field")
        assertTrue(f.byWireName().values.none { it.value?.contains(label.text) == true }, "${fx.id} $field")
        if (field == "dateOfBirth") assertEquals(Overall.BLOCKED_ESSENTIAL_UNCERTAIN, f.overall)
      }
    }
  }
}
