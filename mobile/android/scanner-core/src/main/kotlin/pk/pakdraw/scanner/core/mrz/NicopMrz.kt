package pk.pakdraw.scanner.core.mrz

import pk.pakdraw.scanner.core.model.Field
import pk.pakdraw.scanner.core.model.FieldSource
import pk.pakdraw.scanner.core.model.FieldStatus
import pk.pakdraw.scanner.core.model.Sex
import pk.pakdraw.scanner.core.text.CanonicalId
import pk.pakdraw.scanner.core.text.CardDate

/**
 * PD-015: identity fields from a Smart NICOP TD1 MRZ.
 *
 * - [identityNumber] comes only from a run of exactly 13 digits in line-1 optional data
 *   (docs/card-layouts.md; OQ-10 open for other families). It is never derived from, compared
 *   to or swapped with the 9-character [documentNumber].
 * - Owner decision D-27: **an MRZ alone may propose, never confirm.** On an exactly located MRZ
 *   with every check digit valid, every field is `proposed`: the check-covered ones (ID, DOB,
 *   expiry) with [CONFIDENCE_CHECKED_VALID_MRZ], sex and name (no check digit) with
 *   [CONFIDENCE_UNCHECKED_VALID_MRZ]. ICAO TD1 check digits can pass on a misread (QA: same-line
 *   insert+delete, 6 wrong IDs in 29,664 double edits), so `confirmed` needs a second agreeing
 *   source: [pk.pakdraw.scanner.core.id.IdConsensus] for the ID (front + MRZ),
 *   [pk.pakdraw.scanner.core.fusion.FieldReconciler] for the other fields (front + MRZ).
 * - Any failed check digit: every field is `uncertain` (AC4: nothing confirmed).
 * - PD-027 AC9: a *repaired* MRZ (located through a length repair) proves less still: every
 *   field is `uncertain` ([CONFIDENCE_REPAIRED_MRZ]); in the ID consensus it is a supporting read.
 * - `confirmed` means two sources agree. Neither it nor a valid check digit authenticates the card
 *   (CLAUDE.md invariant, PLAN §4.C.4): the agent still confirms every value (PD-026 AC7).
 * - DOB century: the latest date that is not after the reference date (AC3). Expiry: 20YY.
 */
class MrzIdentity
internal constructor(
    val identityNumber: Field<String>,
    /** Native only. Never on the bridge (ADR-0001 §4.3). */
    val documentNumber: String,
    val dateOfBirth: Field<CardDate>,
    val dateOfExpiry: Field<CardDate>,
    val sex: Field<Sex>,
    /** `GIVEN NAMES SURNAME` in Latin capitals as printed in the MRZ. */
    val name: Field<String>,
    val nationality: String,
    val checks: Td1Checks,
    /**
     * PD-027 AC9: the MRZ was located through a length repair. Its fields are at most
     * `uncertain`, and [pk.pakdraw.scanner.core.id.IdConsensus] takes its ID as a supporting read
     * only (it needs a front read to agree).
     */
    val repaired: Boolean = false,
) {
  val valid: Boolean
    get() = checks.allValid

  /** Frame key when fed to the ID consensus without a frame: this result is one read. */
  internal val readKey: Long = pk.pakdraw.scanner.core.id.IdConsensus.newInstanceKey()

  override fun toString(): String =
      "MrzIdentity(valid=$valid, repaired=$repaired, checks=$checks, values=<redacted>)"
}

object NicopMrz {
  /** Check-digit-covered field of an exact, valid MRZ: `proposed` (D-27), not `confirmed`. */
  const val CONFIDENCE_CHECKED_VALID_MRZ = 0.95
  const val CONFIDENCE_UNCHECKED_VALID_MRZ = 0.85
  const val CONFIDENCE_FAILED_MRZ = 0.4
  /** Every field of a check-valid but repaired MRZ (PD-027 AC9): `uncertain`, with its value. */
  const val CONFIDENCE_REPAIRED_MRZ = 0.6

  fun toIdentity(mrz: Td1Mrz, referenceDate: CardDate): MrzIdentity {
    val valid = mrz.valid
    val repaired = mrz.repairs.isNotEmpty()
    val src = FieldSource.MRZ

    fun <T : Any> checked(value: T?, corrected: Boolean): Field<T> =
        when {
          value == null -> Field.missing(src)
          valid && repaired ->
              Field(value, CONFIDENCE_REPAIRED_MRZ, FieldStatus.UNCERTAIN, src, corrected)
          // D-27: an MRZ alone may propose, never confirm.
          valid -> Field(value, CONFIDENCE_CHECKED_VALID_MRZ, FieldStatus.PROPOSED, src, corrected)
          else -> Field(value, CONFIDENCE_FAILED_MRZ, FieldStatus.UNCERTAIN, src, corrected)
        }

    fun <T : Any> unchecked(value: T?, corrected: Boolean): Field<T> =
        when {
          value == null -> Field.missing(src)
          valid && repaired ->
              Field(value, CONFIDENCE_REPAIRED_MRZ, FieldStatus.UNCERTAIN, src, corrected)
          valid -> Field(value, CONFIDENCE_UNCHECKED_VALID_MRZ, FieldStatus.PROPOSED, src, corrected)
          else -> Field(value, CONFIDENCE_FAILED_MRZ, FieldStatus.UNCERTAIN, src, corrected)
        }

    val id = identityFromOptionalData(mrz.optionalData1)
    val dob = resolveBirthDate(mrz.dateOfBirthRaw, referenceDate)
    val exp = resolveExpiryDate(mrz.dateOfExpiryRaw)
    val sex =
        when (mrz.sex) {
          'M' -> Sex.MALE
          'F' -> Sex.FEMALE
          else -> null
        }
    val fullName = listOf(mrz.givenNames, mrz.surname).filter { it.isNotEmpty() }.joinToString(" ")

    return MrzIdentity(
        // The optional data is covered by the composite check digit only. A PD-027 length repair
        // on a line marks every field of that line as corrected, so the UI shows it.
        identityNumber = checked(id, corrected = mrz.repairedLine(0)),
        documentNumber = mrz.documentNumber,
        dateOfBirth =
            checked(dob, mrz.correctedIn(MrzField.DATE_OF_BIRTH) || mrz.repairedLine(1)),
        dateOfExpiry =
            checked(exp, mrz.correctedIn(MrzField.DATE_OF_EXPIRY) || mrz.repairedLine(1)),
        sex = unchecked(sex, mrz.correctedIn(MrzField.SEX) || mrz.repairedLine(1)),
        name =
            unchecked(
                fullName.ifEmpty { null }, mrz.correctedIn(MrzField.NAME) || mrz.repairedLine(2)),
        nationality = mrz.nationality,
        checks = mrz.checks,
        repaired = repaired,
    )
  }

  /** Exactly one run of exactly 13 digits; anything else is absent (never inferred). */
  fun identityFromOptionalData(optional: String): String? {
    var found: String? = null
    var i = 0
    while (i < optional.length) {
      if (optional[i] !in '0'..'9') {
        i++
        continue
      }
      val start = i
      while (i < optional.length && optional[i] in '0'..'9') i++
      if (i - start == 13) {
        if (found != null) return null
        found = optional.substring(start, i)
      }
    }
    return found?.let { CanonicalId.fromThirteenDigits(it) }
  }

  private fun yymmdd(raw: String): Triple<Int, Int, Int>? {
    if (raw.length != 6 || raw.any { it !in '0'..'9' }) return null
    val yy = raw.substring(0, 2).toInt()
    val mm = raw.substring(2, 4).toInt()
    val dd = raw.substring(4, 6).toInt()
    return Triple(yy, mm, dd)
  }

  fun resolveBirthDate(raw: String, referenceDate: CardDate): CardDate? {
    val (yy, mm, dd) = yymmdd(raw) ?: return null
    // Latest century such that the date is not after the reference date.
    // Candidates: this century, then the previous one (a 2-digit year cannot express more).
    val century = (referenceDate.year / 100) * 100
    for (c in intArrayOf(century, century - 100)) {
      val d = CardDate.ofOrNull(c + yy, mm, dd) ?: continue
      if (d <= referenceDate) return d
    }
    return null
  }

  fun resolveExpiryDate(raw: String): CardDate? {
    val (yy, mm, dd) = yymmdd(raw) ?: return null
    return CardDate.ofOrNull(2000 + yy, mm, dd)
  }
}
