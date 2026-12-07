package pk.pakdraw.scanner.core.text

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertTrue
import kotlin.test.fail
import org.junit.Assume.assumeTrue
import pk.pakdraw.scanner.core.testing.Vectors

/**
 * PD-011 / PD-013 (Kotlin is the only implementation) against
 * - the local copy in src/test/resources/vectors (verbatim copy of the shared files, deleted when
 *   feat/sprint1-android merges, ADR-0001 A1 §8.5), and
 * - the shared vectors in packages/domain/test-vectors (`pakdraw.testVectorsDir`). They are skipped
 *   when absent unless `-Ppakdraw.requireSharedVectors=true`, which makes absence a failure.
 *
 * Reason codes are compared for every case: the vocabulary is the shared spec's.
 */
class NormalizationVectorsTest {

  // ---- canonical ID ----

  @Test
  fun canonicalIdOwnVectors() {
    val cases = Vectors.fromResource("canonical-id.json")
    assertTrue(cases.size >= 80)
    for ((idx, c) in cases.withIndex()) checkCanonical(idx, c, compareReason = true)
  }

  @Test
  fun canonicalIdSharedVectors() {
    val cases = Vectors.shared("canonical-id.json")
    assumeTrue("shared canonical-id.json not present on this branch", cases != null)
    for ((idx, c) in cases!!.withIndex()) checkCanonical(idx, c, compareReason = true)
  }

  private fun checkCanonical(idx: Int, c: Vectors.Case, compareReason: Boolean) {
    val r = CanonicalId.normalize(c.input)
    val expectedValue = expectedCanonical(c)
    if (expectedValue != null) {
      val ok = assertIs<CanonicalId.Result.Ok>(r, "case #$idx should normalize")
      assertEquals(expectedValue, ok.value, "case #$idx")
    } else {
      val bad = assertIs<CanonicalId.Result.Invalid>(r, "case #$idx should be rejected")
      if (compareReason) assertEquals(reasonOf(c), bad.reason.code, "case #$idx reason")
    }
  }

  private fun expectedCanonical(c: Vectors.Case): String? {
    if (c.hasError) return null
    return when (val e = c.expected) {
      is String -> e
      is Map<*, *> ->
          when {
            e["ok"] == false -> null
            e["value"] is String -> e["value"] as String
            e["canonical"] is String -> e["canonical"] as String
            else -> fail("unrecognized expected shape")
          }
      else -> fail("unrecognized expected shape")
    }
  }

  private fun reasonOf(c: Vectors.Case): String? =
      when (val e = c.error) {
        is String -> e
        is Map<*, *> -> e["reason"] as? String
        else -> (c.expected as? Map<*, *>)?.get("reason") as? String
      }

  /** The local copy must not drift from the spec until it is deleted at merge. */
  @Test
  fun localCopyMatchesSharedFiles() {
    for (name in listOf("canonical-id.json", "card-date.json")) {
      val shared = Vectors.shared(name)
      assumeTrue("shared $name not present on this branch", shared != null)
      assertEquals(shared, Vectors.fromResource(name), name)
    }
  }

  @Test
  fun invalidReasonNeverEchoesInput() {
    val r = CanonicalId.normalize("99999-12345O7-1")
    assertFalse(r.toString().contains("99999"))
    assertFalse(CanonicalId.Result.Ok("99999-1234567-1").toString().contains("99999"))
  }

  // ---- card date ----

  @Test
  fun cardDateOwnVectors() {
    val cases = Vectors.fromResource("card-date.json")
    assertTrue(cases.size >= 60)
    for ((idx, c) in cases.withIndex()) checkDate(idx, c, compareReason = true)
  }

  @Test
  fun cardDateSharedVectors() {
    val cases = Vectors.shared("card-date.json")
    assumeTrue("shared card-date.json not present on this branch", cases != null)
    for ((idx, c) in cases!!.withIndex()) checkDate(idx, c, compareReason = true)
  }

  private fun checkDate(idx: Int, c: Vectors.Case, compareReason: Boolean) {
    val r = CardDate.parse(c.input)
    val expected = expectedDate(c)
    if (expected != null) {
      val ok = assertIs<CardDate.Result.Ok>(r, "case #$idx should parse")
      assertEquals(expected, ok.date.iso(), "case #$idx")
    } else {
      val bad = assertIs<CardDate.Result.Invalid>(r, "case #$idx should be invalid")
      if (compareReason) assertEquals(reasonOf(c), bad.reason.code, "case #$idx reason")
    }
  }

  private fun expectedDate(c: Vectors.Case): String? {
    if (c.hasError) return null
    return when (val e = c.expected) {
      "invalid" -> null
      is String -> e // ISO form
      is Map<*, *> -> {
        if (e["ok"] == false || e["valid"] == false) return null
        val src = (e["date"] as? Map<*, *>) ?: e
        val y = (src["y"] ?: src["year"]) as? Double ?: fail("no year")
        val m = (src["m"] ?: src["month"]) as? Double ?: fail("no month")
        val d = (src["d"] ?: src["day"]) as? Double ?: fail("no day")
        CardDate(y.toInt(), m.toInt(), d.toInt()).iso()
      }
      else -> fail("unrecognized expected shape")
    }
  }

  @Test
  fun cardDateToStringIsRedacted() {
    val d = CardDate(1990, 7, 3)
    assertFalse(d.toString().contains("1990"))
    assertEquals("1990-07-03", d.iso())
  }
}
