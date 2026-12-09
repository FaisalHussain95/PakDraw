package pk.pakdraw.auth

import java.security.MessageDigest
import java.security.SecureRandom

/**
 * PakAuth (ADR-0001 A4 §11.4, ADR-0004 §8; PD-070, PD-063): PIN verifiers, backoff and the
 * native authorization windows.
 *
 * NOT thread-safe by design: every call runs on the single PakStore executor (the same one
 * that owns the event DB holding `auth_pin`). [windows] is thread-safe so background can close
 * it from the UI thread.
 *
 * PINs: JS → native only (A4 §11.6). A PIN is turned into ASCII digit bytes at once, zeroed in
 * `finally`, and never stored, returned, logged or put in an exception. The JNI `String` copy
 * is the accepted residual risk of ADR-0001 §4.5. Failures are [AuthException]s (or the
 * store's closed codes) only.
 */
class PakAuth(
    private val store: PinStore,
    private val mac: PinMac,
    private val clock: AuthClock,
    val windows: AuthWindows,
    private val random: SecureRandom = SecureRandom(),
) {

  /** `verifyPin` result: the only PIN-state data that crosses the bridge (A4 §11.6). */
  data class VerifyResult(val ok: Boolean, val locked: Boolean, val retryAfterSec: Long)

  // ------------------------------------------------------------------ A4 §11.4 methods

  /**
   * Sets [role]'s PIN (ADR-0001 A4 §11.4, §11.9). Rules, in order:
   * 1. role exists on this device (admin PIN only on A01), event active, else E_INVALID_ARGUMENT;
   * 2. 4–6 ASCII digits, else E_PIN_FORMAT (D-39);
   * 3. authorization, else E_AUTH_REQUIRED ([authorizer]): the first admin and supervisor PINs
   *    on A01 come only from `createEvent` ([setInitialAdminPins]); the first A01 agent PIN
   *    needs an `admin` or `supervisor` window (§11.9 item 2, B1); on an agent device the first
   *    agent and supervisor PINs need none (in-person `pins_pending` step, D-37); an existing
   *    PIN needs its own window, or a `supervisor` window for the agent PIN only (PD-091 AC2).
   *    Nothing ever resets the admin PIN (M3). The window is consumed here, before any
   *    comparison, so `E_PIN_REUSED` and `E_PIN_LOCKED` spend it too (L2);
   * 4. differs from the PINs of [PinPolicy.mustDiffer], else E_PIN_REUSED ([compareCharged]);
   * 5. the new salt + verifier are written with a zero count.
   */
  fun setPin(eventId: String?, role: String?, pin: String?) {
    val event = store.pinEvent(eventId)
    val r = applicableRole(event, role)
    if (!event.active) authFail(AuthCode.E_INVALID_ARGUMENT)
    val digits = PinFormat.digits(pin) ?: authFail(AuthCode.E_PIN_FORMAT)
    try {
      val pins = store.readPins(event.eventId)
      val existing = pins[r]
      val authorizedBy = authorizer(event, r, existing != null)
      if (authorizedBy != null && !windows.consume(event.eventId, authorizedBy)) {
        authFail(AuthCode.E_AUTH_REQUIRED)
      }
      val targets = PinPolicy.mustDiffer(event.mode, r).mapNotNull { o -> pins[o]?.let { o to it } }
      if (compareCharged(event.eventId, targets, digits)) authFail(AuthCode.E_PIN_REUSED)
      val audit =
          if (existing != null && authorizedBy == PinRole.SUPERVISOR && r == PinRole.AGENT) PinAudit.RESET to r else null
      store.writePins(event.eventId, mapOf(r to newRecord(event.eventId, r, digits)), audit)
    } finally {
      digits.fill(0)
    }
  }

  /** The role whose open window authorizes this set (null: none needed), or E_AUTH_REQUIRED. */
  private fun authorizer(event: PinEvent, role: PinRole, exists: Boolean): PinRole? {
    val id = event.eventId
    if (!exists) {
      return when {
        event.mode == DeviceMode.AGENT -> null
        role == PinRole.AGENT && windows.isOpen(id, PinRole.ADMIN) -> PinRole.ADMIN
        role == PinRole.AGENT && windows.isOpen(id, PinRole.SUPERVISOR) -> PinRole.SUPERVISOR
        else -> authFail(AuthCode.E_AUTH_REQUIRED) // A01 admin/supervisor: createEvent only
      }
    }
    return when {
      windows.isOpen(id, role) -> role
      role == PinRole.AGENT && windows.isOpen(id, PinRole.SUPERVISOR) -> PinRole.SUPERVISOR
      else -> authFail(AuthCode.E_AUTH_REQUIRED)
    }
  }

  /**
   * Verifies [role]'s PIN. Never rejects on a wrong PIN: resolves `ok: false` with `locked` and
   * `retryAfterSec`. While a wait is in force (or the agent PIN is locked) nothing is compared
   * and nothing is counted. The failure is written **before** the comparison (pessimistic), so
   * killing the process at any point cannot skip one; a success then resets the count and
   * opens [role]'s window. `locked: true, retryAfterSec: 0` means the agent PIN is locked until
   * a supervisor sets a new one.
   *
   * [windowGeneration] is [AuthWindows.generation] read when the call was made (on the JS
   * thread): if the app went to the background or `lockSession` ran since, a success opens no
   * window (review L1: a verify queued before background must not open one after it).
   */
  fun verifyPin(eventId: String?, role: String?, pin: String?, windowGeneration: Long? = null): VerifyResult {
    val event = store.pinEvent(eventId)
    val r = applicableRole(event, role)
    val pins = store.readPins(event.eventId)
    if (!pins.keys.containsAll(PinPolicy.requiredForState(event.mode))) authFail(AuthCode.E_PINS_PENDING)
    val rec = pins[r] ?: authFail(AuthCode.E_PINS_PENDING)
    stateOf(r, rec)?.let { return it }

    val digits = PinFormat.digits(pin)
    try {
      val counted = rec.failed(clock.elapsedMs(), clock.bootCount())
      store.writePins(event.eventId, mapOf(r to counted))
      val ok = digits != null && matches(event.eventId, r, rec, digits)
      if (ok) {
        store.writePins(event.eventId, mapOf(r to rec.cleared()))
        windows.open(event.eventId, r, windowGeneration)
        return VerifyResult(ok = true, locked = false, retryAfterSec = 0)
      }
      if (PinBackoff.permanentlyLocked(r, counted.failures)) {
        store.writePins(event.eventId, mapOf(r to counted), PinAudit.LOCKED to r)
        return VerifyResult(ok = false, locked = true, retryAfterSec = 0)
      }
      val wait = PinBackoff.waitMs(counted.failures)
      return VerifyResult(ok = false, locked = wait > 0, retryAfterSec = PinBackoff.toSeconds(wait))
    } finally {
      digits?.fill(0)
    }
  }

  /** Closes every open window (A4 §11.4; background, inactivity, PD-063), then checks the event. */
  fun lockSession(eventId: String?) {
    windows.closeAll()
    store.pinEvent(eventId)
  }

  // ------------------------------------------------------------------ native API (PakStore, PakEvent)

  /**
   * Consumes [role]'s window for one privileged call (A4 §11.1), after the `pins_pending`
   * check (M3). E_PINS_PENDING or E_AUTH_REQUIRED otherwise.
   */
  fun requireWindow(eventId: String, role: PinRole) {
    if (pinsPending(eventId)) authFail(AuthCode.E_PINS_PENDING)
    if (!windows.consume(eventId, role)) authFail(AuthCode.E_AUTH_REQUIRED)
  }

  /** The M3 `pins_pending` state of [eventId] ([PinPolicy.requiredForState]). */
  fun pinsPending(eventId: String): Boolean {
    val event = store.pinEvent(eventId)
    return !store.readPins(event.eventId).keys.containsAll(PinPolicy.requiredForState(event.mode))
  }

  /**
   * For `PakEvent.createEvent` (step 5), on the admin device only: the first admin and
   * supervisor PINs, both or neither (one transaction), refused if an admin PIN already exists
   * (nothing resets it, M3). Same format and reuse rules as [setPin].
   */
  fun setInitialAdminPins(eventId: String, adminPin: String?, supervisorPin: String?) {
    val event = store.pinEvent(eventId)
    if (event.mode != DeviceMode.ADMIN || !event.active) authFail(AuthCode.E_INVALID_ARGUMENT)
    val admin = PinFormat.digits(adminPin) ?: authFail(AuthCode.E_PIN_FORMAT)
    val supervisor = PinFormat.digits(supervisorPin)
    try {
      if (supervisor == null) authFail(AuthCode.E_PIN_FORMAT)
      if (MessageDigest.isEqual(admin, supervisor)) authFail(AuthCode.E_PIN_REUSED)
      val pins = store.readPins(event.eventId)
      if (pins.containsKey(PinRole.ADMIN) || pins.containsKey(PinRole.SUPERVISOR)) {
        authFail(AuthCode.E_AUTH_REQUIRED)
      }
      store.writePins(
          event.eventId,
          mapOf(
              PinRole.ADMIN to newRecord(event.eventId, PinRole.ADMIN, admin),
              PinRole.SUPERVISOR to newRecord(event.eventId, PinRole.SUPERVISOR, supervisor),
          ),
      )
    } finally {
      admin.fill(0)
      supervisor?.fill(0)
    }
  }

  // ------------------------------------------------------------------ internals

  private fun applicableRole(event: PinEvent, role: String?): PinRole {
    val r = PinRole.parse(role) ?: authFail(AuthCode.E_INVALID_ARGUMENT)
    if (r !in PinPolicy.roles(event.mode)) authFail(AuthCode.E_INVALID_ARGUMENT)
    return r
  }

  /** The locked result while a wait is in force or the agent PIN is locked, else null. */
  private fun stateOf(role: PinRole, rec: PinRecord): VerifyResult? {
    if (PinBackoff.permanentlyLocked(role, rec.failures)) return VerifyResult(false, true, 0)
    val remaining = PinBackoff.remainingMs(rec, clock.elapsedMs(), clock.bootCount())
    return if (remaining > 0) VerifyResult(false, true, PinBackoff.toSeconds(remaining)) else null
  }

  /**
   * The reuse comparisons of one `setPin` (ADR-0001 §11.9 item 3, 2026-12-09 decision on M2).
   * Each comparison against role X is charged to X's **reuse-check budget**, separate from its
   * login budget, so `E_PIN_REUSED` never tests a PIN faster than `verifyPin` would, while PIN
   * changes never touch any login counter:
   * - if any target's reuse budget has a wait in force, nothing is charged or compared and the
   *   call fails with E_PIN_LOCKED (the window is already spent, L2);
   * - every charge (match or not) is written, in one transaction, **before** any comparison, so a
   *   kill at any point leaves them counted;
   * - the budget follows the login schedule but has no permanent lock; X's own successful
   *   `verifyPin` resets it.
   * A permanently locked agent PIN is not compared (it can only be replaced, and the
   * replacement is checked then). Returns true on the first match.
   */
  private fun compareCharged(eventId: String, targets: List<Pair<PinRole, PinRecord>>, digits: ByteArray): Boolean {
    val now = clock.elapsedMs()
    val boot = clock.bootCount()
    val live = targets.filterNot { (role, rec) -> PinBackoff.permanentlyLocked(role, rec.failures) }
    if (live.isEmpty()) return false
    if (live.any { (_, rec) -> PinBackoff.reuseRemainingMs(rec, now, boot) > 0 }) authFail(AuthCode.E_PIN_LOCKED)
    store.writePins(eventId, live.associate { (role, rec) -> role to rec.reuseCharged(now, boot) })
    return live.any { (role, rec) -> matches(eventId, role, rec, digits) }
  }

  private fun matches(eventId: String, role: PinRole, rec: PinRecord, digits: ByteArray): Boolean {
    val candidate = mac.verifier(eventId, role, rec.salt, digits)
    return try {
      MessageDigest.isEqual(candidate, rec.verifier)
    } finally {
      candidate.fill(0)
    }
  }

  private fun newRecord(eventId: String, role: PinRole, digits: ByteArray): PinRecord {
    mac.ensureKey(eventId)
    val salt = ByteArray(PinRecord.SALT_BYTES).also { random.nextBytes(it) }
    val verifier = mac.verifier(eventId, role, salt, digits)
    if (verifier.size != PinRecord.VERIFIER_BYTES) authFail(AuthCode.E_KEYSTORE)
    return PinRecord(salt, verifier, failures = 0, lastFailureElapsedMs = 0L, lastFailureBoot = clock.bootCount())
  }
}
