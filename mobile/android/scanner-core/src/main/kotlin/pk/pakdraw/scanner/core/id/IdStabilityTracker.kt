package pk.pakdraw.scanner.core.id

/**
 * Stability of the ID across analysis frames (PLAN §3: the same 13-digit ID read on consecutive
 * frames triggers capture even with an imperfect contour; consumed by PD-034).
 *
 * - [requiredFrames] identical reads make the ID stable. Stability is reported once per ID.
 * - Up to [maxMissFrames] consecutive frames with no ID are tolerated (OCR drop-outs).
 * - A different ID or an ambiguous frame restarts the count.
 *
 * Not thread-safe: call from the single analysis executor. No allocation per frame apart from the
 * returned state objects for the stable transition.
 */
class IdStabilityTracker(
    val requiredFrames: Int = DEFAULT_REQUIRED_FRAMES,
    val maxMissFrames: Int = DEFAULT_MAX_MISS_FRAMES,
) {
  init {
    require(requiredFrames >= 1)
    require(maxMissFrames >= 0)
  }

  sealed interface State {
    data object Searching : State

    data class Tracking(val frames: Int) : State

    /** Emitted exactly once, on the frame where the ID becomes stable. */
    class BecameStable(val id: String, val frames: Int) : State {
      override fun toString(): String = "BecameStable(frames=$frames)"
    }

    data class Stable(val frames: Int) : State
  }

  private var current: String? = null
  private var count = 0
  private var misses = 0
  private var emitted = false

  fun onFrame(result: IdCandidateFinder.Result): State =
      when (result) {
        is IdCandidateFinder.Result.Found -> onId(result.id)
        is IdCandidateFinder.Result.Ambiguous -> {
          reset()
          State.Searching
        }
        IdCandidateFinder.Result.None -> onMiss()
      }

  private fun onId(id: String): State {
    misses = 0
    if (id != current) {
      current = id
      count = 1
      emitted = false
    } else {
      count++
    }
    if (count >= requiredFrames) {
      if (!emitted) {
        emitted = true
        return State.BecameStable(id, count)
      }
      return State.Stable(count)
    }
    return State.Tracking(count)
  }

  private fun onMiss(): State {
    if (current == null) return State.Searching
    misses++
    if (misses > maxMissFrames) {
      reset()
      return State.Searching
    }
    return if (emitted) State.Stable(count) else State.Tracking(count)
  }

  fun reset() {
    current = null
    count = 0
    misses = 0
    emitted = false
  }

  companion object {
    const val DEFAULT_REQUIRED_FRAMES = 3
    const val DEFAULT_MAX_MISS_FRAMES = 1
  }
}
