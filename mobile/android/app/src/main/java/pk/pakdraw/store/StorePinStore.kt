package pk.pakdraw.store

import pk.pakdraw.auth.PinAudit
import pk.pakdraw.auth.PinEvent
import pk.pakdraw.auth.PinRecord
import pk.pakdraw.auth.PinRole
import pk.pakdraw.auth.PinStore

/**
 * PakAuth's persistence (ADR-0004 §8, ADR-0005 §6): the `auth_pin` rows of the event's own
 * encrypted DB, through the one process-wide repository and its executor. Persistence thus
 * stays in `pk.pakdraw.store` (scripts/check-scanner-file-io.js STORE-* rules unchanged), and
 * crypto-shredding the event erases verifiers and counters with the rest. Failures keep the
 * store's closed codes.
 */
internal class StorePinStore(private val repository: PakStoreRepository) : PinStore {
  override fun pinEvent(eventId: String?): PinEvent = repository.pinEvent(eventId)

  override fun readPins(eventId: String): Map<PinRole, PinRecord> = repository.readPins(eventId)

  override fun writePins(eventId: String, records: Map<PinRole, PinRecord>, audit: Pair<PinAudit, PinRole>?) =
      repository.writePins(eventId, records, audit)
}
