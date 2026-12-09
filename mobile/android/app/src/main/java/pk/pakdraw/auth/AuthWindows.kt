package pk.pakdraw.auth

/**
 * Monotonic time and boot identity for backoff and windows (ADR-0004 §8). Injectable for tests.
 */
interface AuthClock {
  /** `SystemClock.elapsedRealtime()`: monotonic since boot, unaffected by clock changes. */
  fun elapsedMs(): Long

  /** `Settings.Global.BOOT_COUNT`, or -1 when unavailable. */
  fun bootCount(): Int
}

/**
 * Native authorization windows (ADR-0001 A4 §11.1; PD-070 AC8): opened by a successful
 * `verifyPin` for one role, valid [validityMs] (30 s), consumed by exactly one privileged call.
 * JS never holds a token: the window lives only here.
 *
 * At most **one** window is open at a time: a new successful verification replaces any other,
 * and [closeAll] (`lockSession`, app background) drops it and bumps a generation, so a
 * `verifyPin` that was already queued cannot open a window after it (review L1). Thread-safe
 * (closed from the UI thread on background and again on the store thread, consumed there).
 */
class AuthWindows(
    private val clock: AuthClock,
    private val validityMs: Long = VALIDITY_MS,
    hostActive: Boolean = true,
) {

  /**
   * Whether the host activity is resumed (security recheck): [open] refuses while it is
   * paused, so a `verifyPin` that JS starts after backgrounding cannot open a window. Driven by
   * the modules' lifecycle callbacks; production starts `false` until the first resume (React
   * Native calls `onHostResume` at once when a listener is added to a resumed host).
   */
  private var hostActive = hostActive

  private var eventId: String? = null
  private var role: PinRole? = null
  private var openedAt = 0L
  private var generation = 0L

  /** Bumped by every [closeAll]; a verify started before it must not open a window (L1). */
  @Synchronized fun generation(): Long = generation

  /**
   * Opens [role]'s window for [eventId], replacing any other, unless [expectedGeneration] is
   * given and a [closeAll] happened since it was read. Returns whether a window was opened.
   */
  @Synchronized
  fun open(eventId: String, role: PinRole, expectedGeneration: Long? = null): Boolean {
    if (!hostActive) return false
    if (expectedGeneration != null && expectedGeneration != generation) return false
    this.eventId = eventId
    this.role = role
    openedAt = clock.elapsedMs()
    return true
  }

  /** True if [role]'s window for [eventId] is open and not expired. Does not consume it. */
  @Synchronized
  fun isOpen(eventId: String, role: PinRole): Boolean {
    if (this.eventId == null) return false
    val age = clock.elapsedMs() - openedAt
    if (age < 0 || age >= validityMs) {
      clear()
      return false
    }
    return this.eventId == eventId && this.role == role
  }

  /** Consumes [role]'s window for [eventId]: true once, then false (single call). */
  @Synchronized
  fun consume(eventId: String, role: PinRole): Boolean {
    if (!isOpen(eventId, role)) return false
    clear()
    return true
  }

  /** Host resumed: windows may open again (none is reopened). */
  @Synchronized
  fun onHostResumed() {
    hostActive = true
  }

  /** Host paused: no window may open, and the open one is dropped ([closeAll]). */
  @Synchronized
  fun onHostPaused() {
    hostActive = false
    closeAll()
  }

  /** `lockSession`, app background: drops the window and invalidates verifies in flight. */
  @Synchronized
  fun closeAll() {
    clear()
    generation++
  }

  private fun clear() {
    eventId = null
    role = null
    openedAt = 0L
  }

  companion object {
    const val VALIDITY_MS = 30_000L
  }
}
