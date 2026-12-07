package pk.pakdraw.scanner.core.model

/** Field status values from the bridge contract (ADR-0001 §4.2). */
enum class FieldStatus(val wire: String) {
  PROPOSED("proposed"),
  UNCERTAIN("uncertain"),
  MISSING("missing"),
  CONFIRMED("confirmed"),
}

enum class FieldSource(val wire: String) {
  FRONT("front"),
  MRZ("mrz"),
  FUSED("fused"),
}

/**
 * One extracted field. [corrected] is true when an OCR digit/letter fix at a documented position
 * changed the value, so the UI can show it (PLAN §4.C.3).
 *
 * [toString] is redacted: values are personal data and must never be logged.
 */
data class Field<T : Any>(
    val value: T?,
    val confidence: Double,
    val status: FieldStatus,
    val source: FieldSource,
    val corrected: Boolean = false,
) {
  init {
    require(confidence in 0.0..1.0) { "confidence out of range" }
    require(value != null || status == FieldStatus.MISSING || status == FieldStatus.UNCERTAIN) {
      "proposed/confirmed field needs a value"
    }
  }

  val isSolid: Boolean
    get() = value != null && (status == FieldStatus.PROPOSED || status == FieldStatus.CONFIRMED)

  override fun toString(): String =
      "Field(status=${status.wire}, source=${source.wire}, confidence=$confidence, " +
          "corrected=$corrected, value=${if (value == null) "null" else "<redacted>"})"

  companion object {
    fun <T : Any> missing(source: FieldSource): Field<T> =
        Field(null, 0.0, FieldStatus.MISSING, source)

    fun <T : Any> uncertain(value: T?, confidence: Double, source: FieldSource): Field<T> =
        Field(value, confidence, FieldStatus.UNCERTAIN, source)
  }
}

enum class Sex(val wire: String) {
  MALE("M"),
  FEMALE("F"),
  UNSPECIFIED("X"),
}

enum class RelationType(val wire: String) {
  FATHER("father"),
  HUSBAND("husband"),
  UNKNOWN("unknown"),
}

enum class CardFamily(val wire: String) {
  CNIC("cnic"),
  NICOP("nicop"),
  POC("poc"),
  UNKNOWN("unknown"),
}

/** Overall verdict values from the bridge contract (ADR-0001 §4.2). */
enum class Overall(val wire: String) {
  OK("ok"),
  BLOCKED_ESSENTIAL_UNCERTAIN("blocked_essential_uncertain"),
  CONFLICT("conflict"),
  MANUAL_REVIEW("manual_review"),
}
