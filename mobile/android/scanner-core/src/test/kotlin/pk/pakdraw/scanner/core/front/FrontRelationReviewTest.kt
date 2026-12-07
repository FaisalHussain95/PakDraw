package pk.pakdraw.scanner.core.front

import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue
import pk.pakdraw.scanner.core.id.IdConsensus
import pk.pakdraw.scanner.core.model.Field
import pk.pakdraw.scanner.core.model.FieldStatus
import pk.pakdraw.scanner.core.model.RelationType
import pk.pakdraw.scanner.core.ocr.Box
import pk.pakdraw.scanner.core.ocr.OcrBlock
import pk.pakdraw.scanner.core.testing.SyntheticFronts

/**
 * PD-017 review round: relation region, conflicts, label noise (items 1–6). PD-010 fictitious
 * fronts and fictitious label-like strings only. Printed counts are integers.
 */
class FrontRelationReviewTest {

  private val parser = FrontParser()
  private val fronts = SyntheticFronts.all
  private val labelled = fronts.filter { it.roles.count { r -> r == "label:relation" } == 1 }
  private val clean = labelled.filter { "clean" in it.variants }

  private fun fields(blocks: List<OcrBlock>): FrontFields {
    val consensus = IdConsensus()
    var last: FrontParse? = null
    repeat(consensus.requiredReads) { last = parser.parse(blocks).also { it.feed(consensus) } }
    return last!!.toFrontFields(consensus.toField())
  }

  private fun type(fx: SyntheticFronts.Front): String = fx.expectedFields.getValue("relationType").value!!

  private fun other(t: String) = if (t == "father") "husband" else "father"

  private fun keyword(t: String) = if (t == "father") "Father" else "Husband"

  private fun replaceRole(fx: SyntheticFronts.Front, role: String, text: String): List<OcrBlock> =
      fx.blocks.mapIndexed { i, b -> if (fx.roles[i] == role) OcrBlock(text, b.box) else b }

  private fun moveRole(fx: SyntheticFronts.Front, role: String, box: Box): List<OcrBlock> =
      fx.blocks.mapIndexed { i, b -> if (fx.roles[i] == role) OcrBlock(b.text, box) else b }

  private fun box(fx: SyntheticFronts.Front, role: String): Box = fx.blocks[fx.roles.indexOf(role)].box

  private fun assertUnknownUncertain(f: Field<String>, tag: String) {
    assertEquals("unknown", f.value, tag)
    assertEquals(FieldStatus.UNCERTAIN, f.status, tag)
  }

  /** Fictitious label-like values: 1 keyword edit + ≤ 1 `name` edit from the given relation. */
  private fun labelLike(t: String): List<String> =
      if (t == "father") listOf("Fakher Nami", "Mather Nama", "Fathar Name")
      else listOf("Husbamd Nama", "Hosband Nane", "Husbant Name")

  // --- 1. QA-PD017-3: a relation label only counts where the card prints it ---------------------

  @Test
  fun item1_labelLikeValueInEveryPositionNeverYieldsTheOtherType() {
    var samples = 0
    var wrong = 0
    var proposedOwn = 0
    for (fx in clean) {
      val t = type(fx)
      val valueRoles = fx.roles.filter { it.startsWith("value:") }.distinct()
      for (v in labelLike(other(t))) {
        assertEquals(other(t), FrontLabels.match(v)?.label?.keyword) // really label-like
        for (role in valueRoles) for (dropLabel in listOf(false, true)) {
          val blocks = replaceRole(fx, role, v).filterIndexed { i, _ ->
            !(dropLabel && fx.roles[i] == "label:relation")
          }
          val f = fields(blocks)
          samples++
          if (f.relationType.value == other(t)) wrong++
          if (f.relationType.value == t && f.relationType.status == FieldStatus.PROPOSED) proposedOwn++
          // The label-like block is label text: never a value.
          assertTrue(f.byWireName().values.none { it.value == v }, "${fx.id} $role")
        }
      }
    }
    println("PD-017 review item1 label-like-value samples=$samples otherType=$wrong proposedOwn=$proposedOwn")
    assertEquals(0, wrong)
    assertEquals(0, proposedOwn) // an extra relation label anywhere is a conflict, never proposed
  }

  @Test
  fun item1_relationLabelOutsideTheRegionIsAConflict() {
    for (fx in clean) {
      val lb = box(fx, "label:relation")
      val w = lb.right - lb.left
      val h = lb.bottom - lb.top
      val nameLabel = box(fx, "label:name")
      val nameValue = box(fx, "value:name")
      val positions =
          mapOf(
              "right column" to Box(lb.left + 180f, lb.top, lb.left + 180f + w, lb.bottom),
              "bottom" to Box(lb.left, 520f, lb.left + w, 520f + h),
              "above name" to Box(nameLabel.left, nameLabel.top - 2 * h, nameLabel.left + w, nameLabel.top - h),
              "name value slot" to Box(nameValue.left, nameValue.top, nameValue.left + w, nameValue.top + h),
              "gender row" to Box(lb.left, box(fx, "label:gender").top + 2f, lb.left + w, box(fx, "label:gender").top + 2f + h),
          )
      for ((where, b) in positions) {
        val p = parser.parse(moveRole(fx, "label:relation", b))
        assertEquals(RelationLabel.CONFLICT, p.relationLabel, "${fx.id} $where")
        assertUnknownUncertain(p.relationType, "${fx.id} $where")
        assertNotEquals(FieldStatus.PROPOSED, p.relationName.status, "${fx.id} $where")
      }
    }
  }

  @Test
  fun item1_regionToleratesMissingAnchorsExceptTheNameLabel() {
    for (fx in clean) {
      val t = type(fx)
      // No Urdu name line: minimum-gap fallback, still proposed.
      val noUrdu = fields(fx.without("value:nameUrdu")).relationType
      assertEquals(t, noUrdu.value, fx.id)
      assertEquals(FieldStatus.PROPOSED, noUrdu.status, fx.id)
      // No Gender / Country row label: name-zone reach, still proposed.
      val noRow = fields(fx.blocks.filterIndexed { i, _ ->
        fx.roles[i] != "label:gender" && fx.roles[i] != "label:countryOfStay"
      }).relationType
      assertEquals(t, noRow.value, fx.id)
      assertEquals(FieldStatus.PROPOSED, noRow.status, fx.id)
      // No Name label: the region cannot be placed, so no type (safe miss).
      assertUnknownUncertain(fields(fx.without("label:name")).relationType, fx.id)
      // Small shifts inside the region keep the type.
      val lb = box(fx, "label:relation")
      for (dx in listOf(-20f, 20f)) {
        val r = fields(moveRole(fx, "label:relation", Box(lb.left + dx, lb.top, lb.right + dx, lb.bottom))).relationType
        assertEquals(t, r.value, "${fx.id} dx=$dx")
      }
    }
  }

  @Test
  fun item1_fixturesStillAtZeroConfusionsAndFullAccuracy() {
    var confusions = 0
    var notApplicable = 0
    var correct = 0
    for (fx in fronts) {
      val f = fields(fx.blocks)
      val exp = fx.expectedFields.getValue("relationType")
      if (f.relationType.value == exp.value && f.relationType.status.wire == exp.status) correct++
      when (RelationConfusion.of(RelationType.entries.single { it.wire == exp.value }, f.relationType)) {
        true -> confusions++
        null -> notApplicable++
        false -> {}
      }
    }
    println("PD-017 review relationConfusion fixtures=${fronts.size} confusions=$confusions " +
        "notApplicable=$notApplicable relationTypeCorrect=$correct")
    assertEquals(0, confusions)
    assertEquals(fronts.size, correct)
  }

  // --- 2. QA-PD017-1: rejected relation label beside an accepted one ----------------------------

  @Test
  fun item2_rejectedRelationLabelAnywhereMakesTheTypeUnknown() {
    for (fx in clean) {
      val lb = box(fx, "label:relation")
      val h = lb.bottom - lb.top
      for (bad in listOf("Hsbnd Name", "Fthr Name", "Mother Name", "Fxthxr Name:")) {
        // Stacked under the real label (in region) and far away (right column, bottom).
        for (b in listOf(Box(lb.left, lb.top + 1f, lb.right, lb.bottom + 1f),
            Box(lb.left + 300f, lb.top, lb.right + 300f, lb.bottom),
            Box(lb.left, 540f, lb.right, 540f + h))) {
          val p = parser.parse(fx.blocks + OcrBlock(bad, b))
          assertEquals(RelationLabel.CONFLICT, p.relationLabel, "${fx.id} [$bad]")
          assertUnknownUncertain(p.relationType, "${fx.id} [$bad]")
        }
        // Replacing the only label: no label, no type.
        assertUnknownUncertain(parser.parse(replaceRole(fx, "label:relation", bad)).relationType, fx.id)
      }
    }
  }

  // --- 3. QA-PD017-2: two relation labels in one block ------------------------------------------

  @Test
  fun item3_twoLabelsInOneBlockAreAConflictAndNeverAValue() {
    for (t in listOf("Husband Name Father Name", "Father Name Husband Name", "Husband Name Fathr Name",
        "Father Name Hsbnd Name", "Father Name Husband", "HUSBAND NAME: FATHER NAME:")) {
      for (fx in clean) {
        // In place of the label, and anywhere else on the card.
        val lb = box(fx, "label:relation")
        for (blocks in listOf(replaceRole(fx, "label:relation", t),
            fx.blocks + OcrBlock(t, Box(lb.left + 300f, 540f, lb.left + 600f, 560f)))) {
          val f = fields(blocks)
          assertUnknownUncertain(f.relationType, "${fx.id} two labels")
          assertTrue(f.byWireName().values.none { v ->
            v.value?.let { "Name" in it || "NAME" in it || "Husband" in it || "Father" in it } == true
          }, "${fx.id}: label text became a value")
        }
      }
    }
    assertTrue(FrontLabels.startsWithRelationLabel("Father Name"))
    assertTrue(FrontLabels.startsWithRelationLabel("Husband Naqli"))
    assertFalse(FrontLabels.startsWithRelationLabel("Naqli Rauf Khan"))
    assertFalse(FrontLabels.startsWithRelationLabel("Fakher Khan")) // 1-edit name, not a lone keyword
  }

  // --- 4. QA-PD017-4: lone keyword --------------------------------------------------------------

  @Test
  fun item4_loneKeywordIsNeverAValueAndMakesTheTypeUnknown() {
    for (fx in clean) {
      for (k in listOf("Father", "Husband", "HUSBAND:", "father.", "Husband  ")) {
        val f = fields(replaceRole(fx, "label:relation", k))
        assertUnknownUncertain(f.relationType, fx.id)
        assertTrue(f.byWireName().values.none { it.value?.trim()?.trimEnd(':', '.')?.lowercase() in setOf("father", "husband") }, fx.id)
        // A lone keyword beside a real label is a split/extra label: conflict.
        val lb = box(fx, "label:relation")
        assertUnknownUncertain(
            parser.parse(fx.blocks + OcrBlock(k, Box(lb.left + 300f, lb.top, lb.left + 380f, lb.bottom))).relationType,
            fx.id)
      }
    }
    assertTrue(FrontLabels.isLoneRelationKeyword("FATHER"))
    assertFalse(FrontLabels.isLoneRelationKeyword("Fakher")) // exact only: a name is not eaten
    assertFalse(FrontLabels.isLoneRelationKeyword("Husbands"))
  }

  // --- 5. Security LOW: rejected label as a prefix ----------------------------------------------

  @Test
  fun item5_rejectedLabelPrefixNeverPutsLabelTextOrAMotherNameIntoAValue() {
    val rel = "Naqli Rauf Khan"
    for (fx in clean) {
      val li = fx.roles.indexOf("label:relation")
      val vi = fx.roles.indexOf("value:relationName")
      val label = fx.blocks[li]
      for (prefix in listOf("Fthr Name", "Mother Name", "Hsbnd Name:", "MOTHER NAME")) {
        val text = "$prefix $rel"
        val merged = OcrBlock(text, Box(label.box.left, label.box.top, label.box.left + text.length * 9f, label.box.bottom))
        val blocks = fx.blocks.filterIndexed { k, _ -> k != li && k != vi } + merged
        val f = fields(blocks)
        assertUnknownUncertain(f.relationType, "${fx.id} [$prefix]")
        assertTrue(f.byWireName().values.none { v ->
          v.value?.let { rel in it || "Name" in it || "NAME" in it || "Nam" in it } == true
        }, "${fx.id} [$prefix]: label or merged value became a value")
      }
    }
    assertTrue(FrontLabels.hasRejectedRelationLabelPrefix("Mother Name Naqli Khan"))
    assertTrue(FrontLabels.hasRejectedRelationLabelPrefix("Fthr Name Naqli"))
    assertFalse(FrontLabels.hasRejectedRelationLabelPrefix("Father Name Naqli")) // accepted label
    assertFalse(FrontLabels.hasRejectedRelationLabelPrefix("Naqli Rauf Khan"))
    assertFalse(FrontLabels.hasRejectedRelationLabelPrefix("Mother Name")) // no value: whole-text check
  }

  // --- 6. Security LOW: edits from the same block -----------------------------------------------

  @Test
  fun item6_labelAndKeywordEditsComeFromTheSameBlock() {
    val fx = clean.first { type(it) == "father" }
    val lb = box(fx, "label:relation")
    fun twoLabels(a: String, b: String): FrontParse =
        parser.parse(fx.blocks.filterIndexed { i, _ -> fx.roles[i] != "label:relation" } +
            OcrBlock(a, lb) + OcrBlock(b, Box(lb.left, lb.top + 1f, lb.right, lb.bottom + 1f)))
    // A = (edits 1, keyword 1), B = (edits 2, keyword 0): best is A, both numbers from A.
    assertEquals(2, FrontLabels.match("FatherNme")!!.edits)
    assertEquals(0, FrontLabels.match("FatherNme")!!.keywordEdits)
    for (p in listOf(twoLabels("Fathr Name", "FatherNme"), twoLabels("FatherNme", "Fathr Name"))) {
      assertEquals(RelationLabel.FATHER, p.relationLabel)
      assertEquals(1, p.relationLabelEdits)
      assertEquals(1, p.relationKeywordEdits)
    }
    // Tie on whole edits: fewer keyword edits wins (and its confidence).
    val tie = twoLabels("Fathr Name", "Father Nme")
    assertEquals(1, tie.relationLabelEdits)
    assertEquals(0, tie.relationKeywordEdits)
    assertEquals(FrontParser.LABEL_EXACT - FrontParser.LABEL_EDIT_PENALTY, tie.relationType.confidence, 1e-9)
  }

  // --- Order independence of the new rules ------------------------------------------------------

  @Test
  fun newRulesAreOrderIndependent() {
    val rnd = Random(2017)
    for (fx in clean) {
      val lb = box(fx, "label:relation")
      val cases = listOf(
          replaceRole(fx, "value:relationName", labelLike(other(type(fx))).first()),
          fx.blocks + OcrBlock("Hsbnd Name", Box(lb.left, lb.top + 1f, lb.right, lb.bottom + 1f)),
          replaceRole(fx, "label:relation", "Husband Name Father Name"),
          moveRole(fx, "label:relation", Box(lb.left + 180f, lb.top, lb.right + 180f, lb.bottom)),
      )
      for (blocks in cases) {
        val ref = parser.parse(blocks)
        repeat(5) {
          val p = parser.parse(blocks.shuffled(rnd))
          assertEquals(ref.relationLabel, p.relationLabel, fx.id)
          assertEquals(ref.relationType, p.relationType, fx.id)
          assertEquals(ref.relationName, p.relationName, fx.id)
        }
      }
    }
  }
}
