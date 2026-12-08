package pk.pakdraw.scanner.core.mrz

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import pk.pakdraw.scanner.core.fusion.FieldReconciler
import pk.pakdraw.scanner.core.model.Field
import pk.pakdraw.scanner.core.model.FieldSource
import pk.pakdraw.scanner.core.model.FieldStatus
import pk.pakdraw.scanner.core.model.Sex
import pk.pakdraw.scanner.core.testing.SyntheticMrz
import pk.pakdraw.scanner.core.text.CardDate

/** PD-015. Fictitious values only (IDs 99999-, invented names). */
class NicopMrzTest {
  private val ref = CardDate(2026, 12, 7)

  private fun identity(lines: List<String>, reference: CardDate = ref): MrzIdentity {
    val mrz = assertIs<Td1Result.Parsed>(Td1MrzParser.parse(lines)).mrz
    return NicopMrz.toIdentity(mrz, reference)
  }

  @Test
  fun identityNumberFromOptionalFieldNotDocumentNumber() {
    val id = identity(SyntheticMrz.build(documentNumber = "AB1234567", optional1 = "9999912345671<"))
    assertEquals("99999-1234567-1", id.identityNumber.value)
    // D-27: an MRZ alone may propose, never confirm.
    assertEquals(FieldStatus.PROPOSED, id.identityNumber.status)
    assertEquals("AB1234567", id.documentNumber)
    assertNotEquals(id.documentNumber, id.identityNumber.value)
  }

  @Test
  fun numericDocumentNumberIsNeverUsedAsIdentity() {
    val id = identity(SyntheticMrz.build(documentNumber = "999991234", optional1 = ""))
    assertNull(id.identityNumber.value)
    assertEquals(FieldStatus.MISSING, id.identityNumber.status)
    assertEquals("999991234", id.documentNumber)
  }

  @Test
  fun optionalFieldWithoutThirteenDigitsIsAbsent() {
    for (opt in listOf("", "999991234567<", "99999123456712", "ABC<<<", "99999<1234567<1")) {
      val id = identity(SyntheticMrz.build(optional1 = opt))
      assertEquals(FieldStatus.MISSING, id.identityNumber.status, "optional variant")
    }
  }

  @Test
  fun proposedNeverConfirmedFieldsOnValidMrz() {
    val id = identity(SyntheticMrz.build(dob = "900703", expiry = "310630", sex = 'F'))
    assertTrue(id.valid)
    // D-27: check-covered fields of a valid MRZ alone are proposed (higher confidence), never
    // confirmed; a second agreeing source is needed.
    assertEquals(CardDate(1990, 7, 3), id.dateOfBirth.value)
    assertEquals(FieldStatus.PROPOSED, id.dateOfBirth.status)
    assertEquals(NicopMrz.CONFIDENCE_CHECKED_VALID_MRZ, id.dateOfBirth.confidence)
    assertEquals(CardDate(2031, 6, 30), id.dateOfExpiry.value)
    assertEquals(FieldStatus.PROPOSED, id.dateOfExpiry.status)
    assertTrue(id.identityNumber.confidence > id.sex.confidence)
    // Not covered by any check digit: proposed, lower confidence.
    assertEquals(Sex.FEMALE, id.sex.value)
    assertEquals(FieldStatus.PROPOSED, id.sex.status)
    assertEquals("NOOR FICTIVE SAMPLE", id.name.value)
    assertEquals(FieldStatus.PROPOSED, id.name.status)
    assertEquals(FieldSource.MRZ, id.identityNumber.source)
  }

  @Test
  fun dobCenturyIsLatestNotAfterReference() {
    assertEquals(CardDate(2008, 2, 29), NicopMrz.resolveBirthDate("080229", ref))
    assertEquals(CardDate(1999, 1, 1), NicopMrz.resolveBirthDate("990101", ref))
    // Same day as reference stays in this century; one day later goes back 100 years.
    assertEquals(CardDate(2026, 12, 7), NicopMrz.resolveBirthDate("261207", ref))
    assertEquals(CardDate(1926, 12, 8), NicopMrz.resolveBirthDate("261208", ref))
    // 29 Feb 1900 does not exist, 2000 is after nothing: 2000-02-29 <= ref.
    assertEquals(CardDate(2000, 2, 29), NicopMrz.resolveBirthDate("000229", ref))
    assertNull(NicopMrz.resolveBirthDate("901302", ref))
    assertNull(NicopMrz.resolveBirthDate("<<<<<<", ref))
  }

  @Test
  fun expiryResolvesTo20yy() {
    assertEquals(CardDate(2031, 6, 30), NicopMrz.resolveExpiryDate("310630"))
    assertEquals(CardDate(2099, 1, 1), NicopMrz.resolveExpiryDate("990101"))
  }

  @Test
  fun anyFailedCheckMeansNothingConfirmed() {
    val good = SyntheticMrz.build()
    for (pos in listOf(0 to 14, 1 to 6, 1 to 14, 1 to 29)) {
      val id = identity(SyntheticMrz.corruptOnlyCheck(good, pos.first, pos.second))
      assertFalse(id.valid)
      val fields =
          listOf(id.identityNumber, id.dateOfBirth, id.dateOfExpiry, id.sex, id.name)
      assertTrue(fields.none { it.status == FieldStatus.CONFIRMED }, "corrupted $pos")
    }
  }

  @Test
  fun mrzIdDifferentFromFrontIsConflict() {
    val mrzId = identity(SyntheticMrz.build(optional1 = "9999912345671<")).identityNumber
    val front = Field("99999-7654321-0", 0.9, FieldStatus.PROPOSED, FieldSource.FRONT)
    val out = FieldReconciler.reconcile(front, mrzId)
    assertTrue(out.conflict)
    assertNull(out.field.value)
    assertEquals(FieldStatus.UNCERTAIN, out.field.status)
  }

  @Test
  fun mrzIdAgreeingWithFrontIsConfirmedFused() {
    val mrzId = identity(SyntheticMrz.build(optional1 = "9999912345671<")).identityNumber
    val front = Field("99999-1234567-1", 0.9, FieldStatus.PROPOSED, FieldSource.FRONT)
    val out = FieldReconciler.reconcile(front, mrzId)
    assertFalse(out.conflict)
    assertEquals("99999-1234567-1", out.field.value)
    assertEquals(FieldStatus.CONFIRMED, out.field.status)
    assertEquals(FieldSource.FUSED, out.field.source)
  }

  @Test
  fun correctedFlagSurvivesFromParser() {
    val ocr = SyntheticMrz.mutate(SyntheticMrz.build(dob = "900703"), 1, 1, 'O')
    val id = identity(ocr)
    assertTrue(id.dateOfBirth.corrected)
    assertFalse(id.dateOfExpiry.corrected)
    assertEquals(FieldStatus.PROPOSED, id.dateOfBirth.status) // D-27
  }

  @Test
  fun toStringIsRedacted() {
    val s = identity(SyntheticMrz.build()).toString()
    assertFalse(s.contains("99999"))
    assertFalse(s.contains("AB1234567"))
    assertFalse(s.contains("SAMPLE"))
  }
}
