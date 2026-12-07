package pk.pakdraw.scanner.core.front

import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import pk.pakdraw.scanner.core.id.IdConsensus
import pk.pakdraw.scanner.core.model.Field
import pk.pakdraw.scanner.core.model.FieldSource
import pk.pakdraw.scanner.core.model.FieldStatus
import pk.pakdraw.scanner.core.model.RelationType
import pk.pakdraw.scanner.core.ocr.Box
import pk.pakdraw.scanner.core.ocr.OcrBlock
import pk.pakdraw.scanner.core.testing.SyntheticFronts

/** PD-017: `relationType` from the `Father Name` / `Husband Name` label. PD-010 fictitious fronts only. */
class FrontRelationTest {

  private val parser = FrontParser()
  private val fronts = SyntheticFronts.all
  private val labelled = fronts.filter { it.roles.count { r -> r == "label:relation" } == 1 }

  private fun fields(blocks: List<OcrBlock>): FrontFields {
    val consensus = IdConsensus()
    var last: FrontParse? = null
    repeat(consensus.requiredReads) { last = parser.parse(blocks).also { it.feed(consensus) } }
    return last!!.toFrontFields(consensus.toField())
  }

  private fun relation(blocks: List<OcrBlock>): Field<String> = parser.parse(blocks).relationType

  private fun withRelationLabel(fx: SyntheticFronts.Front, text: String): List<OcrBlock> =
      fx.blocks.mapIndexed { i, b -> if (fx.roles[i] == "label:relation") OcrBlock(text, b.box) else b }

  private fun expectedType(fx: SyntheticFronts.Front): String =
      fx.expectedFields.getValue("relationType").value!!

  private fun keywordOf(fx: SyntheticFronts.Front): String =
      if (expectedType(fx) == "father") "Father" else "Husband"

  private fun assertUnknownUncertain(f: Field<String>, tag: String) {
    assertEquals("unknown", f.value, tag)
    assertEquals(FieldStatus.UNCERTAIN, f.status, tag)
    assertEquals(0.0, f.confidence, tag)
  }

  /** Every Levenshtein-1 variant (substitution, deletion, insertion over a–z) of [w]. */
  private fun oneEditVariants(w: String): Set<String> {
    val out = HashSet<String>()
    val az = 'a'..'z'
    for (i in w.indices) {
      out += w.removeRange(i, i + 1)
      for (c in az) out += w.substring(0, i) + c + w.substring(i + 1)
    }
    for (i in 0..w.length) for (c in az) out += w.substring(0, i) + c + w.substring(i)
    out -= w
    return out
  }

  // --- AC1 ---------------------------------------------------------------------------------------

  @Test
  fun ac1_fatherAndHusbandLabelsGiveTheirTypeProposed() {
    assertEquals(48, labelled.size)
    for (fx in labelled) {
      val f = fields(fx.blocks)
      assertEquals(expectedType(fx), f.relationType.value, fx.id)
      assertEquals(FieldStatus.PROPOSED, f.relationType.status, fx.id)
      assertEquals(FieldSource.FRONT, f.relationType.source)
      assertFalse(f.relationType.corrected)
    }
  }

  @Test
  fun ac1_caseSpacesAndColonsDoNotMatter() {
    for (fx in labelled.filter { "clean" in it.variants }) {
      val kw = keywordOf(fx)
      for (t in listOf("$kw Name", kw.uppercase() + " NAME", kw.lowercase() + " name",
          "$kw  Name", "  $kw Name  ", "$kw Name:", "${kw.uppercase()} NAME :", "$kw Name.",
          "${kw}Name", "$kw   Name:")) {
        val r = relation(withRelationLabel(fx, t))
        assertEquals(expectedType(fx), r.value, "${fx.id} [$t]")
        assertEquals(FieldStatus.PROPOSED, r.status, "${fx.id} [$t]")
      }
    }
  }

  @Test
  fun ac1_atMostOneEditOnTheKeyword() {
    val cases =
        mapOf(
            "Fathr Name" to FrontLabel.FATHER_NAME, // deletion
            "Fathcr Name" to FrontLabel.FATHER_NAME, // substitution
            "Fatther Name" to FrontLabel.FATHER_NAME, // insertion
            "Fa ther Name" to FrontLabel.FATHER_NAME, // stray space = 1 edit
            "Husbnd Name" to FrontLabel.HUSBAND_NAME,
            "Hu5band Name" to FrontLabel.HUSBAND_NAME, // digit dropped by normalize: 1 deletion
            "Husbamd Name" to FrontLabel.HUSBAND_NAME,
            "Fathr Nme" to FrontLabel.FATHER_NAME, // 1 on keyword + 1 on `name`: allowed
            "FatherName" to FrontLabel.FATHER_NAME, // no space; `rn` is not folded to `m` here
            "Husbrnd Name" to FrontLabel.HUSBAND_NAME, // `rn` insertion: 1 edit unfolded
            // `rn` is the OCR split of `m` (PD-016 fold): folded `fatherm` is 1 keyword edit.
            "Fatherrn Name" to FrontLabel.FATHER_NAME,
            "Fatherrnn Name" to null, // 2 edits folded or not
            // Two edits on the keyword: no label (PD-016 accepted these: whole label ≤ 2).
            "Fthr Name" to null,
            "Fxthxr Name" to null,
            "Hsbnd Name" to null,
            "Hosbamd Name" to null,
            "Fahter Name" to null, // transposition = 2 Levenshtein edits
            "Fathr Nm" to null, // name word 2 edits
            "Father" to null, // keyword alone
            "Husband" to null,
        )
    for ((t, l) in cases) assertEquals(l, FrontLabels.match(t)?.label, t)
    assertEquals(1, FrontLabels.match("Fathr Nme")!!.keywordEdits)
    assertEquals(0, FrontLabels.match("Father Nme")!!.keywordEdits)
    assertEquals(1, FrontLabels.match("Father Nme")!!.edits)
  }

  @Test
  fun ac1_oneKeywordEditOnEveryFixtureKeepsTheTypeWithLowerConfidence() {
    for (fx in labelled.filter { "clean" in it.variants }) {
      val kw = keywordOf(fx).lowercase()
      val exact = relation(withRelationLabel(fx, "${keywordOf(fx)} Name"))
      assertEquals(FrontParser.LABEL_EXACT, exact.confidence, 1e-9)
      for (v in oneEditVariants(kw)) {
        val r = relation(withRelationLabel(fx, "$v name"))
        assertEquals(expectedType(fx), r.value, "${fx.id} [$v]")
        assertEquals(FieldStatus.PROPOSED, r.status, "${fx.id} [$v]")
        assertTrue(r.confidence < exact.confidence, "${fx.id} [$v]")
      }
    }
  }

  @Test
  fun confidenceReflectsWhereTheEditIs() {
    val fx = labelled.first { "clean" in it.variants && expectedType(it) == "father" }
    val exact = relation(fx.blocks).confidence
    val nameEdit = relation(withRelationLabel(fx, "Father Nme")).confidence
    val kwEdit = relation(withRelationLabel(fx, "Fathr Name")).confidence
    val both = relation(withRelationLabel(fx, "Fathr Nme"))
    assertEquals(FrontParser.LABEL_EXACT, exact, 1e-9)
    assertTrue(exact > nameEdit && nameEdit > kwEdit && kwEdit > both.confidence)
    assertEquals(FieldStatus.PROPOSED, both.status) // still ≥ minProposedConfidence
    val p = parser.parse(withRelationLabel(fx, "Fathr Nme"))
    assertEquals(1, p.relationKeywordEdits)
    assertEquals(2, p.relationLabelEdits)
  }

  // --- Keyword confusions ------------------------------------------------------------------------

  @Test
  fun keywordConfusionsAndSuffixes() {
    // Mother is 2 keyword edits from father (m→f, o→a): never a relation label.
    assertNull(FrontLabels.match("Mother Name"))
    assertNull(FrontLabels.match("MOTHER NAME:"))
    // Plural / possessive: 1 keyword edit, accepted as the same relation (legacy wording), and
    // can only map to its own keyword.
    assertEquals(FrontLabel.FATHER_NAME, FrontLabels.match("Fathers Name")?.label)
    assertEquals(FrontLabel.FATHER_NAME, FrontLabels.match("Father's Name")?.label)
    assertEquals(FrontLabel.HUSBAND_NAME, FrontLabels.match("Husbands Name")?.label)
    assertEquals(FrontLabel.HUSBAND_NAME, FrontLabels.match("Husband's Name:")?.label)
    // A suffix of two letters is 2 edits: no.
    assertNull(FrontLabels.match("Fatherly Name"))
    assertNull(FrontLabels.match("Husbandry Name"))
    // Mother/Fathers on a fixture: no father/husband value, the block is never a value either.
    for (fx in labelled.filter { "clean" in it.variants }) {
      val f = fields(withRelationLabel(fx, "Mother Name"))
      assertUnknownUncertain(f.relationType, fx.id)
      assertTrue(f.byWireName().values.none { it.value?.contains("Mother") == true }, fx.id)
    }
  }

  @Test
  fun noSingleEditTurnsOneKeywordIntoTheOther() {
    // The keywords are 7 edits apart (no common letter in a usable position), so a 1-edit OCR error can never flip the relation: a
    // string within 1 edit of both would put them ≤ 2 apart (triangle inequality).
    assertEquals(7, FrontLabels.boundedDistance("father", "husband", 10))
    for ((kw, own, other) in listOf(
        Triple("father", FrontLabel.FATHER_NAME, "husband"),
        Triple("husband", FrontLabel.HUSBAND_NAME, "father"))) {
      for (v in oneEditVariants(kw)) {
        assertTrue(FrontLabels.boundedDistance(v, other, 1) > 1, v)
        assertEquals(own, FrontLabels.match("$v name")?.label, v)
        val pm = FrontLabels.matchPrefix("$v name Naqli Khan")
        assertEquals(own, pm?.label, v)
      }
    }
  }

  @Test
  fun aLabelWithAnEditOnBothKeywordsIsUnknown() {
    for (fx in labelled.filter { "clean" in it.variants }) {
      // Two blocks, each 1 edit off its keyword: unknown (the second, in the right column, is
      // also out of the relation region: CONFLICT).
      val i = fx.roles.indexOf("label:relation")
      val b = fx.blocks[i].box
      val second = OcrBlock("Husbnd Name", Box(b.right + 20f, b.top, b.right + 140f, b.bottom))
      val blocks = withRelationLabel(fx, "Fathr Name") + second
      val p = parser.parse(blocks)
      assertTrue(p.relationLabel == RelationLabel.BOTH || p.relationLabel == RelationLabel.CONFLICT, fx.id)
      assertUnknownUncertain(p.relationType, fx.id)
      // One block carrying both keywords: matches neither.
      for (t in listOf("Father/Husband Name", "Father Husband Name", "Fathr/Husbnd Name")) {
        assertNull(FrontLabels.match(t), t)
        val r = relation(withRelationLabel(fx, t))
        assertUnknownUncertain(r, "${fx.id} [$t]")
      }
    }
  }

  // --- AC2 ---------------------------------------------------------------------------------------

  @Test
  fun ac2_neitherLabelIsUnknownUncertainNeverFather() {
    val fx = fronts.single { it.id == "front-cnic-035-no-relation-label" }
    assertUnknownUncertain(fields(fx.blocks).relationType, fx.id)
    for (fx2 in labelled) {
      val r = fields(fx2.without("label:relation")).relationType
      assertUnknownUncertain(r, fx2.id)
    }
    // Rejected labels (2 keyword edits) are no label at all.
    for (fx2 in labelled.filter { "clean" in it.variants }) {
      for (t in listOf("Fthr Name", "Hsbnd Name", "Fxthxr Name")) {
        val f = fields(withRelationLabel(fx2, t))
        assertUnknownUncertain(f.relationType, "${fx2.id} [$t]")
        assertTrue(f.byWireName().values.none { it.value == t }, "${fx2.id}: label text became a value")
      }
    }
  }

  @Test
  fun ac2_bothLabelsAreUnknownUncertain() {
    val fx = fronts.single { it.id == "front-nicop-036-both-relation-labels" }
    val p = parser.parse(fx.blocks)
    // The fixture prints the second label in the right column: out of region → CONFLICT.
    assertEquals(RelationLabel.CONFLICT, p.relationLabel)
    assertUnknownUncertain(p.relationType, fx.id)
    // Both labels in the relation region (stacked in the left column): BOTH.
    val li = fx.roles.indexOfFirst { it == "label:relation" }
    val lb = fx.blocks[li].box
    val stacked = fx.blocks.filterIndexed { k, _ -> fx.roles[k] != "label:relation" } +
        OcrBlock("Father Name", lb) +
        OcrBlock("Husband Name", Box(lb.left, lb.top + 1f, lb.right, lb.bottom + 1f))
    val p2 = parser.parse(stacked)
    assertEquals(RelationLabel.BOTH, p2.relationLabel)
    assertUnknownUncertain(p2.relationType, fx.id)
    assertUnknownUncertain(fields(fx.blocks).relationType, fx.id)
  }

  @Test
  fun ac2_relationTypeIsNeverMissing() {
    for (fx in fronts) assertNotEquals(FieldStatus.MISSING, fields(fx.blocks).relationType.status, fx.id)
    assertUnknownUncertain(parser.parse(emptyList()).relationType, "empty")
  }

  // --- Merged block, missing value, shuffled order ----------------------------------------------

  @Test
  fun mergedLabelAndValueBlockSetsTheType() {
    for (fx in labelled.filter { "clean" in it.variants }) {
      val li = fx.roles.indexOf("label:relation")
      val vi = fx.roles.indexOf("value:relationName")
      val label = fx.blocks[li]
      val value = fx.blocks[vi]
      for ((labelText, kwEdits) in listOf("${keywordOf(fx)} Name" to 0,
          (if (expectedType(fx) == "father") "Fathr Name" else "Husbnd Name") to 1)) {
        val text = "$labelText ${value.text}"
        val merged = OcrBlock(text, Box(label.box.left, label.box.top, label.box.left + text.length * 9f, label.box.bottom))
        val blocks = fx.blocks.filterIndexed { k, _ -> k != li && k != vi } + merged
        val p = parser.parse(blocks)
        assertEquals(expectedType(fx), p.relationType.value, fx.id)
        assertEquals(FieldStatus.PROPOSED, p.relationType.status, fx.id)
        assertEquals(kwEdits, p.relationKeywordEdits, fx.id)
        assertEquals(value.text, p.relationName.value, fx.id)
        assertEquals(FieldStatus.UNCERTAIN, p.relationName.status, fx.id) // merged value: agent confirms
      }
      // Two keyword edits in a merged block: no label, no type.
      val text = (if (expectedType(fx) == "father") "Fthr Name " else "Hsbnd Name ") + value.text
      val merged = OcrBlock(text, Box(label.box.left, label.box.top, label.box.left + text.length * 9f, label.box.bottom))
      val r = relation(fx.blocks.filterIndexed { k, _ -> k != li && k != vi } + merged)
      assertUnknownUncertain(r, fx.id)
    }
  }

  /**
   * PD-017 review (QA-PD017-3): a single relation label with no Latin value under it cannot be
   * told apart from a label-like value, so it gives no type (`unknown`, safe miss). This reverses
   * the first PD-017 behaviour (type set from the label alone).
   */
  @Test
  fun labelWithoutLatinValueGivesUnknownAndTheNameIsMissing() {
    for (fx in labelled) {
      val p = parser.parse(fx.without("value:relationName"))
      assertEquals(RelationLabel.CONFLICT, p.relationLabel, fx.id)
      assertUnknownUncertain(p.relationType, fx.id)
      assertEquals(FieldStatus.MISSING, p.relationName.status, fx.id)
      assertNull(p.relationName.value, fx.id)
    }
  }

  @Test
  fun shuffledBlockOrderGivesTheSameRelation() {
    val rnd = Random(17)
    for (fx in fronts) {
      val ref = relation(fx.blocks)
      repeat(10) {
        val r = relation(fx.blocks.shuffled(rnd))
        assertEquals(ref.value, r.value, fx.id)
        assertEquals(ref.status, r.status, fx.id)
        assertEquals(ref.confidence, r.confidence, fx.id)
      }
    }
  }

  // --- AC3: 0 father/husband confusions (PD-030 `relationConfusion`) ----------------------------

  @Test
  fun ac3_zeroFatherHusbandConfusionsOnThePd010Set() {
    var samples = 0
    var confusions = 0
    var notApplicable = 0
    var unknownOnLabelled = 0
    fun count(expected: RelationType, got: Field<String>) {
      samples++
      when (RelationConfusion.of(expected, got)) {
        null -> notApplicable++
        true -> confusions++
        false -> if (got.value == "unknown") unknownOnLabelled++
      }
    }
    fun typeOf(fx: SyntheticFronts.Front) = RelationType.entries.single { it.wire == expectedType(fx) }
    // (a) The 50 fixtures as generated.
    for (fx in fronts) count(typeOf(fx), fields(fx.blocks).relationType)
    val fixtureConfusions = confusions
    assertEquals(50, samples)
    assertEquals(2, notApplicable) // no label, both labels
    assertEquals(0, unknownOnLabelled)
    // (b) Stress: every 1-edit variant of the keyword, on every labelled fixture.
    for (fx in labelled) {
      for (v in oneEditVariants(keywordOf(fx).lowercase())) {
        count(typeOf(fx), relation(withRelationLabel(fx, "$v Name")))
      }
    }
    // PD-030-ready integers only: no value, no fixture ID.
    println("PD-017 AC3 relationConfusion fixtures=50 confusions=$fixtureConfusions")
    println("PD-017 AC3 relationConfusion stress samples=$samples confusions=$confusions " +
        "notApplicable=$notApplicable unknown=$unknownOnLabelled")
    assertEquals(0, fixtureConfusions)
    assertEquals(0, confusions)
    assertEquals(0, unknownOnLabelled) // every 1-edit keyword still reads its own type
  }

  @Test
  fun relationConfusionIsBooleanOrNotApplicable() {
    fun f(v: String) = Field(v, 0.9, FieldStatus.PROPOSED, FieldSource.FRONT)
    val unknown = Field("unknown", 0.0, FieldStatus.UNCERTAIN, FieldSource.FRONT)
    assertEquals(true, RelationConfusion.of(RelationType.FATHER, f("husband")))
    assertEquals(true, RelationConfusion.of(RelationType.HUSBAND, f("father")))
    assertEquals(true, RelationConfusion.of(RelationType.HUSBAND, Field("father", 0.3, FieldStatus.UNCERTAIN, FieldSource.FRONT)))
    assertEquals(false, RelationConfusion.of(RelationType.FATHER, f("father")))
    assertEquals(false, RelationConfusion.of(RelationType.FATHER, unknown))
    assertNull(RelationConfusion.of(RelationType.UNKNOWN, f("father")))
  }

  // --- Privacy -----------------------------------------------------------------------------------

  @Test
  fun toStringsCarryNoText() {
    val m = assertNotNull(FrontLabels.match("Fathr Name"))
    val pm = assertNotNull(FrontLabels.matchPrefix("Husbnd Name Naqli Rauf Khan"))
    val texts = listOf(m.toString(), pm.toString())
    for (t in texts) {
      assertFalse(t.contains("Naqli") || t.contains("Fathr") || t.contains("Husbnd"), t)
    }
    for (fx in labelled) {
      val p = parser.parse(fx.blocks)
      val s = p.toString() + p.relationType.toString() + fields(fx.blocks).toString()
      assertFalse(s.contains(fx.expectedFields.getValue("relationName").value!!), fx.id)
      assertFalse(s.contains("value=${expectedType(fx)}"), fx.id)
    }
  }
}
