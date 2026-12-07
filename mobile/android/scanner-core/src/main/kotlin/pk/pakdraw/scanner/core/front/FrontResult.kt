package pk.pakdraw.scanner.core.front

import pk.pakdraw.scanner.core.id.IdCandidateFinder
import pk.pakdraw.scanner.core.id.IdConsensus
import pk.pakdraw.scanner.core.id.IdSource
import pk.pakdraw.scanner.core.model.Field
import pk.pakdraw.scanner.core.model.FieldSource
import pk.pakdraw.scanner.core.model.FieldStatus
import pk.pakdraw.scanner.core.model.Overall
import pk.pakdraw.scanner.core.model.Sex
import pk.pakdraw.scanner.core.text.CardDate

/**
 * Which relation label the front carries. PD-017 turns this into `relationType`
 * (`father`/`husband`/`unknown`, never defaulted to father); PD-016 only uses it to anchor
 * `relationName` and to make that field `uncertain` when the label is [NONE] or [BOTH].
 */
enum class RelationLabel {
  FATHER,
  HUSBAND,
  /** Both labels were read: no automatic choice. */
  BOTH,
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
    /** Edits on the relation label match (PD-017 input); -1 when [relationLabel] is NONE. */
    val relationLabelEdits: Int,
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
  /** Adds this parse's ID read to [consensus] as one `front` read. */
  fun feed(consensus: IdConsensus): IdConsensus.Snapshot =
      consensus.onRead(IdSource.FRONT, idRead, idCorrected)

  /**
   * Bridge-shaped fields ([FrontFields]). [identityNumber] must come from
   * [IdConsensus.toField] (PD-026), never from [idRead].
   */
  fun toFrontFields(identityNumber: Field<String>): FrontFields =
      FrontFields(
          identityNumber = identityNumber,
          relationType = RELATION_TYPE_PENDING,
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
      "FrontParse(labels=$labelsFound, ignored=$ignoredBlocks, relationLabel=$relationLabel, idRead=$idRead, " +
          "idCorrected=$idCorrected, name=${name.status.wire}, nameUrdu=${nameUrdu.status.wire}, " +
          "relationName=${relationName.status.wire}, gender=${gender.status.wire}, " +
          "countryOfStay=${countryOfStay.status.wire}, dateOfBirth=${dateOfBirth.status.wire}, " +
          "dateOfIssue=${dateOfIssue.status.wire}, dateOfExpiry=${dateOfExpiry.status.wire})"
}

/**
 * Front fields in the `onResult` shape (ADR-0001 §4.2): every value a `String`, dates ISO
 * `YYYY-MM-DD`, gender `M`/`F`/`X`, ID canonical.
 *
 * [relationType] is in the shape now so the bridge contract is complete, but until PD-017 it is
 * always `unknown` with status `missing`: it is never defaulted to `father`.
 *
 * [overall] applies the PLAN §4.C.5 blocking rule ([EssentialFields]). [toString] is redacted.
 */
class FrontFields
internal constructor(
    val identityNumber: Field<String>,
    /** `father` | `husband` | `unknown` (ADR-0001 §4.2). PD-017 fills it from [RelationLabel]. */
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

/** Until PD-017: `unknown`, `missing`, confidence 0. Never `father` by default. */
internal val RELATION_TYPE_PENDING: Field<String> =
    Field("unknown", 0.0, FieldStatus.MISSING, FieldSource.FRONT)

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
