package pk.pakdraw.refs

/**
 * Reference provenance (ADR-0005 §7, M6): `PakStore.findByRef` and `commitRegistration`
 * accept a ref only if native issued it recently (through `onIdStable` or `hmacReference`)
 * for the same event. JS cannot then probe made-up references against the registry.
 *
 * In memory only. Cleared on background and on event change.
 */
interface IssuedRefs {
  /** Records that native just issued [ref] for [eventId]. Another event clears the set. */
  fun issue(eventId: String, ref: Ref)

  /** True if [ref] was issued for [eventId] within the time-to-live. */
  fun wasIssued(eventId: String, ref: Ref): Boolean

  /** Forgets everything (app background, event change, lock). */
  fun clear()
}

/**
 * At most [capacity] entries (oldest dropped first), each valid for [ttlMs] on the
 * monotonic clock [nowMs]. Thread-safe: the scanner issues on its executor, the store reads
 * on its own.
 */
class BoundedIssuedRefs(
    private val capacity: Int = CAPACITY,
    private val ttlMs: Long = TTL_MS,
    private val nowMs: () -> Long = { System.nanoTime() / 1_000_000L },
) : IssuedRefs {

  private val issuedAt = LinkedHashMap<Ref, Long>()
  private var eventId: String? = null

  @Synchronized
  override fun issue(eventId: String, ref: Ref) {
    if (this.eventId != eventId) {
      issuedAt.clear()
      this.eventId = eventId
    }
    issuedAt.remove(ref)
    issuedAt[ref] = nowMs()
    while (issuedAt.size > capacity) {
      issuedAt.remove(issuedAt.keys.first())
    }
  }

  @Synchronized
  override fun wasIssued(eventId: String, ref: Ref): Boolean {
    if (this.eventId != eventId) return false
    val at = issuedAt[ref] ?: return false
    if (nowMs() - at > ttlMs) {
      issuedAt.remove(ref)
      return false
    }
    return true
  }

  @Synchronized
  override fun clear() {
    issuedAt.clear()
    eventId = null
  }

  companion object {
    const val CAPACITY = 64
    const val TTL_MS = 10L * 60L * 1000L
  }
}
