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
 * - Fields are `confirmed` only when every check digit is valid (AC4). Check digits do not cover
 *   sex (line 2 pos 7) or the name (line 3), so those stay `proposed` even on a valid MRZ.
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
) {
  val valid: Boolean
    get() = checks.allValid

  override fun toString(): String = "MrzIdentity(valid=$valid, checks=$checks, values=<redacted>)"
}

object NicopMrz {
  const val CONFIDENCE_CONFIRMED = 0.99
  const val CONFIDENCE_UNCHECKED_VALID_MRZ = 0.85
  const val CONFIDENCE_FAILED_MRZ = 0.4

  fun toIdentity(mrz: Td1Mrz, referenceDate: CardDate): MrzIdentity {
    val valid = mrz.valid
    val src = FieldSource.MRZ

    fun <T : Any> checked(value: T?, corrected: Boolean): Field<T> =
        when {
          value == null -> Field.missing(src)
          valid -> Field(value, CONFIDENCE_CONFIRMED, FieldStatus.CONFIRMED, src, corrected)
          else -> Field(value, CONFIDENCE_FAILED_MRZ, FieldStatus.UNCERTAIN, src, corrected)
        }

    fun <T : Any> unchecked(value: T?, corrected: Boolean): Field<T> =
        when {
          value == null -> Field.missing(src)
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
