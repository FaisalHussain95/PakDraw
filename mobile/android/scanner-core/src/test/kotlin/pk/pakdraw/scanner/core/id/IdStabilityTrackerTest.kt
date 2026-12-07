package pk.pakdraw.scanner.core.id

import kotlin.test.Test
import kotlin.test.assertEquals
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
  fun differentIdRestarts() {
    val t = IdStabilityTracker(requiredFrames = 2)
    t.onFrame(read("99999-1234567-1"))
    assertEquals(State.Tracking(1), t.onFrame(read("99999-1234567-2")))
    assertIs<State.BecameStable>(t.onFrame(read("99999-1234567-2")))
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
  fun ambiguousResets() {
    val t = IdStabilityTracker(requiredFrames = 2)
    t.onFrame(read("99999-1234567-1"))
    assertEquals(State.Searching,
        t.onFrame(IdCandidateFinder.findInLines(listOf("99999-1234567-1", "99999-7654321-2"))))
    assertEquals(State.Tracking(1), t.onFrame(read("99999-1234567-1")))
  }
}
