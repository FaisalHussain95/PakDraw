package pk.pakdraw.scanner.core.front

import pk.pakdraw.scanner.core.id.IdCandidateFinder
import pk.pakdraw.scanner.core.id.IdConsensus
import pk.pakdraw.scanner.core.id.IdSource
import pk.pakdraw.scanner.core.model.Field
import pk.pakdraw.scanner.core.model.FieldSource
import pk.pakdraw.scanner.core.model.FieldStatus
import pk.pakdraw.scanner.core.model.Overall
import pk.pakdraw.scanner.core.model.RelationType
import pk.pakdraw.scanner.core.model.Sex
import pk.pakdraw.scanner.core.text.CardDate

/**
 * Which relation label the front carries. PD-016 uses it to anchor `relationName` (`uncertain`
 * when [NONE] or [BOTH]); PD-017 turns it into [FrontParse.relationType]: [FATHER] → `father`,
 * [HUSBAND] → `husband`, [BOTH] / [CONFLICT] / [NONE] → `unknown` (`uncertain`, never
 * defaulted to father).
 */
enum class RelationLabel {
  FATHER,
  HUSBAND,
  /** Both labels were read: no automatic choice. */
  BOTH,
  /**
   * PD-017 review: relation-label evidence that cannot be trusted. A relation label outside the
   * relation region, a rejected or partial relation label (`Hsbnd Name`, a lone `Father`)
   * anywhere on the front, two labels in one block, or a single label with no Latin value under it (it may be a
   * label-like value). `relationType` is `unknown`, `uncertain`.
   */
  CONFLICT,
  /** No relation label read. */
  NONE,
}

/**
 * One front parse (one frame or one capture), PD-016.
 *
 * There is deliberately **no `identityNumber` field** here (PD-026): one parse is one read. The
 * read is `internal` (not reachable from the app module, so a bridge mapper cannot wire a
 * single-frame ID to `onResult`); it only goes into an [IdConsensus] through [feed]. The bridge
 * field comes from [IdConsensus.toField], and [toFrontFields] combines the two. Keep no reference
 * to a parse once it has been fed or converted:
 *
 * ```
 * val consensus = IdConsensus()                      // one per scan session, reset per card
 * parser.parse(frameBlocks).feed(consensus)          // analysis frame: parse dropped at once
 * val fields = parser.parse(captureBlocks)           // capture: feed, convert, drop
 *     .also { it.feed(consensus) }
 *     .toFrontFields(consensus.toField())
 * ```
 *
 * Other fields come from this parse alone. Fusing them across the 2–3 captures (PLAN §4.C.3) and
 * with the MRZ is the job of [pk.pakdraw.scanner.core.fusion.FieldReconciler]; dates are
 * [CardDate] and gender [Sex] so that they compare with [pk.pakdraw.scanner.core.mrz.MrzIdentity].
 *
 * [toString] is redacted.
 */
class FrontParse
internal constructor(
    val name: Field<String>,
    /** Unicode kept as printed (outer spaces trimmed only). */
    val nameUrdu: Field<String>,
    val relationName: Field<String>,
    val relationLabel: RelationLabel,
    /** Edits on the whole relation label match (best in-region block); -1 when there is none. */
    val relationLabelEdits: Int,
    /** Keyword edits (`father`/`husband`, ≤ 1) of that same block; -1 when there is none. */
    val relationKeywordEdits: Int,
    /**
     * PD-017 `relationType`: `father` / `husband` (`proposed`, lower confidence after an edit) or
     * `unknown` (`uncertain`, confidence 0) for [RelationLabel.NONE] / [RelationLabel.BOTH].
     */
    val relationType: Field<String>,
    val gender: Field<Sex>,
    val countryOfStay: Field<String>,
    val dateOfBirth: Field<CardDate>,
    val dateOfIssue: Field<CardDate>,
    val dateOfExpiry: Field<CardDate>,
    /** This parse's ID read. Module-internal: it reaches the app only through [feed]. */
    internal val idRead: IdCandidateFinder.Result,
    /** [idRead] needed a letter→digit fix in the ID zone (PLAN §4.C.3, shown to the agent). */
    val idCorrected: Boolean,
    /** Number of distinct labels recognised (bench, integer only). */
    val labelsFound: Int,
    /** Blocks dropped by the DoS cap (too many or too long), integer only. */
    val ignoredBlocks: Int,
    /** Parse duration for the PD-030 `parseMs` aggregate (integer only). */
    val parseNanos: Long,
) {
  /** Frame key of this parse when fed without a frame: feeding it twice is still one read. */
  private val readKey = IdConsensus.newInstanceKey()

  /**
   * Adds this parse's ID read to [consensus] as one `front` read. Pass the analysis/capture
   * [frame] sequence (≥ 0) when known; reads of one frame count once (PD-027 AC9).
   */
  fun feed(consensus: IdConsensus, frame: Long = IdConsensus.NO_FRAME): IdConsensus.Snapshot =
      consensus.onReadKeyed(IdSource.FRONT, idRead, idCorrected,
          if (frame == IdConsensus.NO_FRAME) readKey else consensus.frame(frame))

  /**
   * Bridge-shaped fields ([FrontFields]). [identityNumber] must come from
   * [IdConsensus.toField] (PD-026), never from [idRead].
   */
  fun toFrontFields(identityNumber: Field<String>): FrontFields =
      FrontFields(
          identityNumber = identityNumber,
          relationType = relationType,
          name = name,
          nameUrdu = nameUrdu,
          relationName = relationName,
          gender = gender.mapValue { it.wire },
          countryOfStay = countryOfStay,
          dateOfBirth = dateOfBirth.mapValue { it.iso() },
          dateOfIssue = dateOfIssue.mapValue { it.iso() },
          dateOfExpiry = dateOfExpiry.mapValue { it.iso() },
      )

  override fun toString(): String =
      "FrontParse(labels=$labelsFound, ignored=$ignoredBlocks, relationLabel=$relationLabel, " +
          "relationType=${relationType.status.wire}, idRead=$idRead, " +
          "idCorrected=$idCorrected, name=${name.status.wire}, nameUrdu=${nameUrdu.status.wire}, " +
          "relationName=${relationName.status.wire}, gender=${gender.status.wire}, " +
          "countryOfStay=${countryOfStay.status.wire}, dateOfBirth=${dateOfBirth.status.wire}, " +
          "dateOfIssue=${dateOfIssue.status.wire}, dateOfExpiry=${dateOfExpiry.status.wire})"
}

/**
 * Front fields in the `onResult` shape (ADR-0001 §4.2): every value a `String`, dates ISO
 * `YYYY-MM-DD`, gender `M`/`F`/`X`, ID canonical.
 *
 * [relationType] (PD-017) is `father` / `husband` read from the printed label, or `unknown` with
 * status `uncertain` when neither or both labels were read: never defaulted to `father`.
 *
 * [overall] applies the PLAN §4.C.5 blocking rule ([EssentialFields]). [toString] is redacted.
 */
class FrontFields
internal constructor(
    val identityNumber: Field<String>,
    /** `father` | `husband` | `unknown` (ADR-0001 §4.2), from [RelationLabel] (PD-017). */
    val relationType: Field<String>,
    val name: Field<String>,
    val nameUrdu: Field<String>,
    val relationName: Field<String>,
    val gender: Field<String>,
    val countryOfStay: Field<String>,
    val dateOfBirth: Field<String>,
    val dateOfIssue: Field<String>,
    val dateOfExpiry: Field<String>,
) {
  val overall: Overall
    get() = EssentialFields.overall(identityNumber, dateOfBirth)

  /** Fields keyed by their bridge name, in contract order. */
  fun byWireName(): Map<String, Field<String>> =
      linkedMapOf(
          "identityNumber" to identityNumber,
          "name" to name,
          "nameUrdu" to nameUrdu,
          "relationType" to relationType,
          "relationName" to relationName,
          "gender" to gender,
          "countryOfStay" to countryOfStay,
          "dateOfBirth" to dateOfBirth,
          "dateOfIssue" to dateOfIssue,
          "dateOfExpiry" to dateOfExpiry,
      )

  override fun toString(): String =
      "FrontFields(overall=${overall.wire}, " +
          byWireName().entries.joinToString { "${it.key}=${it.value.status.wire}" } + ")"
}

/**
 * PLAN §4.C.5 blocking rule: registration is blocked while an essential field is not solid
 * (`proposed` or `confirmed` with a value). Essential fields: ID and DOB (backlog PD-016 AC3,
 * pending confirmation in OQ-15).
 */
object EssentialFields {
  fun overall(identityNumber: Field<*>, dateOfBirth: Field<*>): Overall =
      if (identityNumber.isSolid && dateOfBirth.isSolid) Overall.OK
      else Overall.BLOCKED_ESSENTIAL_UNCERTAIN
}

/**
 * PD-030 `relationConfusion` for one sample (PD-017 AC3, bench metric "confusion père/mari"):
 * `true` when the extracted type is the *other* relation (father read as husband or the reverse),
 * whatever its status; `false` when it is the expected one or `unknown`; `null` (`n/a`) when the
 * expected type is itself unknown. Booleans only, so a bench record carries no value.
 */
object RelationConfusion {
  fun of(expected: RelationType, extracted: Field<String>): Boolean? {
    val other =
        when (expected) {
          RelationType.FATHER -> RelationType.HUSBAND
          RelationType.HUSBAND -> RelationType.FATHER
          RelationType.UNKNOWN -> return null
        }
    return extracted.value == other.wire
  }
}

internal inline fun <T : Any, R : Any> Field<T>.mapValue(f: (T) -> R): Field<R> =
    Field(value?.let(f), confidence, status, source, corrected)

internal fun <T : Any> frontMissing(): Field<T> = Field.missing(FieldSource.FRONT)

internal fun <T : Any> frontField(
    value: T?,
    confidence: Double,
    proposable: Boolean,
    minProposed: Double,
    corrected: Boolean = false,
): Field<T> {
  val c = confidence.coerceIn(0.0, 1.0)
  val status =
      if (value != null && proposable && c >= minProposed) FieldStatus.PROPOSED
      else FieldStatus.UNCERTAIN
  return Field(value, c, status, FieldSource.FRONT, corrected)
}
