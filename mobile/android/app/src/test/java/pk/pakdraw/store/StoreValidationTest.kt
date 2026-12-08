package pk.pakdraw.store

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** ADR-0005 §7 column shapes and the shared free-text vectors (M6). Fictitious values only. */
class StoreValidationTest {

  private fun code(block: () -> Unit): StoreCode? =
      try {
        block()
        null
      } catch (e: StoreException) {
        e.code
      }

  @Test
  fun eventIdIs22CharCanonicalBase64url() {
    assertTrue(StoreValidation.isEventId("AAAAAAAAAAAAAAAAAAAAAA"))
    assertTrue(StoreValidation.isEventId("abcdefghijklmnop-_012Q"))
    // 22 chars carry 132 bits; 16 bytes use 128: the last char's 4 low bits must be 0.
    assertFalse(StoreValidation.isEventId("abcdefghijklmnop-_012B"))
    assertFalse(StoreValidation.isEventId(null))
    assertFalse(StoreValidation.isEventId("AAAAAAAAAAAAAAAAAAAAA"))
    assertFalse(StoreValidation.isEventId("../../AAAAAAAAAAAAAAAA"))
    assertFalse(StoreValidation.isEventId("AAAAAAAAAAAAAAAAAAAA/A"))
    assertEquals(StoreCode.E_INVALID_ARGUMENT, code { StoreValidation.requireEventId("x") })
  }

  @Test
  fun birthYearIsAnIntegerBetween1900AndThisYear() {
    assertEquals(1990, StoreValidation.requireBirthYear(1990.0, 2026))
    assertEquals(1900, StoreValidation.requireBirthYear(1900.0, 2026))
    assertEquals(2026, StoreValidation.requireBirthYear(2026.0, 2026))
    for (bad in listOf(1899.0, 2027.0, 1990.5, Double.NaN, Double.POSITIVE_INFINITY, 19900703.0)) {
      assertEquals("$bad", StoreCode.E_STORE_INVALID_VALUE, code { StoreValidation.requireBirthYear(bad, 2026) })
    }
    assertEquals(StoreCode.E_STORE_INVALID_VALUE, code { StoreValidation.requireBirthYear(null, 2026) })
  }

  @Test
  fun ticketShapeRefusesIdsAndLongDigitRuns() {
    for (ok in listOf("A02-0007", "A01-0001", "T-1", "A11-12345678")) {
      assertTrue(ok, StoreValidation.isTicket(ok))
    }
    for (bad in
        listOf(
            null,
            "",
            "a02-0007",
            "A02 0007",
            "A02-0007-0000-000X",
            "9999912345671",
            "99999-1234567-1",
            "9999-91234-56712",
            "A9999912345671",
            "٩٩٩",
            "A02–0007",
        )) {
      assertFalse("$bad", StoreValidation.isTicket(bad))
    }
  }

  @Test
  fun deviceCodesAreA01ToA11() {
    assertEquals(11, StoreValidation.DEVICE_CODES.size)
    assertTrue(StoreValidation.isDeviceCode("A01"))
    assertTrue(StoreValidation.isDeviceCode("A11"))
    for (bad in listOf("A00", "A12", "a01", "A1", "B01", null)) assertFalse("$bad", StoreValidation.isDeviceCode(bad))
  }

  @Test
  fun freeTextIsNfcTrimmedBoundedAndPiiFree() {
    assertEquals("Eid Mela", StoreValidation.requireFreeText("  Eid Mela ", 60, required = true))
    // NFC: e + combining acute becomes one code point.
    assertEquals("Café", StoreValidation.requireFreeText("Café", 60, required = true))
    // ZWNJ stays allowed for Urdu.
    assertEquals("می‌لہ", StoreValidation.requireFreeText("می‌لہ", 60, true))
    assertNull(StoreValidation.requireFreeText(null, 40, required = false))
    assertNull(StoreValidation.requireFreeText("   ", 40, required = false))
    assertEquals(StoreCode.E_STORE_INVALID_VALUE, code { StoreValidation.requireFreeText("  ", 60, required = true) })
    assertEquals(StoreCode.E_STORE_INVALID_VALUE, code { StoreValidation.requireFreeText("x".repeat(61), 60, true) })
    // 60 Urdu letters (code points) are fine.
    assertEquals(60, StoreValidation.requireFreeText("م".repeat(60), 60, true)!!.length)
    for (bad in listOf("a\nb", "a‮b", "a​b", "a\u0000b", "﻿x")) {
      assertEquals(bad, StoreCode.E_STORE_INVALID_VALUE, code { StoreValidation.requireFreeText(bad, 60, true) })
    }
    for (pii in listOf("Mela 99999-1234567-1", "Born 03.07.1990", "I<PAK9999912345")) {
      assertEquals(StoreCode.E_STORE_INVALID_VALUE, code { StoreValidation.requireFreeText(pii, 60, true) })
    }
  }

  @Test
  fun eventDayAndEpochDayFormatting() {
    assertTrue(StoreValidation.isEventDay(20_430L))
    assertFalse(StoreValidation.isEventDay(10_956L))
    assertFalse(StoreValidation.isEventDay(47_847L))
    assertEquals("1970-01-01", EpochDays.toIso(0))
    assertEquals("2000-01-01", EpochDays.toIso(10_957))
    assertEquals("2024-02-29", EpochDays.toIso(19_782))
    assertEquals("2026-12-08", EpochDays.toIso(20_795))
    assertEquals("2100-12-31", EpochDays.toIso(47_846))
  }

  @Test
  fun freeTextGuardMatchesTheSharedVectors() {
    val root = System.getProperty("pakdraw.repoRoot")
    assertTrue("pakdraw.repoRoot not set", root != null)
    val file = File(root, "scripts/lib/pii-free-text-vectors.json")
    assertTrue("shared vectors missing: ${file.path}", file.isFile)
    @Suppress("UNCHECKED_CAST")
    val cases = (MiniJson.parse(file.readText()) as Map<String, Any?>)["cases"] as List<Map<String, Any?>>
    assertTrue(cases.size >= 20)
    for (c in cases) {
      val expected = c["expected"] as String?
      val actual = FreeTextPii.findKind(c["input"] as String)?.name
      assertEquals(c["note"] as String, expected, actual)
    }
  }
}
