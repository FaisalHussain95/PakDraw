package pk.pakdraw.auth

/** PIN roles of ADR-0004 §8 / PD-070 AC1. [wire] is the bridge and DB value. */
enum class PinRole(val wire: String) {
  ADMIN("admin"),
  AGENT("agent"),
  SUPERVISOR("supervisor");

  companion object {
    fun parse(value: String?): PinRole? = entries.firstOrNull { it.wire == value }
  }
}

/** Device mode of an event (ADR-0004 §2): A01 is `admin`, A02–A11 are `agent`. */
enum class DeviceMode(val wire: String) {
  ADMIN("admin"),
  AGENT("agent");

  companion object {
    fun parse(value: String?): DeviceMode? = entries.firstOrNull { it.wire == value }
  }
}

/**
 * Which PINs exist where, which must be set before what, and which must differ
 * (ADR-0004 §7, §8; ADR-0001 A4 §11.1, §11.4). Pure.
 */
object PinPolicy {
  const val PIN_MIN = 4
  const val PIN_MAX = 6

  /** Roles that exist on a device of [mode]: the admin PIN only on the admin device (A01). */
  fun roles(mode: DeviceMode): Set<PinRole> =
      when (mode) {
        DeviceMode.ADMIN -> setOf(PinRole.ADMIN, PinRole.AGENT, PinRole.SUPERVISOR)
        DeviceMode.AGENT -> setOf(PinRole.AGENT, PinRole.SUPERVISOR)
      }

  /**
   * The M3 `pins_pending` state: until these are set, only `setPin` works (A4 §11.1). Agent:
   * agent + supervisor (typed after pairing). Admin: admin + supervisor, both set atomically by
   * `createEvent`, so in practice never pending once the event exists.
   */
  fun requiredForState(mode: DeviceMode): Set<PinRole> =
      when (mode) {
        DeviceMode.ADMIN -> setOf(PinRole.ADMIN, PinRole.SUPERVISOR)
        DeviceMode.AGENT -> setOf(PinRole.AGENT, PinRole.SUPERVISOR)
      }

  /**
   * PINs needed before any registration-path store write (commit, refusal, manual lookup and
   * its reset). On the admin device that adds A01's agent PIN (ADR-0004 §7, D-33): A01
   * registers only under the agent PIN.
   */
  fun requiredForRegistration(mode: DeviceMode): Set<PinRole> =
      when (mode) {
        DeviceMode.ADMIN -> setOf(PinRole.ADMIN, PinRole.SUPERVISOR, PinRole.AGENT)
        DeviceMode.AGENT -> setOf(PinRole.AGENT, PinRole.SUPERVISOR)
      }

  /**
   * Roles whose PIN [role]'s new PIN must differ from (`E_PIN_REUSED`; ADR-0001 §11.9 item 7):
   * supervisor ≠ admin and agent ≠ admin on A01 (L13), and agent ≠ supervisor on every device,
   * so the supervisor PIN keeps gating what one agent alone may not do. Symmetric.
   */
  fun mustDiffer(mode: DeviceMode, role: PinRole): List<PinRole> =
      when (mode) {
        DeviceMode.AGENT ->
            when (role) {
              PinRole.AGENT -> listOf(PinRole.SUPERVISOR)
              PinRole.SUPERVISOR -> listOf(PinRole.AGENT)
              PinRole.ADMIN -> emptyList()
            }
        DeviceMode.ADMIN ->
            when (role) {
              PinRole.ADMIN -> listOf(PinRole.SUPERVISOR, PinRole.AGENT)
              PinRole.SUPERVISOR -> listOf(PinRole.ADMIN, PinRole.AGENT)
              PinRole.AGENT -> listOf(PinRole.ADMIN, PinRole.SUPERVISOR)
            }
      }
}

/** PIN text → ASCII digit bytes. Never builds another String from the PIN. */
internal object PinFormat {
  /**
   * The PIN as ASCII digit bytes if it is 4–6 ASCII digits, else null. The caller zeroes the
   * result. Arabic-Indic or other digits are refused: the keypad sends ASCII only.
   */
  fun digits(pin: String?): ByteArray? {
    if (pin == null || pin.length < PinPolicy.PIN_MIN || pin.length > PinPolicy.PIN_MAX) return null
    val out = ByteArray(pin.length)
    for (i in pin.indices) {
      val c = pin[i]
      if (c < '0' || c > '9') {
        out.fill(0)
        return null
      }
      out[i] = c.code.toByte()
    }
    return out
  }
}
