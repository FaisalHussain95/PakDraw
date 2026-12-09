package pk.pakdraw.auth

/**
 * One role's row of the native-only `auth_pin` table (ADR-0005 §6, ADR-0004 §8): random
 * 16-byte salt, the 32-byte verifier `HMAC-SHA256(K_pin, "PDPIN1" ‖ eventId ‖ role ‖ salt ‖ pin)`,
 * and two independent persisted budgets, each a count plus the monotonic time and boot of its
 * last charge:
 * - the **login** budget ([failures]): wrong `verifyPin` guesses;
 * - the **reuse-check** budget ([reuseChecks]): comparisons of another role's new PIN against
 *   this verifier during `setPin` (ADR-0001 §11.9 item 3). PIN changes never touch the login
 *   budget, and the reuse budget never leads to the agent's permanent lock.
 * A successful `verifyPin` of this role resets both. Never the PIN. Never crosses the bridge
 * (A4 §11.6). [toString] is redacted.
 */
class PinRecord(
    val salt: ByteArray,
    val verifier: ByteArray,
    val failures: Int,
    val lastFailureElapsedMs: Long,
    val lastFailureBoot: Int,
    val reuseChecks: Int = 0,
    val lastReuseElapsedMs: Long = 0L,
    val lastReuseBoot: Int = -1,
) {
  /** One more login failure at [nowElapsedMs] in boot [bootCount]. */
  fun failed(nowElapsedMs: Long, bootCount: Int): PinRecord =
      PinRecord(
          salt, verifier, (failures + 1).coerceAtMost(PinBackoff.FAILURES_CAP), nowElapsedMs, bootCount,
          reuseChecks, lastReuseElapsedMs, lastReuseBoot,
      )

  /** One more reuse comparison against this PIN at [nowElapsedMs] in boot [bootCount]. */
  fun reuseCharged(nowElapsedMs: Long, bootCount: Int): PinRecord =
      PinRecord(
          salt, verifier, failures, lastFailureElapsedMs, lastFailureBoot,
          (reuseChecks + 1).coerceAtMost(PinBackoff.FAILURES_CAP), nowElapsedMs, bootCount,
      )

  /** A success resets both budgets (ADR-0004 §8; ADR-0001 §11.9 item 3). */
  fun cleared(): PinRecord =
      PinRecord(salt, verifier, 0, lastFailureElapsedMs, lastFailureBoot, 0, lastReuseElapsedMs, lastReuseBoot)

  override fun toString(): String = "PinRecord(redacted)"

  companion object {
    const val SALT_BYTES = 16
    const val VERIFIER_BYTES = 32
  }
}

/** The event as PakAuth needs it: id (validated), device mode, and whether it is writable. */
data class PinEvent(val eventId: String, val mode: DeviceMode, val active: Boolean)

/** Audit entries PakAuth writes (ADR-0005 §6 `audit`): reason code, role, count. Never a value. */
enum class PinAudit(val reason: String) {
  /** The agent PIN reached [PinBackoff.AGENT_LOCK_AFTER] failures. */
  LOCKED("locked_agent_pin"),

  /** A supervisor window set a new agent PIN (PD-091 AC2). */
  RESET("reset_agent_pin"),
}

/**
 * Persistence seam for PIN verifiers and counters. Implemented by `pk.pakdraw.store` inside the
 * per-event encrypted DB, so crypto-shredding the event erases them, and run only on the single
 * PakStore executor. Implementations check the screen-lock guard (H1) and the event id against
 * the device index, and fail with closed codes only.
 */
interface PinStore {
  /** Validates [eventId] (malformed → E_INVALID_ARGUMENT, unknown/purged → E_EVENT_NOT_FOUND). */
  fun pinEvent(eventId: String?): PinEvent

  fun readPins(eventId: String): Map<PinRole, PinRecord>

  /** Upserts [records] and the optional audit entry in one transaction. */
  fun writePins(eventId: String, records: Map<PinRole, PinRecord>, audit: Pair<PinAudit, PinRole>? = null)
}
