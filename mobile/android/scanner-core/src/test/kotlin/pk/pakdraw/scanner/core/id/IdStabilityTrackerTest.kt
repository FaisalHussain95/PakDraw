package pk.pakdraw.scanner.core.id

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertIs
import pk.pakdraw.scanner.core.id.IdCandidateFinder.Result
import pk.pakdraw.scanner.core.id.IdStabilityTracker.State

class IdStabilityTrackerTest {
  private fun read(t: String): Result = IdCandidateFinder.findInLines(listOf(t))

  @Test
  fun becomesStableOnceAfterRequiredFrames() {
    val t = IdStabilityTracker(requiredFrames = 3)
    assertEquals(State.Tracking(1), t.onFrame(read("99999-1234567-1")))
    assertEquals(State.Tracking(2), t.onFrame(read("9999912345671")))
    val s = assertIs<State.BecameStable>(t.onFrame(read("99999 1234567 1")))
    assertEquals("99999-1234567-1", s.id)
    assertEquals(State.Stable(4), t.onFrame(read("99999-1234567-1")))
  }

  @Test
  fun defaultNeedsThreeReads() {
    val t = IdStabilityTracker()
    assertEquals(3, t.requiredFrames)
    assertEquals(State.Tracking(1), t.onFrame(read("99999-1234567-1")))
    assertEquals(State.Tracking(2), t.onFrame(read("99999-1234567-1")))
    assertIs<State.BecameStable>(t.onFrame(read("99999-1234567-1")))
  }

  @Test
  fun singleReadCanNeverBeStable() {
    assertFailsWith<IllegalArgumentException> { IdStabilityTracker(requiredFrames = 1) }
  }

  @Test
  fun differentIdIsConflictUntilPushedOut() {
    val t = IdStabilityTracker(requiredFrames = 2)
    t.onFrame(read("99999-1234567-1"))
    assertIs<State.Conflict>(t.onFrame(read("99999-1234567-2")))
    // Window [..-2, ..-2]: the first read has left it.
    val s = assertIs<State.BecameStable>(t.onFrame(read("99999-1234567-2")))
    assertEquals("99999-1234567-2", s.id)
  }

  @Test
  fun toleratesOneMissThenResets() {
    val t = IdStabilityTracker(requiredFrames = 3, maxMissFrames = 1)
    t.onFrame(read("99999-1234567-1"))
    assertEquals(State.Tracking(1), t.onFrame(Result.None))
    assertEquals(State.Tracking(2), t.onFrame(read("99999-1234567-1")))
    t.onFrame(Result.None)
    assertEquals(State.Searching, t.onFrame(Result.None))
    assertEquals(State.Tracking(1), t.onFrame(read("99999-1234567-1")))
  }

  @Test
  fun missAfterStableDoesNotReEmit() {
    val t = IdStabilityTracker(requiredFrames = 2, maxMissFrames = 1)
    t.onFrame(read("99999-1234567-1"))
    assertIs<State.BecameStable>(t.onFrame(read("99999-1234567-1")))
    assertEquals(State.Stable(2), t.onFrame(Result.None))
    assertEquals(State.Stable(3), t.onFrame(read("99999-1234567-1")))
  }

  @Test
  fun ambiguousFrameIsConflict() {
    val t = IdStabilityTracker(requiredFrames = 2)
    t.onFrame(read("99999-1234567-1"))
    assertIs<State.Conflict>(
        t.onFrame(IdCandidateFinder.findInLines(listOf("99999-1234567-1", "99999-7654321-2"))))
    assertIs<State.Conflict>(t.onFrame(read("99999-1234567-1")))
    assertIs<State.BecameStable>(t.onFrame(read("99999-1234567-1")))
  }

  @Test
  fun stateStringsCarryNoDigits() {
    val t = IdStabilityTracker(requiredFrames = 2)
    t.onFrame(read("99999-1234567-1"))
    val s = t.onFrame(read("99999-1234567-1"))
    assertEquals(false, s.toString().contains("99999"))
    assertEquals(false, t.snapshot().toString().contains("99999"))
  }
}
