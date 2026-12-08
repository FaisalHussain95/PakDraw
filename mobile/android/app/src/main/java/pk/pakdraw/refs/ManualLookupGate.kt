package pk.pakdraw.refs

/**
 * PD-038 manual-lookup limit, enforced inside native `hmacReference` (ADR-0001 A4 §11.3,
 * L12): every manual lookup consumes one unit of the persisted per-device, per-event
 * sliding window. Once the limit is reached, lookups are refused (`E_LOOKUP_LOCKED`) until
 * the supervisor resets the counter.
 *
 * Implemented by `pk.pakdraw.store` (persisted). The scanner sees only this interface.
 */
fun interface ManualLookupGate {
  fun tryConsume(eventId: String): Decision

  enum class Decision {
    ALLOWED,
    LOCKED,
    /** The store could not record the lookup (device not secure, DB unavailable...). */
    UNAVAILABLE,
  }
}

/**
 * Process-wide wiring between modules. Fail closed: until `PakStore` registers its gate, every
 * manual lookup is refused.
 */
object RefsRegistry {
  val issuedRefs: IssuedRefs = BoundedIssuedRefs()

  @Volatile
  var manualLookupGate: ManualLookupGate = ManualLookupGate { ManualLookupGate.Decision.UNAVAILABLE }
}
