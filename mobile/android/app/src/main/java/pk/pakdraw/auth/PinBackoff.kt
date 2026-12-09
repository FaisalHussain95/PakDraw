package pk.pakdraw.auth

/**
 * The ADR-0004 §8 (M8) backoff, computed only from the persisted failure count and the
 * monotonic time of the last failure. Pure.
 *
 * | Consecutive failures | Wait |
 * |---|---|
 * | 1–4 | none |
 * | 5 | 30 s |
 * | 6 | 1 min |
 * | 7 | 5 min |
 * | 8 | 15 min |
 * | 9 and more | 1 h each |
 *
 * - Time is `SystemClock.elapsedRealtime()`, never the wall clock: a clock change cannot
 *   shorten a wait.
 * - After a reboot (boot count changed), the **full** wait for the current count re-arms from
 *   boot.
 * - Agent PIN: after [AGENT_LOCK_AFTER] failures it is locked until a supervisor sets a new
 *   one (PD-091 AC2). Admin and supervisor PINs have no reset path and stay on the 1 h schedule.
 */
object PinBackoff {
  const val AGENT_LOCK_AFTER = 10

  /** Failures are capped so the persisted integer cannot overflow. */
  const val FAILURES_CAP = 1_000_000

  fun waitMs(failures: Int): Long =
      when {
        failures <= 4 -> 0L
        failures == 5 -> 30_000L
        failures == 6 -> 60_000L
        failures == 7 -> 5 * 60_000L
        failures == 8 -> 15 * 60_000L
        else -> 60 * 60_000L
      }

  fun permanentlyLocked(role: PinRole, failures: Int): Boolean =
      role == PinRole.AGENT && failures >= AGENT_LOCK_AFTER

  /**
   * Milliseconds left before the next try. A new boot is detected by the boot count when both
   * are known, else by the elapsed clock going backwards; it re-arms the full wait from boot.
   */
  fun remainingMs(record: PinRecord, nowElapsedMs: Long, bootCount: Int): Long =
      remainingMs(record.failures, record.lastFailureElapsedMs, record.lastFailureBoot, nowElapsedMs, bootCount)

  /** The same schedule and rules applied to the reuse-check budget (no permanent lock). */
  fun reuseRemainingMs(record: PinRecord, nowElapsedMs: Long, bootCount: Int): Long =
      remainingMs(record.reuseChecks, record.lastReuseElapsedMs, record.lastReuseBoot, nowElapsedMs, bootCount)

  fun remainingMs(count: Int, lastElapsedMs: Long, lastBoot: Int, nowElapsedMs: Long, bootCount: Int): Long {
    val wait = waitMs(count)
    if (wait == 0L) return 0L
    val newBoot =
        if (bootCount >= 0 && lastBoot >= 0) {
          bootCount != lastBoot
        } else {
          nowElapsedMs < lastElapsedMs
        }
    val since = if (newBoot) nowElapsedMs else nowElapsedMs - lastElapsedMs
    return (wait - since.coerceAtLeast(0L)).coerceIn(0L, wait)
  }

  /** Whole seconds, rounded up, for `retryAfterSec`. */
  fun toSeconds(ms: Long): Long = (ms + 999L) / 1000L
}
