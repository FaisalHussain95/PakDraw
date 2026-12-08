package pk.pakdraw.scanner.core.mrz

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue
import pk.pakdraw.scanner.core.testing.SyntheticMrz

/**
 * PD-014. All data fictitious: ICAO 9303 "Utopia" specimen and invented NICOP triplets
 * ([SyntheticMrz]). Supplementary for AC1/AC2: the evidence on the PD-010 `mrz.json` fixtures is
 * [Td1MrzParserFixturesTest].
 */
class Td1MrzParserTest {

  private fun parsed(lines: List<String>): Td1Mrz =
      assertIs<Td1Result.Parsed>(Td1MrzParser.parse(lines)).mrz

  @Test
  fun icaoSpecimenIndependentOracle() {
    // ICAO Doc 9303 part 5, fictitious TD1 specimen (issuing state UTO).
    val mrz =
        parsed(
            listOf(
                "I<UTOD231458907<<<<<<<<<<<<<<<",
                "7408122F1204159UTO<<<<<<<<<<<6",
                "ERIKSSON<<ANNA<MARIA<<<<<<<<<<",
            ),
        )
    assertTrue(mrz.valid)
    assertEquals("I", mrz.documentCode)
    assertEquals("UTO", mrz.issuingState)
    assertEquals("D23145890", mrz.documentNumber)
    assertEquals("740812", mrz.dateOfBirthRaw)
    assertEquals('F', mrz.sex)
    assertEquals("120415", mrz.dateOfExpiryRaw)
    assertEquals("UTO", mrz.nationality)
    assertEquals("ERIKSSON", mrz.surname)
    assertEquals("ANNA MARIA", mrz.givenNames)
    assertTrue(mrz.corrections.isEmpty())
  }

  @Test
  fun checkDigitWeights731() {
    assertEquals(7, Td1MrzParser.checkDigit("D23145890"))
    assertEquals(2, Td1MrzParser.checkDigit("740812"))
    assertEquals(9, Td1MrzParser.checkDigit("120415"))
    assertEquals(0, Td1MrzParser.checkDigit("<<<<<<"))
  }

  @Test
  fun validSyntheticNicopAllChecksValid() {
    val mrz = parsed(SyntheticMrz.build())
    assertTrue(mrz.valid)
    with(mrz.checks) {
      assertEquals(CheckStatus.VALID, documentNumber)
      assertEquals(CheckStatus.VALID, dateOfBirth)
      assertEquals(CheckStatus.VALID, dateOfExpiry)
      assertEquals(CheckStatus.VALID, composite)
    }
    assertEquals("I", mrz.documentCode)
    assertEquals("PAK", mrz.issuingState)
    assertEquals("AB1234567", mrz.documentNumber)
    assertTrue(mrz.optionalData1.startsWith("9999912345671"))
    assertEquals("SAMPLE", mrz.surname)
    assertEquals("NOOR FICTIVE", mrz.givenNames)
  }

  @Test
  fun eachCorruptedCheckReportsExactlyThatCheck() {
    val good = SyntheticMrz.build()
    val cases =
        mapOf(
            "documentNumber" to SyntheticMrz.corruptOnlyCheck(good, 0, 14),
            "dateOfBirth" to SyntheticMrz.corruptOnlyCheck(good, 1, 6),
            "dateOfExpiry" to SyntheticMrz.corruptOnlyCheck(good, 1, 14),
            "composite" to SyntheticMrz.corruptOnlyCheck(good, 1, 29),
        )
    for ((name, lines) in cases) {
      val mrz = parsed(lines)
      assertFalse(mrz.valid, name)
      assertEquals(listOf(name), mrz.checks.failing, name)
    }
  }

  @Test
  fun corruptedCheckDigitAlsoBreaksCompositeWhenNotRecomputed() {
    val mrz = parsed(SyntheticMrz.corruptDigit(SyntheticMrz.build(), 0, 14))
    assertEquals(listOf("documentNumber", "composite"), mrz.checks.failing)
  }

  @Test
  fun corruptedDataFailsItsCheckAndComposite() {
    // A changed DOB digit (not the check digit) breaks the DOB check and the composite.
    val lines = SyntheticMrz.mutate(SyntheticMrz.build(), 1, 3, '8')
    val mrz = parsed(lines)
    assertEquals(listOf("dateOfBirth", "composite"), mrz.checks.failing)
  }

  @Test
  fun invalidStructureNeverThrows() {
    val good = SyntheticMrz.build()
    val bad =
        listOf(
            good.take(2),
            good + good[2],
            listOf(good[0].dropLast(1), good[1], good[2]),
            listOf(good[0] + "<", good[1], good[2]),
            listOf(good[0].lowercase(), good[1], good[2]),
            SyntheticMrz.mutate(good, 2, 3, '#'),
            SyntheticMrz.mutate(good, 2, 3, ' '),
            emptyList(),
        )
    for ((i, lines) in bad.withIndex()) {
      assertIs<Td1Result.InvalidStructure>(Td1MrzParser.parse(lines), "case $i")
    }
  }

  @Test
  fun longDocumentNumberIsUnsupportedVariant() {
    val lines = SyntheticMrz.mutate(SyntheticMrz.build(), 0, 14, '<')
    assertEquals(
        Td1Result.UnsupportedVariant("long_document_number"),
        Td1MrzParser.parse(lines),
    )
  }

  @Test
  fun ocrFixesOnlyAtNumericPositionsAndReported() {
    val good = SyntheticMrz.build(dob = "900703")
    // 'O' read for '0' inside the DOB (numeric by ICAO) is fixed and reported.
    val ocr = SyntheticMrz.mutate(good, 1, 1, 'O')
    val mrz = parsed(ocr)
    assertTrue(mrz.valid)
    assertEquals("900703", mrz.dateOfBirthRaw)
    assertEquals(listOf(MrzCorrection(MrzField.DATE_OF_BIRTH, 1, 1)), mrz.corrections)
    assertTrue(mrz.correctedIn(MrzField.DATE_OF_BIRTH))
  }

  @Test
  fun documentNumberIsNeverAltered() {
    // Document number is alphanumeric: an 'O' there is kept and the check digit decides.
    val good = SyntheticMrz.build(documentNumber = "AB1234567")
    val ocr = SyntheticMrz.mutate(good, 0, 7, 'O') // "AB1O34567"
    val mrz = parsed(ocr)
    assertEquals("ABO234567", mrz.documentNumber)
    assertTrue(mrz.corrections.isEmpty())
    assertEquals(listOf("documentNumber", "composite"), mrz.checks.failing)
  }

  @Test
  fun alphaFixesInDocumentCodeAndNameAreReported() {
    val good = SyntheticMrz.build(surname = "SAMPLE")
    // '1' read for 'I' in the document code, '5' read for 'S' in the surname.
    val ocr = SyntheticMrz.mutate(SyntheticMrz.mutate(good, 0, 0, '1'), 2, 0, '5')
    val mrz = parsed(ocr)
    assertTrue(mrz.valid)
    assertEquals("I", mrz.documentCode)
    assertEquals("SAMPLE", mrz.surname)
    assertEquals(
        listOf(MrzCorrection(MrzField.DOCUMENT_CODE, 0, 0), MrzCorrection(MrzField.NAME, 2, 0)),
        mrz.corrections,
    )
  }

  @Test
  fun optionalDataIsNeverAltered() {
    // A letter inside the 13-digit ID (line 1 optional data) is not "fixed": composite fails.
    val good = SyntheticMrz.build()
    val ocr = SyntheticMrz.mutate(good, 0, 17, 'O')
    val mrz = parsed(ocr)
    assertTrue(mrz.corrections.isEmpty())
    assertEquals(listOf("composite"), mrz.checks.failing)
  }

  @Test
  fun unknownDobIsAbsent() {
    val lines = SyntheticMrz.build(dob = "<<<<<<")
    // Build computed a numeric check for "<<<<<<"; ICAO says filler check for unknown date.
    val withFillerCheck = SyntheticMrz.mutate(lines, 1, 6, '<')
    val mrz = parsed(withFillerCheck)
    assertEquals(CheckStatus.ABSENT, mrz.checks.dateOfBirth)
    assertFalse(mrz.valid)
  }

  @Test
  fun locatorFindsTripletInOcrLines() {
    val mrz = SyntheticMrz.build()
    val ocrLines =
        listOf(
            "Present Address",
            "HOUSE 1 FICTION STREET",
            mrz[0].chunked(10).joinToString(" "),
            mrz[1].replace('<', '«'),
            mrz[2].lowercase(),
            "123456789012",
        )
    assertEquals(mrz, Td1MrzLocator.find(ocrLines))
    assertNull(Td1MrzLocator.find(ocrLines.take(4)))
  }

  @Test
  fun toStringIsRedacted() {
    val mrz = parsed(SyntheticMrz.build())
    val s = mrz.toString()
    assertFalse(s.contains("99999"))
    assertFalse(s.contains("SAMPLE"))
    assertFalse(s.contains("AB1234567"))
  }
}
