package pk.pakdraw.auth

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** ADR-0004 §8 (M8) schedule and its monotonic / reboot rules, as a table. */
class PinBackoffTest {

  private fun rec(failures: Int, at: Long, boot: Int) = PinRecord(ByteArray(16), ByteArray(32), failures, at, boot)

  @Test
  fun scheduleTable() {
    val expected = mapOf(0 to 0L, 1 to 0L, 4 to 0L, 5 to 30L, 6 to 60L, 7 to 300L, 8 to 900L, 9 to 3600L, 50 to 3600L)
    for ((n, sec) in expected) assertEquals("failures=$n", sec * 1000, PinBackoff.waitMs(n))
  }

  @Test
  fun remainingIsMeasuredOnTheMonotonicClockAndReArmedAfterReboot() {
    val r = rec(5, at = 100_000, boot = 3)
    assertEquals(30_000, PinBackoff.remainingMs(r, 100_000, 3))
    assertEquals(1, PinBackoff.remainingMs(r, 129_999, 3))
    assertEquals(0, PinBackoff.remainingMs(r, 130_000, 3))
    // New boot: the full wait counts from boot, whatever the old elapsed value was.
    assertEquals(30_000, PinBackoff.remainingMs(r, 0, 4))
    assertEquals(20_000, PinBackoff.remainingMs(r, 10_000, 4))
    assertEquals(0, PinBackoff.remainingMs(r, 500_000, 4))
    // Never more than the wait itself.
    assertEquals(30_000, PinBackoff.remainingMs(r, 50_000, 3))
  }

  @Test
  fun onlyTheAgentPinLocksForGood() {
    assertTrue(PinBackoff.permanentlyLocked(PinRole.AGENT, 10))
    assertFalse(PinBackoff.permanentlyLocked(PinRole.AGENT, 9))
    assertFalse(PinBackoff.permanentlyLocked(PinRole.ADMIN, 100))
    assertFalse(PinBackoff.permanentlyLocked(PinRole.SUPERVISOR, 100))
  }

  @Test
  fun secondsRoundUp() {
    assertEquals(0, PinBackoff.toSeconds(0))
    assertEquals(1, PinBackoff.toSeconds(1))
    assertEquals(30, PinBackoff.toSeconds(30_000))
  }

  @Test
  fun failureCountIsCapped() {
    val r = rec(PinBackoff.FAILURES_CAP, 0, 0).failed(1, 0)
    assertEquals(PinBackoff.FAILURES_CAP, r.failures)
  }

  @Test
  fun policyTables() {
    assertEquals(setOf(PinRole.AGENT, PinRole.SUPERVISOR), PinPolicy.roles(DeviceMode.AGENT))
    assertEquals(setOf(PinRole.ADMIN, PinRole.SUPERVISOR), PinPolicy.requiredForState(DeviceMode.ADMIN))
    assertEquals(setOf(PinRole.ADMIN, PinRole.SUPERVISOR, PinRole.AGENT), PinPolicy.requiredForRegistration(DeviceMode.ADMIN))
    assertEquals(setOf(PinRole.AGENT, PinRole.SUPERVISOR), PinPolicy.requiredForRegistration(DeviceMode.AGENT))
    // §11.9 item 7: agent ≠ supervisor everywhere; on A01 both also ≠ admin.
    assertEquals(listOf(PinRole.SUPERVISOR), PinPolicy.mustDiffer(DeviceMode.AGENT, PinRole.AGENT))
    assertEquals(listOf(PinRole.AGENT), PinPolicy.mustDiffer(DeviceMode.AGENT, PinRole.SUPERVISOR))
    assertEquals(listOf(PinRole.SUPERVISOR, PinRole.AGENT), PinPolicy.mustDiffer(DeviceMode.ADMIN, PinRole.ADMIN))
    assertEquals(listOf(PinRole.ADMIN, PinRole.AGENT), PinPolicy.mustDiffer(DeviceMode.ADMIN, PinRole.SUPERVISOR))
    assertEquals(listOf(PinRole.ADMIN, PinRole.SUPERVISOR), PinPolicy.mustDiffer(DeviceMode.ADMIN, PinRole.AGENT))
  }
}
