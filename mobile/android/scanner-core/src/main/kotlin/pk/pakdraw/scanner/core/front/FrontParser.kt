package pk.pakdraw.scanner.core.front

import pk.pakdraw.scanner.core.id.IdCandidateFinder
import pk.pakdraw.scanner.core.model.Field
import pk.pakdraw.scanner.core.model.FieldSource
import pk.pakdraw.scanner.core.model.FieldStatus
import pk.pakdraw.scanner.core.model.RelationType
import pk.pakdraw.scanner.core.model.Sex
import pk.pakdraw.scanner.core.ocr.Box
import pk.pakdraw.scanner.core.ocr.OcrBlock
import pk.pakdraw.scanner.core.text.CardDate
import pk.pakdraw.scanner.core.text.ScriptNormalizer

/**
 * Tunables of [FrontParser]. Distances are in multiples of the median label height, so they do
 * not depend on the capture resolution. Holds no card data.
 */
data class FrontParserConfig(
    /**
     * Max vertical gap between a label's bottom and a value's top, per kind of label. A
     * single-value label (gender, country, ID, dates) owns about one row only: on the PD-010 set
     * the value sits ≤ 0.8 label height below it, and the next row's value is ≥ 4 below.
     */
    val valueGapLabelHeights: Float = 2f,
    /** `Father/Husband Name`: Latin line, then Urdu line (≤ 2.7 on PD-010). */
    val relationGapLabelHeights: Float = 4f,
    /**
     * `Name`: Latin line, Urdu line and, on a front without a relation label, the unlabelled
     * relation lines (≤ 5.8 on PD-010). Only name fields read this zone, never a date or the ID.
     */
    val nameZoneGapLabelHeights: Float = 8f,
    /** Horizontal slack added on both sides of a label when testing X overlap. */
    val xToleranceLabelHeights: Float = 0.5f,
    /** How far a value's top may rise into its label (OCR boxes overlap a little). */
    val overlapIntoLabelHeights: Float = 0.6f,
    /** Labels whose gap is within this of the nearest one are the same row (tie → X overlap). */
    val rowToleranceLabelHeights: Float = 0.75f,
    /**
     * PD-017 review: a relation label counts only with its left edge within this of the `Name`
     * label's (both are printed in the left column).
     */
    val relationAlignLabelHeights: Float = 2f,
    /**
     * Without an Urdu name line, a relation label's top sits at least this far below the `Name`
     * label (≥ 3.8 on PD-010, while the Urdu name slot starts by 2.6).
     */
    val relationMinBelowNameLabelHeights: Float = 3.2f,
    /** The Urdu name line starts within this of the `Name` label (≤ 2.6 on PD-010). */
    val urduNameMaxGapLabelHeights: Float = 4f,
    /** Below this confidence a readable value is `uncertain`, not `proposed`. */
    val minProposedConfidence: Double = 0.6,
    /** Max letter→digit fixes accepted in one ID or date value (PLAN §4.C.3). */
    val maxDigitFixes: Int = 2,
    /** A run of at least this many spaces splits a block (engine merged two columns). */
    val splitSpaces: Int = 4,
    /** DoS cap: blocks kept per parse (geometry order: top-most first). The rest is ignored. */
    val maxBlocks: Int = 128,
    /** DoS cap: a block longer than this (UTF-16 units) is ignored, not truncated. */
    val maxBlockLength: Int = 256,
) {
  init {
    require(maxDigitFixes >= 0 && splitSpaces >= 2 && maxBlocks > 0 && maxBlockLength > 0)
    require(minProposedConfidence in 0.0..1.0)
  }
}

/**
 * PD-016: bilingual (English labels, Latin + Urdu values) Smart CNIC / Smart NICOP front parser.
 *
 * Input: OCR blocks of one rectified front ([OcrBlock], pixel coordinates, y down). Output:
 * [FrontParse]. Pure, no I/O, allocation-light; ~0.1 ms per card (PD-016 AC5 test).
 *
 * **Geometry, not order (AC2).** Blocks are first sorted by geometry (top, left, bottom, right,
 * then text) so every tie-break below is order-independent. Labels are recognised with
 * [FrontLabels] (tolerant to OCR noise). Each other block is then **owned by the nearest label
 * above it that overlaps it in X** (docs/card-layouts.md: values sit below their labels, two
 * columns per row). On a two-column row (`Identity Number | Date of Birth`) a value may touch both
 * labels; the one it overlaps most wins. How far below a label a block may sit depends on the
 * label: about one row for single-value labels (gender, country, ID, dates;
 * [FrontParserConfig.valueGapLabelHeights]), two lines for the relation labels, and a wider zone
 * for `Name` (Latin, Urdu and, without a relation label, the unlabelled relation lines).
 *
 * **Single-value fields read only the nearest owned block.** If that block is not a valid value,
 * the field is `uncertain` (no value); a farther block is never used in its place. So with a
 * missing DOB value and a missed `Date of Expiry` label, the expiry date can never become the DOB:
 * it is out of the DOB label's one-row reach.
 *
 * Fields:
 * - `Name` zone: first Latin block → [FrontParse.name]; first Arabic-script block →
 *   [FrontParse.nameUrdu], kept as printed.
 * - `Father Name` / `Husband Name`: first Latin block → `relationName`. With both labels or none
 *   (then the second Latin block of the name zone) the value is `uncertain`.
 * - `relationType` (PD-017) from the relation label ([FrontLabels], ≤ 1 keyword edit), counted
 *   only inside the relation region (left column, under the Urdu name line, above the Gender
 *   row) and only when it has a Latin value under it: `father` / `husband` `proposed`. Neither,
 *   both, or a conflict ([RelationLabel.CONFLICT]) → `unknown`, `uncertain`, never `father`.
 * - `Gender` (`M`/`F`/`X`, or the words), `Country of Stay` (Latin text).
 * - Dates through [CardDate] (any digit script, `.`/`-`/`/`); ISO on the bridge.
 * - ID: every block goes through [IdCandidateFinder] (PD-012). If none of its candidates lies in
 *   the nearest `Identity Number` block, that block is re-read with letter→digit fixes; the
 *   re-read also requires a separator (the front prints `#####-#######-#`), so a bare 12-digit
 *   serial plus one confusable letter never becomes a read. The result is one *read* for
 *   [pk.pakdraw.scanner.core.id.IdConsensus] (PD-026), never a field by itself.
 *
 * **Letter→digit fixes (PLAN §4.C.3), documented positions only:** every character position of
 * the ID value (`#####-#######-#`) and of a date value (`DD.MM.YYYY`) is a digit, so inside those
 * two zones only, `O o Q D`→0, `I l i |`→1, `Z z`→2, `S s`→5, `G b`→6, `B`→8, `g q`→9. At most
 * [FrontParserConfig.maxDigitFixes] per value, the rest of the value must already be digits and
 * separators, and the fixed value must still be a valid ID / date. The field is then
 * `corrected = true` with a lower confidence, so the confirmation screen shows it.
 *
 * **Never assigned:** header and signature text, and any block made only of digits that is not a
 * 13-digit ID, which covers the 5-digit ghost number (AC4) and serials.
 *
 * Confidence: ML Kit gives no per-line confidence, so it reflects the evidence: label edits
 * (−0.07 each from 0.92), value shape, fixes (−0.15), cross-date order. `proposed` needs a valid
 * value and ≥ [FrontParserConfig.minProposedConfidence].
 *
 * **DoS cap:** at most [FrontParserConfig.maxBlocks] blocks (top-most first) of at most
 * [FrontParserConfig.maxBlockLength] characters are read; the rest is ignored and counted in
 * [FrontParse.ignoredBlocks] (integer only).
 *
 * Out of scope: fully Urdu fronts (AC6, PD-050). The parser is stateless, so one instance can be
 * shared by every session and thread.
 */
class FrontParser(val config: FrontParserConfig = FrontParserConfig()) {

  private class Seg(val text: String, var box: Box) {
    /** > 0 when only the first [labelEnd] characters are a label (merged block). */
    var labelEnd = 0

    var label: FrontLabels.Match? = null
    var excluded = false
    var owner: Seg? = null
    var ownerGap = 0f
    /** Value cut from a merged `label value` block: never `proposed` (agent confirms). */
    var fromMerge = false
    /** Excluded relation-label text (rejected label, lone keyword, two labels in one block). */
    var relationNoise = false
    var twoLabels = false

    override fun toString(): String = "Seg(len=${text.length})"
  }

  private class DateRead(
      val date: CardDate,
      val corrected: Boolean,
      val exact: Boolean,
      val merged: Boolean = false,
  )

  fun parse(blocks: List<OcrBlock>): FrontParse {
    val t0 = System.nanoTime()
    val (sorted, ignoredBlocks) = capped(blocks)

    // 1. Segments (merged columns split), labels, exclusions.
    val segs = ArrayList<Seg>(sorted.size + 4)
    for (b in sorted) split(b, segs)
    segs.sortWith(SEG_ORDER)
    val labels = ArrayList<Seg>(12)
    var merged: ArrayList<Seg>? = null
    for (s in segs) {
      val m = FrontLabels.match(s.text)
      if (m != null) {
        s.label = m
        labels.add(s)
      } else if (FrontLabels.isStaticText(s.text) || isBareNumber(s.text) || s.text.isBlank()) {
        s.excluded = true
      } else if (FrontLabels.isRelationLabelNoise(s.text)) {
        // `Fthr Name`, `Mother Name Naqli`, a lone `Father`: label text, never a value.
        s.excluded = true
        s.relationNoise = true
      } else {
        // `Father Name Naqli Khan` in one block: label part + value part bound to it, so the
        // label text never reaches a value and the value is not re-anchored to another zone.
        val pm = FrontLabels.matchPrefix(s.text) ?: continue
        if (pm.label.keyword != null &&
            FrontLabels.startsWithRelationLabel(s.text.substring(pm.valueStart))) {
          // `Husband Name Father Name`: two relation labels in one block. Conflict, no value.
          s.excluded = true
          s.relationNoise = true
          s.twoLabels = true
          continue
        }
        val n = s.text.length
        s.label = FrontLabels.Match(pm.label, pm.edits, pm.keywordEdits)
        s.labelEnd = pm.labelEnd
        labels.add(s)
        val v = Seg(s.text.substring(pm.valueStart), s.box.sliceX(pm.valueStart, n, n))
        v.owner = s
        v.ownerGap = 0f
        v.fromMerge = true
        if (merged == null) merged = ArrayList(2)
        merged.add(v)
      }
    }
    // A merged label is only the label part, for geometry (height, X overlap) below.
    for (l in labels) if (l.labelEnd > 0) l.box = l.box.sliceX(0, l.labelEnd, l.text.length)
    merged?.let {
      segs.addAll(it)
      segs.sortWith(SEG_ORDER)
    }
    val refH = medianHeight(if (labels.isNotEmpty()) labels else segs)

    // 2. Ownership: nearest label above, overlapping in X.
    for (s in segs) if (s.label == null && !s.excluded && s.owner == null) assignOwner(s, labels, refH)

    fun edits(l: FrontLabel) = labels.filter { it.label!!.label == l }.minOfOrNull { it.label!!.edits }
    fun owned(vararg ls: FrontLabel): List<Seg> =
        segs.filter { s -> s.owner?.label?.label.let { it != null && it in ls } }

    /**
     * Single-value fields read only the **nearest** owned block. If it is not a valid value the
     * field is uncertain; a farther block is never used instead.
     */
    fun nearest(l: FrontLabel): Seg? = owned(l).minWithOrNull(NEAREST_ORDER)

    val minP = config.minProposedConfidence

    // 3. Name zone.
    val nameZone = owned(FrontLabel.NAME)
    val nameEdits = edits(FrontLabel.NAME) ?: 0
    val latinInName = nameZone.filter { isLatinName(it.text) }
    // Wrap candidates: any free Latin line under the first name line (a wrapped or indented line
    // can miss the narrow `Name` label's X range), never a line owned by another label.
    val nameLines =
        latinInName.firstOrNull().let { first ->
          if (first == null) NameLines(emptyList(), false)
          else
              nameLines(
                  first,
                  segs.filter {
                    it !== first && it.label == null && !it.excluded && isLatinName(it.text) &&
                        (it.owner == null || it.owner === first.owner) &&
                        it.box.top > first.box.top && it.box.overlapX(first.box) > 0f
                  })
        }
    val name =
        if (nameLines.lines.isEmpty()) frontMissing()
        else
            nameLines.lines.joinToString(" ") { it.text.collapseSpaces() }.let {
              val joined = nameLines.lines.size > 1
              frontField(
                  it,
                  labelConfidence(nameEdits) - if (joined) JOIN_PENALTY else 0.0,
                  isCleanName(it) && !nameLines.unsure && nameLines.lines.none { l -> l.fromMerge },
                  minP)
            }
    val urduSeg = nameZone.firstOrNull { isUrduText(it.text) }
    val nameUrdu =
        if (urduSeg == null) frontMissing()
        else frontField(urduSeg.text.trim(), labelConfidence(nameEdits) - 0.05, true, minP)

    // 4. Relation (PD-017 + review): only labels where the card prints them count.
    val region = relationRegion(labels, segs, refH)
    fun inRegion(x: Seg) = region != null && region.contains(x.box)
    var conflict = false
    val inFather = ArrayList<Seg>(1)
    val inHusband = ArrayList<Seg>(1)
    for (l in labels) {
      when (l.label!!.label) {
        FrontLabel.FATHER_NAME -> if (inRegion(l)) inFather.add(l) else conflict = true
        FrontLabel.HUSBAND_NAME -> if (inRegion(l)) inHusband.add(l) else conflict = true
        else -> {}
      }
    }
    // Rejected / partial relation-label text anywhere (QA-PD017-1, -2, -4): no automatic type.
    for (x in segs) if (x.relationNoise) conflict = true
    val inRelation = inFather + inHusband
    fun relationOwned(): List<Seg> = segs.filter { it.owner != null && it.owner in inRelation }
    // QA-PD017-3: a lone label-like block with no Latin value under it may itself be the value
    // (`Fakher Nami` on a card whose `Husband Name` was not read): no type from it.
    if (!conflict && inRelation.size == 1 && relationOwned().none { isLatinName(it.text) }) {
      conflict = true
    }
    val relationLabel =
        when {
          conflict -> RelationLabel.CONFLICT
          inFather.isNotEmpty() && inHusband.isNotEmpty() -> RelationLabel.BOTH
          inFather.isNotEmpty() -> RelationLabel.FATHER
          inHusband.isNotEmpty() -> RelationLabel.HUSBAND
          else -> RelationLabel.NONE
        }
    // Item 6: whole-label and keyword edits come from the same (best) block.
    val bestFather = bestLabel(inFather)
    val bestHusband = bestLabel(inHusband)
    val relationEdits =
        maxOf(bestFather?.label?.edits ?: -1, bestHusband?.label?.edits ?: -1)
    val relationKeywordEdits =
        maxOf(bestFather?.label?.keywordEdits ?: -1, bestHusband?.label?.keywordEdits ?: -1)
    val relationType = relationTypeField(relationLabel, relationEdits, relationKeywordEdits)
    val relationName: Field<String> =
        when (relationLabel) {
          RelationLabel.FATHER,
          RelationLabel.HUSBAND -> {
            val seg = relationOwned().firstOrNull { isLatinName(it.text) }
            if (seg == null) frontMissing()
            else
                seg.text.collapseSpaces().let {
                  frontField(it, labelConfidence(relationEdits), isCleanName(it) && !seg.fromMerge,
                      minP)
                }
          }
          RelationLabel.BOTH -> {
            val seg = relationOwned().firstOrNull { isLatinName(it.text) }
            if (seg == null) frontMissing()
            else frontField(seg.text.collapseSpaces(), AMBIGUOUS_RELATION, false, minP)
          }
          RelationLabel.CONFLICT -> {
            // Only a value under an in-region label, never the unlabelled-layout guess: with
            // relation-label text on the card, a free Latin line may be anything.
            val seg = relationOwned().firstOrNull { isLatinName(it.text) }
            if (seg == null) frontMissing()
            else frontField(seg.text.collapseSpaces(), AMBIGUOUS_RELATION, false, minP)
          }
          RelationLabel.NONE -> {
            // Unlabelled layout: the first Latin line of the zone that is not part of the name.
            val seg = latinInName.firstOrNull { it !in nameLines.lines }
            if (seg == null) frontMissing()
            else frontField(seg.text.collapseSpaces(), UNLABELLED_RELATION, false, minP)
          }
        }

    // 5. Gender, country.
    val gender: Field<Sex> = run {
      val seg = nearest(FrontLabel.GENDER) ?: return@run frontMissing()
      val conf = labelConfidence(edits(FrontLabel.GENDER) ?: 0)
      parseSex(seg.text)?.let { return@run frontField(it, conf, !seg.fromMerge, minP) }
      frontField(null, UNREADABLE, false, minP)
    }
    val countryOfStay: Field<String> = run {
      val seg = nearest(FrontLabel.COUNTRY_OF_STAY)
      when {
        seg == null -> frontMissing()
        isLatinName(seg.text) -> {
          val v = seg.text.collapseSpaces()
          frontField(v, labelConfidence(edits(FrontLabel.COUNTRY_OF_STAY) ?: 0),
              isCleanName(v) && !seg.fromMerge, minP)
        }
        else -> frontField(null, UNREADABLE, false, minP)
      }
    }

    // 6. Dates.
    fun readDate(l: FrontLabel): Pair<DateRead?, Boolean> {
      val seg = nearest(l) ?: return null to false
      val r = parseDate(seg.text) ?: return null to true
      return (if (seg.fromMerge) DateRead(r.date, r.corrected, r.exact, merged = true) else r) to true
    }
    val (dob, dobSeen) = readDate(FrontLabel.DATE_OF_BIRTH)
    val (doi, doiSeen) = readDate(FrontLabel.DATE_OF_ISSUE)
    val (doe, doeSeen) = readDate(FrontLabel.DATE_OF_EXPIRY)
    // Order check: birth < issue < expiry. A violation makes both sides uncertain (no choice).
    var dobBad = false
    var doiBad = false
    var doeBad = false
    if (dob != null && doi != null && dob.date >= doi.date) {
      dobBad = true
      doiBad = true
    }
    if (doi != null && doe != null && doe.date <= doi.date) {
      doiBad = true
      doeBad = true
    }
    if (dob != null && doe != null && doe.date <= dob.date) {
      dobBad = true
      doeBad = true
    }
    fun dateField(l: FrontLabel, r: DateRead?, seen: Boolean, bad: Boolean): Field<CardDate> {
      if (r == null) return if (seen) frontField(null, UNREADABLE, false, minP) else frontMissing()
      var c = labelConfidence(edits(l) ?: 0)
      if (!r.exact) c -= 0.05
      if (r.corrected) c -= FIX_PENALTY
      if (bad) c = minOf(c, 0.4)
      return frontField(r.date, c, !bad && !r.merged, minP, r.corrected)
    }
    val dateOfBirth = dateField(FrontLabel.DATE_OF_BIRTH, dob, dobSeen, dobBad)
    val dateOfIssue = dateField(FrontLabel.DATE_OF_ISSUE, doi, doiSeen, doiBad)
    val dateOfExpiry = dateField(FrontLabel.DATE_OF_EXPIRY, doe, doeSeen, doeBad)

    // 7. ID read (PD-012 finder over every block + zone re-read with fixes).
    val candidates = ArrayList<IdCandidateFinder.Candidate>(2)
    for ((i, b) in sorted.withIndex()) {
      candidates.addAll(IdCandidateFinder.candidatesIn(b.text, i, b.box))
    }
    val idSeg = nearest(FrontLabel.IDENTITY_NUMBER)
    val fixedCandidate =
        if (idSeg != null && candidates.none { overlaps(idSeg.box, it.box) }) fixId(idSeg) else null
    fixedCandidate?.let { candidates.add(it) }
    val idRead = IdCandidateFinder.summarize(candidates)
    val idCorrected = fixedCandidate != null && idRead is IdCandidateFinder.Result.Found

    val labelsFound = labels.mapTo(HashSet()) { it.label!!.label }.size
    return FrontParse(
        name = name,
        nameUrdu = nameUrdu,
        relationName = relationName,
        relationLabel = relationLabel,
        relationLabelEdits = relationEdits,
        relationKeywordEdits = relationKeywordEdits,
        relationType = relationType,
        gender = gender,
        countryOfStay = countryOfStay,
        dateOfBirth = dateOfBirth,
        dateOfIssue = dateOfIssue,
        dateOfExpiry = dateOfExpiry,
        idRead = idRead,
        idCorrected = idCorrected,
        labelsFound = labelsFound,
        ignoredBlocks = ignoredBlocks,
        parseNanos = System.nanoTime() - t0,
    )
  }

  /** Best label block: fewest whole-label edits, then fewest keyword edits, then geometry. */
  private fun bestLabel(segs: List<Seg>): Seg? {
    var best: Seg? = null
    for (x in segs) { // geometry-sorted: ties keep the top-left one
      val b = best?.label
      val m = x.label!!
      if (b == null || m.edits < b.edits || (m.edits == b.edits && m.keywordEdits < b.keywordEdits)) {
        best = x
      }
    }
    return best
  }

  /** Where the card prints `Father Name` / `Husband Name` (docs/card-layouts.md). */
  private class RelationRegion(
      val minLeft: Float,
      val maxLeft: Float,
      /** A label's centre must be below this (the Urdu name line's top). */
      val minCenterY: Float,
      /** A label's top must be below this (minimum gap when no Urdu name line was read). */
      val minTopY: Float,
      /** A label's centre must be above this (the Gender / Country row). */
      val aboveY: Float,
  ) {
    fun contains(b: Box): Boolean =
        b.left in minLeft..maxLeft && b.centerY > minCenterY && b.top > minTopY &&
            b.centerY < aboveY
  }

  /**
   * PD-017 review (QA-PD017-3): the relation region, in label heights. Anchor: the top-most
   * `Name` label; none → null (no relation label can be placed, so the type is never proposed).
   * - Left edge within [FrontParserConfig.relationAlignLabelHeights] of the `Name` label's.
   * - Not above the Urdu name line (label centre below its top; OCR boxes overlap): the first
   *   Arabic-script block under the `Name` label in its column, starting within
   *   [FrontParserConfig.urduNameMaxGapLabelHeights] (so the relation's own Urdu line is never
   *   taken for it). The Latin name lines sit above it, so a label-like name is never in the
   *   region. Without an Urdu line, the label top is at least
   *   [FrontParserConfig.relationMinBelowNameLabelHeights] below the `Name` label.
   * - Above the first `Gender` / `Country of Stay` / ID / date label below the `Name` label;
   *   without one, within the name zone reach.
   */
  private fun relationRegion(labels: List<Seg>, segs: List<Seg>, refH: Float): RelationRegion? {
    var name: Seg? = null
    for (l in labels) if (l.label!!.label == FrontLabel.NAME) {
      if (name == null || l.box.top < name.box.top) name = l
    }
    if (name == null) return null
    val nb = name.box
    val tolX = config.xToleranceLabelHeights * refH
    var urdu: Seg? = null
    for (x in segs) {
      if (x.label != null || x.excluded || !isUrduText(x.text)) continue
      if (gapBelow(x.box, nb, tolX, config.urduNameMaxGapLabelHeights * refH) < 0f) continue
      if (urdu == null || x.box.top < urdu.box.top) urdu = x
    }
    val minCenterY = urdu?.box?.top ?: -Float.MAX_VALUE
    val minTopY =
        if (urdu != null) -Float.MAX_VALUE
        else nb.bottom + config.relationMinBelowNameLabelHeights * refH
    var aboveY = nb.bottom + config.nameZoneGapLabelHeights * refH
    for (l in labels) {
      if (l.label!!.label !in ROW_LABELS || l.box.top <= nb.bottom) continue
      if (l.box.top < aboveY) aboveY = l.box.top
    }
    val align = config.relationAlignLabelHeights * refH
    return RelationRegion(nb.left - align, nb.left + align, minCenterY, minTopY, aboveY)
  }

  /**
   * PD-017: `relationType` from the printed label only. `Father Name` → `father`, `Husband Name`
   * → `husband`, `proposed` when confidence ≥ [FrontParserConfig.minProposedConfidence]: from
   * [LABEL_EXACT], −[KEYWORD_EDIT_PENALTY] per keyword edit, −[LABEL_EDIT_PENALTY] per other
   * label edit. Neither label or both → `unknown`, `uncertain`, confidence 0: never defaulted to
   * `father`, and the agent picks the relation (or leaves it unknown) on the confirmation screen.
   * [RelationLabel.CONFLICT] (label out of place, rejected or partial relation-label text anywhere
   * on the front, two labels in one block, or a lone label-like block with no Latin value) is
   * `unknown` too.
   */
  private fun relationTypeField(label: RelationLabel, edits: Int, keywordEdits: Int): Field<String> {
    val type =
        when (label) {
          RelationLabel.FATHER -> RelationType.FATHER
          RelationLabel.HUSBAND -> RelationType.HUSBAND
          RelationLabel.BOTH,
          RelationLabel.CONFLICT,
          RelationLabel.NONE ->
              return Field(RelationType.UNKNOWN.wire, 0.0, FieldStatus.UNCERTAIN, FieldSource.FRONT)
        }
    val other = maxOf(0, edits - keywordEdits)
    val c = LABEL_EXACT - KEYWORD_EDIT_PENALTY * keywordEdits - LABEL_EDIT_PENALTY * other
    return frontField(type.wire, c, true, config.minProposedConfidence)
  }

  // --- Geometry ---------------------------------------------------------------------------------

  private class NameLines(val lines: List<Seg>, val unsure: Boolean)

  /**
   * QA-PD016-1: a long Latin name wraps onto 2–3 lines. From the first Latin line of the `Name`
   * zone, the next Latin line is a continuation when it is stacked right under it (gap ≤
   * [JOIN_MAX_GAP] line heights, so no Urdu line fits between) and left-aligned with it (≤
   * [JOIN_MAX_LEFT_SHIFT]). Joined lines get one space. A Latin line close below that does not
   * pass both tests makes the name `unsure` (→ `uncertain`): a truncated name is never proposed.
   */
  private fun nameLines(first: Seg, below: List<Seg>): NameLines {
    val lines = ArrayList<Seg>(3)
    lines.add(first)
    var prev = first
    var unsure = false
    for (s in below) { // geometry order: top first
      val h = maxOf(prev.box.height, s.box.height)
      val gap = s.box.top - prev.box.bottom
      val stacked = gap >= -0.5f * h && gap <= JOIN_MAX_GAP * h
      val aligned = kotlin.math.abs(s.box.left - prev.box.left) <= JOIN_MAX_LEFT_SHIFT * h
      if (stacked && aligned && lines.size < 3) {
        lines.add(s)
        prev = s
        continue
      }
      if (gap <= JOIN_UNSURE_GAP * h) unsure = true
      break
    }
    return NameLines(lines, unsure)
  }

  private fun maxGapFor(l: FrontLabel, refH: Float): Float =
      refH *
          when (l) {
            FrontLabel.NAME -> config.nameZoneGapLabelHeights
            FrontLabel.FATHER_NAME,
            FrontLabel.HUSBAND_NAME -> config.relationGapLabelHeights
            else -> config.valueGapLabelHeights
          }

  private fun assignOwner(v: Seg, labels: List<Seg>, refH: Float) {
    val tolX = config.xToleranceLabelHeights * refH
    var minGap = Float.MAX_VALUE
    for (l in labels) {
      val g = gapBelow(v.box, l.box, tolX, maxGapFor(l.label!!.label, refH))
      if (g in 0f..minGap) minGap = g
    }
    if (minGap == Float.MAX_VALUE) return
    val rowTol = config.rowToleranceLabelHeights * refH
    var best: Seg? = null
    var bestGap = 0f
    var bestOverlap = -Float.MAX_VALUE
    for (l in labels) { // labels are geometry-sorted: ties keep the top-left one
      val g = gapBelow(v.box, l.box, tolX, maxGapFor(l.label!!.label, refH))
      if (g < 0f || g > minGap + rowTol) continue
      val o = v.box.overlapX(l.box)
      if (o > bestOverlap) {
        bestOverlap = o
        best = l
        bestGap = g
      }
    }
    v.owner = best
    v.ownerGap = bestGap
  }

  /**
   * DoS cap, order-independent: blocks over [FrontParserConfig.maxBlockLength] are dropped, then
   * the first [FrontParserConfig.maxBlocks] in geometry order are kept (bounded heap, so a flood
   * of blocks costs O(n log maxBlocks)). Returns the kept blocks sorted and the ignored count.
   */
  private fun capped(blocks: List<OcrBlock>): Pair<List<OcrBlock>, Int> {
    var ignored = 0
    val cap = config.maxBlocks
    // Max-heap on geometry order: the head is the last kept block, evicted first.
    val heap = java.util.PriorityQueue(minOf(blocks.size, cap) + 1, BLOCK_ORDER.reversed())
    for (b in blocks) {
      if (b.text.length > config.maxBlockLength) {
        ignored++
        continue
      }
      heap.add(b)
      if (heap.size > cap) {
        heap.poll()
        ignored++
      }
    }
    val kept = ArrayList(heap)
    kept.sortWith(BLOCK_ORDER)
    return kept to ignored
  }

  /** Gap from label [l] down to value [v], or -1 if [v] is not below [l] in its column. */
  private fun gapBelow(v: Box, l: Box, tolX: Float, maxGap: Float): Float {
    if (minOf(v.right, l.right + tolX) - maxOf(v.left, l.left - tolX) <= 0f) return -1f
    if (v.centerY <= l.centerY) return -1f
    if (v.top < l.bottom - config.overlapIntoLabelHeights * l.height) return -1f
    val gap = maxOf(0f, v.top - l.bottom)
    return if (gap > maxGap) -1f else gap
  }

  private fun overlaps(a: Box, b: Box): Boolean = a.overlapX(b) > 0f && a.overlapY(b) > 0f

  private fun split(b: OcrBlock, out: MutableList<Seg>) {
    val t = b.text
    var start = 0
    var i = 0
    var any = false
    while (i < t.length) {
      if (ScriptNormalizer.isSpaceLike(t[i])) {
        var j = i
        while (j < t.length && ScriptNormalizer.isSpaceLike(t[j])) j++
        if (j - i >= config.splitSpaces) {
          addPart(t, start, i, b.box, out)
          start = j
          any = true
        }
        i = j
      } else {
        i++
      }
    }
    if (!any) out.add(Seg(t, b.box)) else addPart(t, start, t.length, b.box, out)
  }

  private fun addPart(t: String, from: Int, to: Int, box: Box, out: MutableList<Seg>) {
    if (to <= from) return
    out.add(Seg(t.substring(from, to), box.sliceX(from, to, t.length)))
  }

  private fun medianHeight(segs: List<Seg>): Float {
    if (segs.isEmpty()) return 1f
    val hs = FloatArray(segs.size) { segs[it].box.height }
    hs.sort()
    return maxOf(1f, hs[hs.size / 2])
  }

  // --- Value shapes ------------------------------------------------------------------------------

  private fun labelConfidence(edits: Int): Double = LABEL_EXACT - LABEL_EDIT_PENALTY * edits

  private fun isLatinLetter(c: Char) = c in 'A'..'Z' || c in 'a'..'z' || c in 'À'..'ɏ'

  /** At least two Latin letters and no Arabic-script letter. */
  private fun isLatinName(t: String): Boolean {
    var latin = 0
    for (c in t) {
      if (ScriptNormalizer.isArabicLetter(c)) return false
      if (isLatinLetter(c)) latin++
    }
    return latin >= 2
  }

  /** Only letters, spaces and `.'-` (what a printed name or country can contain). */
  private fun isCleanName(t: String): Boolean =
      t.all { isLatinLetter(it) || it == ' ' || it == '.' || it == '\'' || it == '-' }

  private fun isUrduText(t: String): Boolean {
    var arabic = 0
    for (c in t) {
      if (isLatinLetter(c)) return false
      if (ScriptNormalizer.isArabicLetter(c)) arabic++
    }
    return arabic >= 2
  }

  /** Only digits (any script) and spaces, and not a 13-digit run: ghost number, serials. */
  private fun isBareNumber(t: String): Boolean {
    var digits = 0
    for (c in t) {
      when {
        ScriptNormalizer.isAnyDigit(c) -> digits++
        ScriptNormalizer.isSpaceLike(c) -> {}
        else -> return false
      }
    }
    return digits > 0 && digits != 13
  }

  private fun parseSex(t: String): Sex? {
    val sb = StringBuilder(8)
    for (c in t) if (isLatinLetter(c)) sb.append(c.uppercaseChar()) else if (c != ' ' && c != '.') return null
    return when (sb.toString()) {
      "M", "MALE" -> Sex.MALE
      "F", "FEMALE" -> Sex.FEMALE
      "X" -> Sex.UNSPECIFIED
      else -> null
    }
  }

  private fun parseDate(t: String): DateRead? {
    CardDate.parseOrNull(t)?.let { return DateRead(it, corrected = false, exact = true) }
    val s = ScriptNormalizer.prepare(t)
    var m = DATE_TOKEN.find(s)
    while (m != null) {
      val token = m.value
      val chars = token.toCharArray()
      var fixes = 0
      for (k in chars.indices) {
        val d = digitFor(chars[k])
        if (d != chars[k]) {
          chars[k] = d
          fixes++
        }
      }
      if (fixes <= config.maxDigitFixes) {
        val date = CardDate.parseOrNull(String(chars))
        chars.fill('0')
        if (date != null) return DateRead(date, corrected = fixes > 0, exact = token.length == s.length)
      }
      chars.fill('0')
      m = m.next()
    }
    return null
  }

  /**
   * Zone re-read of the ID value: the whole value must be digits, separators and at most
   * [FrontParserConfig.maxDigitFixes] confusable letters, and give exactly one PD-012 candidate.
   */
  private fun fixId(s: Seg): IdCandidateFinder.Candidate? {
    val t = ScriptNormalizer.prepare(s.text)
    val chars = t.toCharArray()
    var fixes = 0
    var digits = 0
    try {
      for (k in chars.indices) {
        val c = chars[k]
        when {
          c in '0'..'9' -> digits++
          c == '-' || c == ' ' -> {}
          else -> {
            val d = digitFor(c)
            if (d == c) return null
            chars[k] = d
            fixes++
            digits++
          }
        }
      }
      if (fixes == 0 || fixes > config.maxDigitFixes || digits != 13) return null
      // The front prints the ID with separators (`#####-#######-#`). A bare run that only
      // reaches 13 digits through a fix (e.g. a 12-digit serial next to an `O`) is not re-read.
      if (chars.none { it == '-' || it == ' ' }) return null
      val found = IdCandidateFinder.candidatesIn(String(chars), -1, s.box)
      return found.singleOrNull()
    } finally {
      chars.fill('0')
    }
  }

  private fun String.collapseSpaces(): String {
    val sb = StringBuilder(length)
    var space = false
    for (c in this.trim()) {
      if (ScriptNormalizer.isSpaceLike(c) || c == ' ') {
        if (!space) sb.append(' ')
        space = true
      } else {
        sb.append(c)
        space = false
      }
    }
    return sb.toString()
  }

  override fun toString(): String = "FrontParser($config)"

  companion object {
    const val LABEL_EXACT = 0.92
    const val LABEL_EDIT_PENALTY = 0.07
    /** PD-017: an edit on `father` / `husband` costs more than one elsewhere in the label. */
    const val KEYWORD_EDIT_PENALTY = 0.12
    const val FIX_PENALTY = 0.15
    const val AMBIGUOUS_RELATION = 0.5
    const val UNLABELLED_RELATION = 0.4
    const val UNREADABLE = 0.2
    const val JOIN_PENALTY = 0.05
    /** Name continuation: max gap to the line above, in line heights. */
    const val JOIN_MAX_GAP = 0.35f
    /** Name continuation: max left-edge shift, in line heights. */
    const val JOIN_MAX_LEFT_SHIFT = 0.5f
    /** A Latin line this close below the name that is not a clear continuation: name unsure. */
    const val JOIN_UNSURE_GAP = 1.0f

    /** Documented letter→digit confusions, used only inside ID and date zones. */
    internal fun digitFor(c: Char): Char =
        when (c) {
          'O', 'o', 'Q', 'D' -> '0'
          'I', 'l', 'i', '|' -> '1'
          'Z', 'z' -> '2'
          'S', 's' -> '5'
          'G', 'b' -> '6'
          'B' -> '8'
          'g', 'q' -> '9'
          else -> c
        }

    private const val DC = "[0-9OoQDIli|ZzSsGbBgq]"
    private val DATE_TOKEN =
        Regex("(?<![0-9A-Za-z])($DC{1,2})([./-])($DC{1,2})\\2($DC{4})(?![0-9A-Za-z])")

    private val ROW_LABELS =
        setOf(FrontLabel.GENDER, FrontLabel.COUNTRY_OF_STAY, FrontLabel.IDENTITY_NUMBER,
            FrontLabel.DATE_OF_BIRTH, FrontLabel.DATE_OF_ISSUE, FrontLabel.DATE_OF_EXPIRY)

    private val BLOCK_ORDER =
        compareBy<OcrBlock>({ it.box.top }, { it.box.left }, { it.box.bottom }, { it.box.right },
            { it.text })
    private val NEAREST_ORDER =
        compareBy<Seg>({ it.ownerGap }, { it.box.top }, { it.box.left }, { it.text })
    private val SEG_ORDER =
        compareBy<Seg>({ it.box.top }, { it.box.left }, { it.box.bottom }, { it.box.right },
            { it.text })
  }
}
