package pk.pakdraw.scanner.core.mrz

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import pk.pakdraw.scanner.core.model.FieldStatus
import pk.pakdraw.scanner.core.testing.Pd010Fixtures
import pk.pakdraw.scanner.core.text.CardDate

/**
 * Security LOW 4 / D-27: no MRZ-source field is ever `confirmed`, across every PD-010 MRZ fixture
 * (valid, OCR-corrected, check-failing, structural) and every repaired single-insert variant of
 * the valid ones. Fictitious data only; counts printed, never values.
 */
class MrzNeverConfirmedTest {

  private fun ref(fx: Pd010Fixtures.Mrz): CardDate =
      (fx.referenceDate ?: "2026-12-07").split('-').map(String::toInt).let { (y, m, d) -> CardDate(y, m, d) }

  private fun identities(fx: Pd010Fixtures.Mrz): List<MrzIdentity> {
    val out = ArrayList<MrzIdentity>()
    (Td1MrzParser.parse(fx.lines) as? Td1Result.Parsed)?.let { out += NicopMrz.toIdentity(it.mrz, ref(fx)) }
    when (val r = Td1MrzLocator.locate(fx.lines)) {
      is Td1Locate.Exact -> (r.result as? Td1Result.Parsed)?.let { out += NicopMrz.toIdentity(it.mrz, ref(fx)) }
      is Td1Locate.Repaired -> out += NicopMrz.toIdentity(r.mrz, ref(fx))
      else -> {}
    }
    return out
  }

  @Test
  fun noMrzFieldIsEverConfirmed() {
    var exact = 0
    var corrected = 0
    var failed = 0
    var repaired = 0
    var confirmed = 0
    fun check(id: MrzIdentity) {
      val fields = listOf(id.identityNumber, id.dateOfBirth, id.dateOfExpiry, id.sex, id.name)
      confirmed += fields.count { it.status == FieldStatus.CONFIRMED }
      when {
        id.repaired -> {
          repaired++
          assertTrue(fields.all { it.value == null || it.status == FieldStatus.UNCERTAIN })
        }
        !id.valid -> {
          failed++
          assertTrue(fields.none { it.status == FieldStatus.PROPOSED })
        }
        fields.any { it.corrected } -> corrected++
        else -> exact++
      }
    }
    for (fx in Pd010Fixtures.mrz) identities(fx).forEach(::check)
    for (fx in Pd010Fixtures.validMrz) for (line in 0..2) for (pos in 0..30) {
      for (c in listOf('<', 'K', '7', '0', 'O', 'I')) {
        val damaged = fx.lines.mapIndexed { i, l -> if (i == line) l.substring(0, pos) + c + l.substring(pos) else l }
        val r = Td1MrzLocator.locate(damaged)
        if (r is Td1Locate.Repaired) check(NicopMrz.toIdentity(r.mrz, ref(fx)))
      }
    }
    println("D-27 MRZ never confirmed: exactValid=$exact ocrCorrected=$corrected failedChecks=$failed " +
        "repaired=$repaired confirmedFields=$confirmed")
    assertTrue(exact > 0 && corrected > 0 && failed > 0 && repaired > 0)
    assertEquals(0, confirmed)
  }
}
