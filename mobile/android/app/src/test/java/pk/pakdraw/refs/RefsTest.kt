package pk.pakdraw.refs

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** ADR-0005 §7 / §9 (M6, M7): the validated Ref type and the issued-refs provenance set. */
class RefsTest {

  /** A fictitious 43-char base64url value (32 bytes of 0x00..0x1F). */
  private val ref1 = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8"
  private val ref2 = "____________________________________________".take(42) + "8"
  private val event = "AAAAAAAAAAAAAAAAAAAAAA"
  private val otherEvent = "BBBBBBBBBBBBBBBBBBBBBA"

  @Test
  fun refAcceptsOnlyCanonical32ByteBase64url() {
    assertNotNull(Ref.parse(ref1))
    assertNotNull(Ref.parse(ref2))
    assertNull(Ref.parse(null))
    assertNull(Ref.parse(""))
    assertNull(Ref.parse(ref1.dropLast(1)), )
    assertNull(Ref.parse(ref1 + "A"))
    assertNull(Ref.parse(ref1.dropLast(1) + "="))
    assertNull(Ref.parse(ref1.dropLast(1) + "+"))
    assertNull(Ref.parse(ref1.dropLast(1) + "/"))
    // Last char must leave its 2 low bits unused: 'B' (1) is not canonical.
    assertNull(Ref.parse(ref1.dropLast(1) + "B"))
    assertNull(Ref.parse("99999-1234567-1"))
  }

  @Test
  fun refNeverPrintsItsValue() {
    val r = Ref.parse(ref1)!!
    assertFalse(r.toString().contains(ref1))
    assertEquals(Ref.parse(ref1), r)
  }

  @Test
  fun issuedRefsHonourEventTtlAndClear() {
    var now = 1_000L
    val set = BoundedIssuedRefs(capacity = 64, ttlMs = 600_000L, nowMs = { now })
    val r = Ref.parse(ref1)!!
    assertFalse(set.wasIssued(event, r))
    set.issue(event, r)
    assertTrue(set.wasIssued(event, r))
    assertFalse(set.wasIssued(otherEvent, r))
    now += 600_000L
    assertTrue(set.wasIssued(event, r))
    now += 1L
    assertFalse("expired after 10 min", set.wasIssued(event, r))
    set.issue(event, r)
    set.clear()
    assertFalse(set.wasIssued(event, r))
  }

  @Test
  fun issuingForAnotherEventForgetsThePreviousOne() {
    val set = BoundedIssuedRefs(nowMs = { 0L })
    val r = Ref.parse(ref1)!!
    set.issue(event, r)
    set.issue(otherEvent, Ref.parse(ref2)!!)
    assertFalse(set.wasIssued(event, r))
    assertFalse(set.wasIssued(otherEvent, r))
  }

  @Test
  fun issuedRefsKeepAtMost64() {
    val set = BoundedIssuedRefs(nowMs = { 0L })
    val refs =
        (0 until 65).map { i ->
          // Fictitious refs: 40 'A's, two chars from i, and a canonical last char.
          Ref.parse("A".repeat(40) + "%02d".format(i).replace('0', 'Q') + "A")!!
        }
    for (r in refs) set.issue(event, r)
    assertFalse("oldest dropped", set.wasIssued(event, refs[0]))
    assertTrue(set.wasIssued(event, refs[1]))
    assertTrue(set.wasIssued(event, refs[64]))
  }

  @Test
  fun manualLookupGateFailsClosedUntilTheStoreRegisters() {
    assertEquals(ManualLookupGate.Decision.UNAVAILABLE, RefsRegistry.manualLookupGate.tryConsume(event))
  }
}
