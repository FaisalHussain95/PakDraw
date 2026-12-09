package pk.pakdraw.store

import java.text.Normalizer

/**
 * ADR-0005 §7 column-shape validation, run in Kotlin before every write and mirrored by SQL
 * `CHECK` constraints in [StoreSchema]. Pure (JVM-testable). Failures are a [StoreCode] only.
 */
internal object StoreValidation {

  const val EVENT_ID_LENGTH = 22
  const val EVENT_NAME_MAX = 60
  const val SUPERVISOR_CONTACT_MAX = 40
  const val BIRTH_YEAR_MIN = 1900
  const val MIN_AGE_MIN = 1
  const val MIN_AGE_MAX = 120
  const val EVENT_CAP = 1

  /** Agent and admin device codes (ADR-0004 §7): A01 admin, A02–A11 agents. */
  val DEVICE_CODES: List<String> = (1..11).map { String.format(java.util.Locale.ROOT, "A%02d", it) }

  val MODES = listOf("admin", "agent")
  val INDEX_STATES = listOf("creating", "joining", "active", "closed", "purged")
  val DISPLAYS = listOf("ticket", "ticket_name")
  val DECISIONS = listOf("accepted", "voided")
  val OP_KINDS = listOf("register", "refuse")

  /**
   * Refusal reasons (PD-020 AC11 closed list, app-level refusals of `mobile/src/flow/flowLog.js`
   * plus the duplicate verdict). Adding one needs the same change in the JS closed list.
   */
  val REFUSAL_REASONS =
      listOf(
          "under_majority_age",
          "card_expired",
          "ticket_limit_reached",
          "photo_mismatch",
          "duplicate",
      )

  /**
   * Audit reasons of schema version 1, frozen: the V1 migration's CHECK is built from this list
   * and must never change. New reasons go in [AUDIT_REASONS] with a migration that rebuilds the
   * table (see StoreSchema V2).
   */
  val AUDIT_REASONS_V1 =
      listOf(
          "event_created",
          "lookup_locked",
          "lookup_reset",
          "pair_code_mismatch",
          "pair_abandoned",
          "pair_unconfirmed",
          "final_receipt",
          "finished",
      )

  /**
   * Audit reasons (ADR-0005 §6). Never a value, never the event name or date. V2 adds the PIN
   * reasons (PD-070 AC5, PD-091 AC2): `locked_agent_pin` (agent PIN locked after 10 failures)
   * and `reset_agent_pin` (a supervisor window set a new agent PIN). Named so the schema never
   * contains `pin_` (the schema allowlist test bans it as a column-name prefix).
   */
  val AUDIT_REASONS = AUDIT_REASONS_V1 + listOf("locked_agent_pin", "reset_agent_pin")
  val AUDIT_ROLES = listOf("admin", "agent", "supervisor")

  private val BASE64URL = Regex("^[A-Za-z0-9_-]+$")
  private const val ALPHABET =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
  private val TICKET = Regex("^[A-Z0-9-]{1,16}$")
  private val FINGERPRINT = Regex("^[0-9A-Z]{4}( [0-9A-Z]{4}){3}$")

  /** 16 random bytes in base64url: 22 chars, the last one with its 4 low bits zero. */
  fun isEventId(value: String?): Boolean =
      value != null &&
          value.length == EVENT_ID_LENGTH &&
          BASE64URL.matches(value) &&
          ALPHABET.indexOf(value[EVENT_ID_LENGTH - 1]) and 0xF == 0

  fun requireEventId(value: String?): String =
      if (isEventId(value)) value!! else fail(StoreCode.E_INVALID_ARGUMENT)

  fun isDeviceCode(value: String?): Boolean = value != null && value in DEVICE_CODES

  /** Integer birth year, 1900 ≤ y ≤ [currentYear]. Never a full date. */
  fun requireBirthYear(value: Double?, currentYear: Int): Int {
    if (value == null || value.isNaN() || value.isInfinite() || value != Math.floor(value)) {
      fail(StoreCode.E_STORE_INVALID_VALUE)
    }
    val y = value.toInt()
    if (y < BIRTH_YEAR_MIN || y > currentYear) fail(StoreCode.E_STORE_INVALID_VALUE)
    return y
  }

  /**
   * `^[A-Z0-9-]{1,16}$` until OQ-13, no run of 13 or more digits once dashes are removed, and
   * no ID shape (M6). Non-ASCII digits and dash variants never pass the first rule.
   */
  fun isTicket(value: String?): Boolean {
    if (value == null || !TICKET.matches(value)) return false
    if (Regex("\\d{13,}").containsMatchIn(value.replace("-", ""))) return false
    return FreeTextPii.findKind(value) != FreeTextPii.Kind.ID
  }

  fun isFingerprint(value: String?): Boolean = value == null || FINGERPRINT.matches(value)

  /**
   * Free text (event name, supervisor contact): NFC, trimmed, 1..[max] code points, no
   * control, bidi-control or invisible characters (same rule as the domain's
   * `validateEventConfig`), and no PD-020 pattern hit. Returns the NFC value to store.
   * Empty or null is allowed only when [required] is false (returns null).
   */
  fun requireFreeText(value: String?, max: Int, required: Boolean): String? {
    if (value == null) {
      return if (required) fail(StoreCode.E_STORE_INVALID_VALUE) else null
    }
    val text = Normalizer.normalize(value, Normalizer.Form.NFC).trim()
    if (text.isEmpty()) {
      return if (required) fail(StoreCode.E_STORE_INVALID_VALUE) else null
    }
    if (text.codePointCount(0, text.length) > max) fail(StoreCode.E_STORE_INVALID_VALUE)
    if (text.codePoints().anyMatch { isForbiddenChar(it) }) fail(StoreCode.E_STORE_INVALID_VALUE)
    if (FreeTextPii.findKind(text) != null) fail(StoreCode.E_STORE_INVALID_VALUE)
    return text
  }

  /** Controls, bidi controls, invisible and interlinear-annotation characters. ZWNJ/ZWJ pass. */
  private fun isForbiddenChar(cp: Int): Boolean =
      cp < 0x20 ||
          cp in 0x7F..0x9F ||
          cp == 0x00AD ||
          cp == 0x061C ||
          cp == 0x180E ||
          cp == 0x200B ||
          cp in 0x200E..0x200F ||
          cp in 0x2028..0x202E ||
          cp in 0x2060..0x2064 ||
          cp in 0x2066..0x206F ||
          cp == 0xFEFF ||
          cp in 0xFFF9..0xFFFB

  /** Epoch day of the event (never a `YYYY-MM-DD` text column). Years 2000..2100. */
  fun isEventDay(day: Long): Boolean = day in 10_957L..47_846L

  fun requireIn(value: String?, allowed: List<String>): String =
      if (value != null && value in allowed) value else fail(StoreCode.E_STORE_INVALID_VALUE)
}
