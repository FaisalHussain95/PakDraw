package pk.pakdraw.scanner.core.mrz

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertTrue
import pk.pakdraw.scanner.core.model.FieldStatus
import pk.pakdraw.scanner.core.testing.Pd010Fixtures
import pk.pakdraw.scanner.core.text.CardDate

/**
 * PD-014 AC1–AC4 on the PD-010 MRZ fixtures (`fixtures/synthetic/mrz.json`, fictitious only),
 * loaded in place through `pakdraw.fixturesDir`. Ground truth is the fixture `expected` object,
 * computed by the JS generator independently of the Kotlin parser. Output is counts only; failure
 * messages name the fixture id and the field name, never a value.
 *
 * The generator-based tests in [Td1MrzParserTest] stay as supplementary checks.
 */
class Td1MrzParserFixturesTest {

  private val checkNames = listOf("documentNumber", "dateOfBirth", "dateOfExpiry", "composite")

  private fun Td1Checks.wire(): Map<String, String> =
      mapOf(
          "documentNumber" to documentNumber.wire,
          "dateOfBirth" to dateOfBirth.wire,
          "dateOfExpiry" to dateOfExpiry.wire,
          "composite" to composite.wire,
      )

  /** Field-by-field comparison with the fixture; returns the names of mismatching fields. */
  @Suppress("UNCHECKED_CAST")
  private fun mismatches(fx: Pd010Fixtures.Mrz, m: Td1Mrz): List<String> {
    val e = fx.expected
    val out = mutableListOf<String>()
    fun cmp(name: String, got: Any?) {
      if (got != e[name]) out += name
    }
    cmp("documentCode", m.documentCode)
    cmp("issuingState", m.issuingState)
    cmp("documentNumber", m.documentNumber)
    cmp("optionalData1", m.optionalData1)
    cmp("dateOfBirthRaw", m.dateOfBirthRaw)
    cmp("sex", m.sex.toString())
    cmp("dateOfExpiryRaw", m.dateOfExpiryRaw)
    cmp("nationality", m.nationality)
    cmp("optionalData2", m.optionalData2)
    cmp("surname", m.surname)
    if ((e["givenNames"] as List<String>).joinToString(" ") != m.givenNames) out += "givenNames"
    if (m.checks.wire() != fx.checks) out += "checks"
    if (m.valid != fx.valid) out += "valid"
    // Fields the PD-014 positional OCR fix touched (fixture `corrected`, absent = none).
    val correctedGot =
        buildList {
          if (m.correctedIn(MrzField.DOCUMENT_NUMBER_CHECK)) add("documentNumber")
          if (m.correctedIn(MrzField.DATE_OF_BIRTH)) add("dateOfBirth")
          if (m.correctedIn(MrzField.DATE_OF_EXPIRY)) add("dateOfExpiry")
          if (m.correctedIn(MrzField.COMPOSITE_CHECK)) add("composite")
        }
    if (correctedGot != ((e["corrected"] as List<String>?) ?: emptyList<String>())) out += "corrected"

    // PD-015 mapping of the same parse (dates, ID from optional data, confirmable).
    val ref = isoDate(fx.referenceDate!!)
    val id = NicopMrz.toIdentity(m, ref)
    if (id.identityNumber.value != e["identityNumber"]) out += "identityNumber"
    val idStatus =
        when {
          id.identityNumber.value != null -> "present"
          m.optionalData1.any { it in 'A'..'Z' } -> "unreadable"
          else -> "absent"
        }
    if (idStatus != e["identityNumberStatus"]) out += "identityNumberStatus"
    if (id.dateOfBirth.value?.iso() != e["dateOfBirth"]) out += "dateOfBirth"
    if (id.dateOfExpiry.value?.iso() != e["dateOfExpiry"]) out += "dateOfExpiry"
    val confirmable = id.valid // PD-015 AC4: false whenever any check fails
    if (confirmable != e["confirmable"]) out += "confirmable"
    return out
  }

  private fun isoDate(s: String): CardDate {
    val (y, m, d) = s.split('-').map(String::toInt)
    return CardDate(y, m, d)
  }

  private fun parsed(fx: Pd010Fixtures.Mrz): Td1Mrz =
      assertIs<Td1Result.Parsed>(Td1MrzParser.parse(fx.lines), fx.id).mrz

  @Test
  fun setSizeMatchesIndex() {
    assertEquals(Pd010Fixtures.counts.getValue("mrz"), Pd010Fixtures.mrz.size)
    assertEquals(Pd010Fixtures.counts.getValue("mrzValid"), Pd010Fixtures.validMrz.size)
  }

  // ---- AC1 ----

  @Test
  fun ac1_everyValidFixture_allFieldsPresent_allChecksValid() {
    val valid = Pd010Fixtures.validMrz
    val failures = mutableListOf<String>()
    for (fx in valid) {
      val m = parsed(fx)
      assertTrue(m.valid, fx.id)
      for (c in checkNames) assertEquals("valid", m.checks.wire()[c], "${fx.id}: $c")
      assertTrue(m.corrections.isEmpty(), "${fx.id}: a clean MRZ needs no OCR fix")
      assertTrue(m.documentCode.isNotEmpty() && m.issuingState.length == 3, fx.id)
      assertTrue(m.documentNumber.isNotEmpty() && m.optionalData1.length == 15, fx.id)
      assertTrue(m.dateOfBirthRaw.length == 6 && m.dateOfExpiryRaw.length == 6, fx.id)
      assertTrue(m.sex in "MF<" && m.nationality.length == 3 && m.optionalData2.length == 11, fx.id)
      assertTrue(m.surname.isNotEmpty() && m.givenNames.isNotEmpty(), fx.id)
      mismatches(fx, m).forEach { failures += "${fx.id}:$it" }
    }
    println("PD-014 AC1 valid fixtures: total=${valid.size} allFieldsMatch=${valid.size - failures.map { it.substringBefore(':') }.distinct().size} allChecksValid=${valid.size}")
    assertEquals(emptyList(), failures)
  }

  // ---- AC2 ----

  @Test
  fun ac2_everyCorruptedFixture_reportsExactlyTheFailingChecks_validFalse() {
    val corrupted = Pd010Fixtures.mrz.filter { it.status == "invalid_checks" }
    assertEquals(32, corrupted.size)
    val byType = sortedMapOf<String, IntArray>() // [exact, total]
    val failures = mutableListOf<String>()
    for (fx in corrupted) {
      val m = parsed(fx)
      val expectedFailing = checkNames.filter { fx.checks!![it] == "invalid" }
      assertTrue(expectedFailing.isNotEmpty(), fx.id)
      val kind = if ("ocr-fix-fails-check" in fx.variants) "ocr-fix-fails-check" else fx.corruptionType
      val type = kind + "/" + fx.corruptionField
      val c = byType.getOrPut(type) { IntArray(2) }
      c[1]++
      val ok = m.checks.failing == expectedFailing && !m.valid && mismatches(fx, m).isEmpty()
      if (ok) c[0]++ else failures += "${fx.id}:" + mismatches(fx, m).joinToString(",")
    }
    println("PD-014 AC2 corrupted fixtures: total=${corrupted.size}")
    for ((t, c) in byType) println("  %-36s exact %d/%d".format(t, c[0], c[1]))
    assertEquals(emptyList(), failures)
  }

  /**
   * A look-alike letter fixed to a WRONG digit (`ocr-fix-fails-check`): the DOB check and the
   * composite fail, `valid: false`, the fix is reported, and NicopMrz never confirms that DOB.
   */
  @Test
  fun ac2_ocrLetterFixedToAWrongDigit_failsTheDobCheck() {
    val set = Pd010Fixtures.mrz.filter { "ocr-fix-fails-check" in it.variants }
    assertEquals(4, set.size)
    for (fx in set) {
      val m = parsed(fx)
      assertEquals(listOf("dateOfBirth", "composite"), m.checks.failing, fx.id)
      assertFalse(m.valid, fx.id)
      assertTrue(m.correctedIn(MrzField.DATE_OF_BIRTH), fx.id)
      val dob = NicopMrz.toIdentity(m, isoDate(fx.referenceDate!!)).dateOfBirth
      assertTrue(dob.status != FieldStatus.CONFIRMED && dob.status != FieldStatus.PROPOSED, fx.id)
      assertTrue(dob.value?.iso() != fx.truth!!["dateOfBirth"], "${fx.id}: wrong digit expected")
    }
    println("PD-014 AC2 ocr-fix-fails-check: total=${set.size} dobCheckInvalid=${set.size} validFalse=${set.size}")
  }

  /**
   * The 4 `ocr-O-in-dob` fixtures (`ocr-positional-fix`, PD-010 generator v2): the PD-014 O→0 fix
   * at a DOB position (Td1Mrz.kt:185, `fixLine2`) restores the printed digit, the DOB check
   * validates it, so the MRZ is `valid` with the DOB marked `corrected` and equal to the `truth`.
   * Decided correct by design (coordinator, 2026-12-08); the fixture expectation was updated.
   */
  @Test
  fun ac2_strict_ocrLetterInDob() {
    val fixed = Pd010Fixtures.ocrFixedMrz
    assertEquals(Pd010Fixtures.counts.getValue("mrzOcrFixed"), fixed.size)
    assertEquals(4, fixed.size)
    for (fx in fixed) {
      val m = parsed(fx)
      assertEquals(emptyList(), mismatches(fx, m), fx.id)
      assertTrue(m.valid, fx.id)
      assertTrue(m.correctedIn(MrzField.DATE_OF_BIRTH), fx.id)
      val dob = NicopMrz.toIdentity(m, isoDate(fx.referenceDate!!)).dateOfBirth
      assertEquals(fx.truth!!["dateOfBirth"], dob.value?.iso(), fx.id)
      assertTrue(dob.corrected, fx.id)
    }
    println("PD-014 AC2 ocr-positional-fix: total=${fixed.size} exact=${fixed.size} validWithDobCorrected=${fixed.size}")
  }

  // ---- AC3 / AC4: structural and unsupported fixtures (never an exception) ----

  @Test
  fun ac3_ac4_structuralAndUnsupportedFixtures() {
    val reasonMap =
        mapOf(
            "line_length" to "line_length",
            "line_count" to "line_count",
            "charset" to "charset",
            "document_number_overflow" to "long_document_number",
        )
    var n = 0
    for (fx in Pd010Fixtures.mrz.filter { it.status == "invalid_structure" || it.status == "unsupported_variant" }) {
      n++
      assertFalse(fx.valid, fx.id)
      when (val r = Td1MrzParser.parse(fx.lines)) {
        is Td1Result.InvalidStructure -> {
          assertEquals("invalid_structure", fx.status, fx.id)
          assertEquals(reasonMap.getValue(fx.reason!!), r.reason, fx.id)
        }
        is Td1Result.UnsupportedVariant -> {
          assertEquals("unsupported_variant", fx.status, fx.id)
          assertEquals(reasonMap.getValue(fx.reason!!), r.reason, fx.id)
        }
        is Td1Result.Parsed -> throw AssertionError("${fx.id}: parsed a structurally invalid MRZ")
      }
    }
    println("PD-014 AC3/AC4 structural+unsupported fixtures: total=$n exact=$n")
    assertEquals(7, n)
  }
}
