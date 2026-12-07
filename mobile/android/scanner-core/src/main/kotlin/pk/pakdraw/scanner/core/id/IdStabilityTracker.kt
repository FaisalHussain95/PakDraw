package pk.pakdraw.scanner.core.id

/**
 * Stability of the ID across analysis frames (PLAN §3: the same 13-digit ID read on consecutive
 * frames triggers capture even with an imperfect contour; consumed by PD-034).
 *
 * PD-026: built on [IdConsensus] with the [IdSource.FRONT] window.
 * - The ID becomes stable only after [requiredFrames] (≥ 2) agreeing reads with no other ID in the
 *   window. A single read never triggers anything.
 * - A different ID or an ambiguous frame inside the window gives [State.Conflict] (field
 *   `uncertain`) until [requiredFrames] newer agreeing reads have pushed it out. No automatic
 *   choice between the two.
 * - Up to [maxMissFrames] consecutive frames with no ID are tolerated (OCR drop-outs); more and
 *   the consensus is reset (card gone).
 * - [State.BecameStable] is emitted once per stable period.
 *
 * Not thread-safe: call from the single analysis executor.
 */
class IdStabilityTracker(
    val requiredFrames: Int = DEFAULT_REQUIRED_FRAMES,
    val maxMissFrames: Int = DEFAULT_MAX_MISS_FRAMES,
) {
  init {
    require(requiredFrames >= 2) { "PD-026: an ID is never stable from a single read" }
    require(maxMissFrames >= 0)
  }

  sealed interface State {
    data object Searching : State

    /** `pending`: [frames] consecutive agreeing reads so far, fewer than required. */
    data class Tracking(val frames: Int) : State

    /** `uncertain`: two different IDs (or an ambiguous frame) in the window. No value. */
    data class Conflict(val agreeingReads: Int) : State

    /** Emitted exactly once, on the frame where the ID becomes stable. */
    class BecameStable(val id: String, val frames: Int) : State {
      override fun toString(): String = "BecameStable(frames=$frames)"
    }

    data class Stable(val frames: Int) : State
  }

  private val consensus = IdConsensus(requiredFrames, window = requiredFrames)
  private val lastId = CharArray(13)
  private var run = 0
  private var misses = 0
  private var emitted = false
  private var last: State = State.Searching

  /** PD-026 snapshot of the front window (status, agreeing reads, sources). No digits. */
  fun snapshot(): IdConsensus.Snapshot = consensus.snapshot()

  fun onFrame(result: IdCandidateFinder.Result): State {
    if (result == IdCandidateFinder.Result.None) return onMiss()
    misses = 0
    trackRun(result)
    val snap = consensus.onRead(IdSource.FRONT, result)
    last =
        when (snap.status) {
          IdStatus.PROPOSED,
          IdStatus.CONFIRMED ->
              if (!emitted) {
                emitted = true
                State.BecameStable(consensus.value()!!, run)
              } else {
                State.Stable(run)
              }
          IdStatus.UNCERTAIN -> {
            emitted = false
            State.Conflict(snap.agreeingReads)
          }
          IdStatus.PENDING -> {
            emitted = false
            State.Tracking(run)
          }
          IdStatus.MISSING -> State.Searching
        }
    return last
  }

  /** Consecutive reads of the same ID, uncapped (the window caps at N). */
  private fun trackRun(result: IdCandidateFinder.Result) {
    if (result !is IdCandidateFinder.Result.Found) {
      run = 0
      lastId.fill('0')
      return
    }
    val id = result.id
    var same = run > 0
    var n = 0
    for (c in id) {
      if (c !in '0'..'9') continue
      if (lastId[n] != c) same = false
      lastId[n++] = c
    }
    run = if (same) run + 1 else 1
  }

  private fun onMiss(): State {
    if (last == State.Searching) return State.Searching
    misses++
    if (misses > maxMissFrames) {
      reset()
      return State.Searching
    }
    // Repeat the current state without re-emitting the stable transition.
    if (last is State.BecameStable) last = State.Stable(run)
    return last
  }

  fun reset() {
    consensus.reset()
    lastId.fill('0')
    run = 0
    misses = 0
    emitted = false
    last = State.Searching
  }

  companion object {
    /** = [IdConsensus.DEFAULT_REQUIRED_READS]; rationale there. */
    const val DEFAULT_REQUIRED_FRAMES = IdConsensus.DEFAULT_REQUIRED_READS
    const val DEFAULT_MAX_MISS_FRAMES = 1
  }
}
