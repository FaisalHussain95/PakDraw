package pk.pakdraw.scanner.core.front

import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue
import pk.pakdraw.scanner.core.id.IdConsensus
import pk.pakdraw.scanner.core.model.Field
import pk.pakdraw.scanner.core.model.FieldStatus
import pk.pakdraw.scanner.core.ocr.Box
import pk.pakdraw.scanner.core.ocr.OcrBlock
import pk.pakdraw.scanner.core.testing.SyntheticFronts

/**
 * QA regression tests for PD-017 (docs/qa/PD-017.md): `relationType` from the printed
 * `Father Name` / `Husband Name` label. The product risk is the "Wife of / Daughter of" display:
 * a husband label must never yield `father` and the reverse, under any corruption we can build.
 *
 * PD-010 fictitious fronts only, plus fictitious adversarial strings. Printed counts are integers.
 */
class FrontRelationQaTest {

  private val parser = FrontParser()
  private val fronts = SyntheticFronts.all
  private val labelled = fronts.filter { it.roles.count { r -> r == "label:relation" } == 1 }
  private val cleanLabelled = labelled.filter { "clean" in it.variants }

  private fun fields(blocks: List<OcrBlock>): FrontFields {
    val consensus = IdConsensus()
    var last: FrontParse? = null
    repeat(consensus.requiredReads) { last = parser.parse(blocks).also { it.feed(consensus) } }
    return last!!.toFrontFields(consensus.toField())
  }

  private fun relation(blocks: List<OcrBlock>): Field<String> = parser.parse(blocks).relationType

  private fun type(fx: SyntheticFronts.Front): String = fx.expectedFields.getValue("relationType").value!!

  private fun other(t: String): String = if (t == "father") "husband" else "father"

  private fun labelOf(t: String): FrontLabel =
      if (t == "father") FrontLabel.FATHER_NAME else FrontLabel.HUSBAND_NAME

  private fun keyword(t: String): String = if (t == "father") "Father" else "Husband"

  private fun replaceRole(fx: SyntheticFronts.Front, role: String, text: String): List<OcrBlock> =
      fx.blocks.mapIndexed { i, b -> if (fx.roles[i] == role) OcrBlock(text, b.box) else b }

  private fun assertUnknownUncertain(f: Field<String>, tag: String) {
    assertEquals("unknown", f.value, tag)
    assertEquals(FieldStatus.UNCERTAIN, f.status, tag)
  }

  /** Never the other relation: its own type, or `unknown` + `uncertain`. */
  private fun assertOwnOrUnknown(own: String, f: Field<String>, tag: String) {
    assertNotEquals(other(own), f.value, tag)
    if (f.value != own) assertUnknownUncertain(f, tag)
  }

  // --- Edit generators -----------------------------------------------------------------------

  /** OCR-relevant alphabet: letters, the digits/pipe `normalize` maps to letters, separators. */
  private val alphabet: List<Char> = ('a'..'z').toList() + listOf('0', '1', '|', ' ', '\'', ':', '.')

  private fun oneEdit(w: String, chars: List<Char>): Set<String> {
    val out = HashSet<String>()
    for (i in w.indices) {
      out += w.removeRange(i, i + 1)
      for (c in chars) out += w.substring(0, i) + c + w.substring(i + 1)
    }
    for (i in 0..w.length) for (c in chars) out += w.substring(0, i) + c + w.substring(i)
    return out
  }

  /** Every string within 2 Levenshtein edits of [w] over [chars] (includes [w] and 1-edit ones). */
  private fun upToTwoEdits(w: String, chars: List<Char>): Set<String> {
    val one = oneEdit(w, chars)
    val out = HashSet<String>(one.size * 400)
    out += w
    out += one
    for (v in one) out += oneEdit(v, chars)
    return out
  }

  private fun randomEdits(w: String, n: Int, rnd: Random): String {
    var s = w
    repeat(n) {
      val c = alphabet[rnd.nextInt(alphabet.size)]
      s =
          when (if (s.isEmpty()) 2 else rnd.nextInt(3)) {
            0 -> s.removeRange(rnd.nextInt(s.length).let { it..it })
            1 -> rnd.nextInt(s.length).let { i -> s.substring(0, i) + c + s.substring(i + 1) }
            else -> rnd.nextInt(s.length + 1).let { i -> s.substring(0, i) + c + s.substring(i) }
          }
    }
    return s
  }

  // --- Adversarial: a relation label never flips to the other relation ------------------------

  /**
   * Exhaustive: every string within 2 edits of `father name` / `husband name` (OCR alphabet incl.
   * `0`, `1`, `|`, space, `'`, `:`, `.`) never matches the other relation label, alone
   * ([FrontLabels.match]) or merged with a value ([FrontLabels.matchPrefix]).
   */
  @Test
  fun adv_everyTwoEditCorruptionOfARelationLabelNeverMatchesTheOtherRelation() {
    var samples = 0
    var flips = 0
    var own = 0
    for (t in listOf("father", "husband")) {
      val otherLabel = labelOf(other(t))
      for (v in upToTwoEdits("$t name", alphabet)) {
        samples++
        val m = FrontLabels.match(v)?.label
        val pm = FrontLabels.matchPrefix("$v Naqli Rauf")?.label
        if (m == otherLabel || pm == otherLabel) {
          flips++
          if (flips <= 5) println("PD-017 QA flip sample len=${v.length}")
        }
        if (m == labelOf(t)) own++
      }
    }
    println("PD-017 QA adversarial 2-edit label samples=$samples flips=$flips ownLabel=$own")
    assertTrue(samples > 500_000, "samples=$samples")
    assertEquals(0, flips)
  }

  /** Random 3- and 4-edit corruptions (seeded): still never the other relation. */
  @Test
  fun adv_randomThreeAndFourEditCorruptionsNeverMatchTheOtherRelation() {
    val rnd = Random(20261207)
    var samples = 0
    var flips = 0
    for (t in listOf("father", "husband")) {
      val otherLabel = labelOf(other(t))
      for (n in 3..4) {
        repeat(100_000) {
          val v = randomEdits("$t name", n, rnd)
          samples++
          if (FrontLabels.match(v)?.label == otherLabel ||
              FrontLabels.matchPrefix("$v Naqli Rauf")?.label == otherLabel) flips++
        }
      }
    }
    println("PD-017 QA adversarial 3/4-edit label samples=$samples flips=$flips")
    assertEquals(0, flips)
    // Why: turning one keyword into the other takes at least this many edits.
    val d = FrontLabels.boundedDistance("father", "husband", 10)
    assertTrue(d - FrontLabels.MAX_KEYWORD_EDITS >= 5, "keyword distance $d")
  }

  /**
   * Full parser, exhaustive on one clean fixture per relation: every 2-edit keyword variant
   * (a–z) gives the fixture's own type or `unknown`/`uncertain`, never the other type.
   */
  @Test
  fun adv_fullParserTwoEditKeywordNeverFlipsTheType() {
    var samples = 0
    var flips = 0
    var unknown = 0
    var proposedOwn = 0
    for (t in listOf("father", "husband")) {
      val fx = cleanLabelled.first { type(it) == t }
      for (v in upToTwoEdits(t, ('a'..'z').toList())) {
        val r = relation(replaceRole(fx, "label:relation", "$v Name"))
        samples++
        when (r.value) {
          other(t) -> flips++
          "unknown" -> {
            unknown++
            assertEquals(FieldStatus.UNCERTAIN, r.status, v.length.toString())
          }
          t -> if (r.status == FieldStatus.PROPOSED) proposedOwn++
        }
      }
    }
    println("PD-017 QA adversarial parser 2-edit keyword samples=$samples flips=$flips " +
        "unknown=$unknown proposedOwn=$proposedOwn")
    assertEquals(0, flips)
  }

  /** Random corruption of the label on every labelled fixture (incl. corrupted ones), 1–4 edits. */
  @Test
  fun adv_fullParserRandomCorruptionOnEveryLabelledFixtureNeverFlips() {
    val rnd = Random(17017)
    var samples = 0
    var flips = 0
    for (fx in labelled) {
      val t = type(fx)
      repeat(200) {
        val v = randomEdits("${keyword(t)} Name", 1 + rnd.nextInt(4), rnd)
        samples++
        if (relation(replaceRole(fx, "label:relation", v)).value == other(t)) flips++
      }
    }
    println("PD-017 QA adversarial parser random samples=$samples flips=$flips")
    assertEquals(0, flips)
  }

  /**
   * No *other* printed block (headers, other labels, names, dates, ID, ghost number, signature),
   * as read or with any single edit, matches a relation label of the other type.
   */
  @Test
  fun adv_noOtherBlockOrItsOneEditVariantReadsAsTheOtherRelationLabel() {
    var samples = 0
    var flips = 0
    val chars = ('a'..'z').toList() + listOf(' ')
    for (fx in fronts.filter { type(it) != "unknown" }) {
      val otherLabel = labelOf(other(type(fx)))
      for ((i, b) in fx.blocks.withIndex()) {
        if (fx.roles[i] == "label:relation") continue
        for (v in oneEdit(b.text, chars) + b.text) {
          samples++
          if (FrontLabels.match(v)?.label == otherLabel || FrontLabels.matchPrefix(v)?.label == otherLabel) flips++
        }
      }
    }
    println("PD-017 QA other-block 1-edit samples=$samples flips=$flips")
    assertEquals(0, flips)
  }

  // --- Both labels present, one corrupted -------------------------------------------------------

  private val both by lazy { fronts.single { it.id == "front-nicop-036-both-relation-labels" } }

  private fun bothWith(original: String, text: String): List<OcrBlock> =
      both.blocks.mapIndexed { i, b ->
        if (both.roles[i] == "label:relation" && b.text == original) OcrBlock(text, b.box) else b
      }

  /** Unreadable corruption of one label: the result is never the corrupted label's type. */
  @Test
  fun both_heavilyCorruptedLabelNeverYieldsItsOwnType() {
    for ((orig, t) in listOf("Father Name" to "father", "Husband Name" to "husband")) {
      for (bad in listOf("~~~~", "Fxxxxx Nxxx", "Hxxxxxx Nxxx", "", "Name")) {
        val r = relation(bothWith(orig, bad))
        assertNotEquals(t, r.value, "$orig corrupted (len ${bad.length})")
      }
    }
  }

  /**
   * Regression for BUG QA-PD017-1 (fixed). One label of a both-label front read 2 keyword edits off (`Hsbnd Name`,
   * `Fthr Name`): the parser classifies it as relation-label text
   * ([FrontLabels.isRejectedRelationLabel]) but the remaining label alone is `proposed`, so AC2
   * ("given both → unknown") is lost to one OCR error.
   */
  @Test
  fun both_rejectedSecondLabelKeepsTheTypeUnknown() {
    for ((orig, bad) in listOf("Husband Name" to "Hsbnd Name", "Father Name" to "Fthr Name",
        "Husband Name" to "Hosbamd Name", "Father Name" to "Fxthxr Name")) {
      assertTrue(FrontLabels.isRejectedRelationLabel(bad), bad)
      assertUnknownUncertain(relation(bothWith(orig, bad)), "$orig -> 2-edit")
    }
  }

  /**
   * Regression for BUG QA-PD017-2 (fixed). Both labels on one OCR line (`Husband Name Father Name`): the prefix match
   * takes the first label, proposes its type, and the second label's text becomes relationName.
   */
  @Test
  fun both_twoLabelsInOneBlockAreUnknownAndNeverAValue() {
    for (fx in cleanLabelled) {
      for (t in listOf("Husband Name Father Name", "Father Name Husband Name", "Husband Name Fathr Name")) {
        val f = fields(replaceRole(fx, "label:relation", t))
        assertUnknownUncertain(f.relationType, "${fx.id} [two labels]")
        assertTrue(f.byWireName().values.none { v -> v.value?.let { "Name" in it && ("Fath" in it || "Husb" in it) } == true },
            "${fx.id}: label text became a value")
      }
    }
  }

  // --- A value that looks like a relation label -------------------------------------------------

  /**
   * Regression for BUG QA-PD017-3 (fixed) (residual risk, constructed). Husband front, `Husband Name` not read, and a
   * fictitious Latin value one edit from `father` + one from `name` (`Fakher Nami`, `Mather Nama`):
   * the value is read as a `Father Name` label and `father` is **proposed** on a husband card.
   * With the husband label read, the same value gives BOTH → unknown (safe).
   */
  @Test
  fun valueOneEditFromAFatherLabelNeverProposesFatherOnAHusbandCard() {
    for (fx in cleanLabelled.filter { type(it) == "husband" }) {
      val vi = fx.roles.indexOf("value:relationName")
      for (v in listOf("Fakher Nami", "Mather Nama")) {
        val blocks = fx.blocks.filterIndexed { i, _ -> fx.roles[i] != "label:relation" }
            .map { b -> if (b === fx.blocks[vi]) OcrBlock(v, b.box) else b }
        val r = relation(blocks)
        assertNotEquals("father", r.value, "${fx.id} label-like value")
      }
    }
  }

  @Test
  fun valueOneEditFromAFatherLabelWithTheHusbandLabelReadIsUnknown() {
    for (fx in cleanLabelled.filter { type(it) == "husband" }) {
      val r = relation(replaceRole(fx, "value:relationName", "Fakher Nami"))
      assertUnknownUncertain(r, fx.id)
    }
  }

  // --- Split label, keyword alone ---------------------------------------------------------------

  /** `Father` and `Name` read as two blocks: a safe miss, and `Name` does not steal the holder's name. */
  @Test
  fun splitLabelIsUnknownAndNeverProposesARelationValue() {
    for (fx in cleanLabelled) {
      val li = fx.roles.indexOf("label:relation")
      val b = fx.blocks[li].box
      val w = b.right - b.left
      val blocks = fx.blocks.filterIndexed { i, _ -> i != li } +
          OcrBlock(keyword(type(fx)), Box(b.left, b.top, b.left + w * 0.6f, b.bottom)) +
          OcrBlock("Name", Box(b.left + w * 0.66f, b.top, b.right, b.bottom))
      val f = fields(blocks)
      assertUnknownUncertain(f.relationType, fx.id)
      assertNotEquals(FieldStatus.PROPOSED, f.relationName.status, fx.id)
      assertEquals(fx.expectedFields.getValue("name").value, f.name.value, fx.id)
      assertEquals(FieldStatus.PROPOSED, f.name.status, fx.id)
    }
  }

  /**
   * Regression for BUG QA-PD017-4 (fixed) (minor). A keyword alone (`Father`, `Husband`) is not label text for the
   * parser, so it becomes `relationName` (uncertain) instead of being excluded.
   */
  @Test
  fun loneKeywordIsNeverAValue() {
    for (fx in cleanLabelled) {
      val f = fields(replaceRole(fx, "label:relation", keyword(type(fx))))
      assertTrue(f.byWireName().values.none { it.value == "Father" || it.value == "Husband" }, fx.id)
    }
  }

  // --- Relation label on a different row ----------------------------------------------------------

  /**
   * Relation section (label + values) printed above the Name section: out of the printed relation
   * region, so the type is its own or `unknown`/`uncertain` (CONFLICT), never the other relation,
   * and the holder's and relation names are never swapped.
   */
  @Test
  fun relationSectionAboveNameSectionNeverFlipsTypeOrSwapsNames() {
    for (fx in cleanLabelled) {
      val nameRoles = setOf("label:name", "value:name", "value:nameUrdu")
      val relRoles = setOf("label:relation", "value:relationName", "value:relationNameUrdu")
      val nameTop = fx.blocks.filterIndexed { i, _ -> fx.roles[i] in nameRoles }.minOf { it.box.top }
      val relTop = fx.blocks.filterIndexed { i, _ -> fx.roles[i] in relRoles }.minOf { it.box.top }
      val dy = relTop - nameTop
      val swapped = fx.blocks.mapIndexed { i, b ->
        when (fx.roles[i]) {
          in nameRoles -> OcrBlock(b.text, Box(b.box.left, b.box.top + dy, b.box.right, b.box.bottom + dy))
          in relRoles -> OcrBlock(b.text, Box(b.box.left, b.box.top - dy, b.box.right, b.box.bottom - dy))
          else -> b
        }
      }
      val f = fields(swapped)
      assertOwnOrUnknown(type(fx), f.relationType, fx.id)
      assertNotEquals(fx.expectedFields.getValue("relationName").value, f.name.value, fx.id)
      assertNotEquals(fx.expectedFields.getValue("name").value, f.relationName.value, fx.id)
    }
  }

  /**
   * Relation label displaced to the right column of the relation row, or to the bottom of the
   * card: the type is its own or `unknown`/`uncertain`, never the other relation, and no other
   * field's value becomes relationName.
   */
  @Test
  fun displacedRelationLabelNeverFlipsTypeOrTakesAnotherFieldsValue() {
    for (fx in cleanLabelled) {
      val li = fx.roles.indexOf("label:relation")
      val b = fx.blocks[li].box
      val w = b.right - b.left
      val h = b.bottom - b.top
      for (box in listOf(Box(700f, b.top, 700f + w, b.bottom), Box(b.left, 520f, b.left + w, 520f + h))) {
        val f = fields(fx.blocks.mapIndexed { i, o -> if (i == li) OcrBlock(o.text, box) else o })
        assertOwnOrUnknown(type(fx), f.relationType, fx.id)
        val rel = f.relationName.value
        val others = f.byWireName().filterKeys { it != "relationName" && it != "relationType" }.values.mapNotNull { it.value }
        assertTrue(rel == null || rel !in others, "${fx.id}: relationName took another field's value")
        assertEquals(fx.expectedFields.getValue("name").value, f.name.value, fx.id)
      }
    }
  }

  // --- Urdu relation labels ---------------------------------------------------------------------

  /**
   * Urdu relation labels are not documented in docs/card-layouts.md (only the Latin `Father Name`
   * / `Husband Name` are), and the parser reads Latin labels only. An Urdu label must fail safe:
   * no type is guessed from it, and it never overrides a Latin label.
   */
  @Test
  fun urduRelationLabelsNeverSetOrFlipTheType() {
    val urdu = listOf("ولدیت", "زوجہ", "والد کا نام", "شوہر کا نام", "ولد", "زوجہ:")
    for (fx in cleanLabelled) {
      for (u in urdu) {
        val alone = fields(replaceRole(fx, "label:relation", u))
        assertUnknownUncertain(alone.relationType, "${fx.id} urdu-only")
        val b = fx.blocks[fx.roles.indexOf("label:relation")].box
        val plus = fx.blocks + OcrBlock(u, Box(b.right + 200f, b.top, b.right + 300f, b.bottom))
        val r = relation(plus)
        assertEquals(type(fx), r.value, "${fx.id} latin+urdu")
        assertEquals(FieldStatus.PROPOSED, r.status, "${fx.id} latin+urdu")
      }
    }
  }

  // --- AC1 extras -------------------------------------------------------------------------------

  @Test
  fun ac1_mixedCaseAndOcrDigitSubstitutions() {
    for (fx in cleanLabelled) {
      val t = type(fx)
      val variants =
          if (t == "father") listOf("fAtHeR nAmE", "FATHER Narne", "Fat1er Name", "Fath3r Name", "|ather Name")
          else listOf("hUsBaNd NaMe", "HUSBAND NARNE", "Husband N4me", "Hu5band Name", "Husbarnd Name")
      for (v in variants) {
        val r = relation(replaceRole(fx, "label:relation", v))
        assertEquals(t, r.value, "${fx.id} variant")
        assertEquals(FieldStatus.PROPOSED, r.status, "${fx.id} variant")
      }
    }
  }

  /** AC2 counts on the fixture set: never `missing`, never `father` without a Father label. */
  @Test
  fun ac2_noFixtureWithoutAFatherLabelEverReadsFather() {
    var checked = 0
    for (fx in fronts) {
      val noFather = fx.blocks.filterIndexed { i, b -> !(fx.roles[i] == "label:relation" && "ath" in b.text) }
      val f = fields(noFather)
      checked++
      assertNotEquals("father", f.relationType.value, fx.id)
      assertNotEquals(FieldStatus.MISSING, f.relationType.status, fx.id)
    }
    println("PD-017 QA ac2 father-label-removed fronts=$checked")
  }
}
