package pk.pakdraw.auth

import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/** Injected monotonic clock: [elapsed] since boot, [boot] count. */
class FakeClock(var elapsed: Long = 1_000_000L, var boot: Int = 7) : AuthClock {
  override fun elapsedMs(): Long = elapsed

  override fun bootCount(): Int = boot
}

/**
 * In-memory [PinStore] standing in for the event DB. It survives a "force-stop": a new
 * [PakAuth] built over the same instance sees the same rows, as after a process restart.
 */
class FakePinStore : PinStore {
  class Event(val mode: DeviceMode, var active: Boolean = true)

  val events = HashMap<String, Event>()
  val pins = HashMap<String, HashMap<PinRole, PinRecord>>()
  val audits = ArrayList<Pair<PinAudit, PinRole>>()
  var writes = 0

  fun add(eventId: String, mode: DeviceMode) {
    events[eventId] = Event(mode)
    pins[eventId] = HashMap()
  }

  override fun pinEvent(eventId: String?): PinEvent {
    if (eventId == null || eventId.length != 22) authFail(AuthCode.E_INVALID_ARGUMENT)
    val e = events[eventId] ?: throw IllegalStateException("E_EVENT_NOT_FOUND")
    return PinEvent(eventId, e.mode, e.active)
  }

  override fun readPins(eventId: String): Map<PinRole, PinRecord> = HashMap(pins.getValue(eventId))

  override fun writePins(eventId: String, records: Map<PinRole, PinRecord>, audit: Pair<PinAudit, PinRole>?) {
    writes++
    pins.getValue(eventId).putAll(records)
    if (audit != null) audits.add(audit)
  }
}

/** JDK HMAC-SHA256 under a fixed fictitious per-event key, same message layout as Keystore. */
class FakePinMac : PinMac {
  val keys = HashSet<String>()
  var failNext = false

  override fun ensureKey(eventId: String) {
    keys.add(eventId)
  }

  override fun verifier(eventId: String, role: PinRole, salt: ByteArray, pin: ByteArray): ByteArray {
    if (failNext) {
      failNext = false
      throw IllegalStateException("simulated process death")
    }
    check(eventId in keys) { "no K_pin" }
    val mac = Mac.getInstance("HmacSHA256")
    mac.init(SecretKeySpec(("fictitious-k-pin-" + eventId).toByteArray(), "HmacSHA256"))
    PinMac.feed(eventId, role, salt, pin) { mac.update(it) }
    return mac.doFinal()
  }
}
