package pk.pakdraw.store

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.ReadableType
import com.facebook.react.bridge.WritableMap
import pk.pakdraw.refs.RefsRegistry
import pk.pakdraw.scanner.NativePakStoreSpec

/**
 * PakStore TurboModule (ADR-0005, ADR-0001 A4 §11.3). Spec: mobile/src/native/NativePakStore.js
 * (codegen puts NativePakStoreSpec in the app's single codegen package).
 *
 * - Every method runs on the process-wide [PakStoreRuntime] executor, which owns the DB
 *   connections; never on the UI or JS thread (A4 §11.1).
 * - Every rejection is `promise.reject(code, code)` with a closed code (§9.3) through
 *   [StoreBoundary]; no Throwable, no exception text.
 * - Results carry only A4 §11.6 data: ids, enums, booleans, counts, tickets, epoch-ms times,
 *   event name/date/rules. Never a ref, key, alias, path, SQL or row id.
 * - On host pause (background, screen off) the DBs are checkpointed and closed and the issued
 *   refs are forgotten (ADR-0005 §4 "Close", §7).
 *
 * Event creation is not a PakStore method: `PakEvent.createEvent` (step 5) calls the internal
 * [PakStoreRepository.createEventStore].
 */
class PakStoreModule(reactContext: ReactApplicationContext) :
    NativePakStoreSpec(reactContext), LifecycleEventListener {

  /** The process-wide store (review M3): never a repository or executor of its own. */
  private val runtime: PakStoreRuntime = PakStoreRuntime.get(reactContext)
  private val repository: PakStoreRepository = runtime.repository
  private val executor = runtime.executor

  init {
    try {
      reactContext.addLifecycleEventListener(this)
    } catch (_: Throwable) {
      // Construction must not throw into React Native (§9.3).
    }
  }

  override fun getName(): String = NAME

  override fun getActiveEvent(promise: Promise) =
      StoreBoundary.call(
          executor,
          parse = {},
          op = { repository.getActiveEvent() },
          resolve = { e -> promise.resolve(e?.let(::activeEventMap)) },
          reject = { code -> promise.reject(code, code) },
      )

  override fun listEvents(promise: Promise) =
      StoreBoundary.call(
          executor,
          parse = {},
          op = { repository.listEvents() },
          resolve = { list ->
            val arr = Arguments.createArray()
            for (s in list) {
              arr.pushMap(
                  Arguments.createMap().apply {
                    putString("eventId", s.eventId)
                    putString("state", s.state)
                    putNullableString("name", s.name)
                    putNullableString("eventDate", s.eventDate)
                  },
              )
            }
            promise.resolve(arr)
          },
          reject = { code -> promise.reject(code, code) },
      )

  override fun findByRef(eventId: String?, ref: String?, promise: Promise) =
      StoreBoundary.call(
          executor,
          parse = { eventId to ref },
          op = { (id, r) -> repository.findByRef(id, r) },
          resolve = { hit ->
            promise.resolve(
                hit?.let {
                  Arguments.createMap().apply {
                    putString("ticket", it.ticket)
                    putString("deviceCode", it.deviceCode)
                  }
                },
            )
          },
          reject = { code -> promise.reject(code, code) },
      )

  override fun commitRegistration(eventId: String?, registration: ReadableMap?, promise: Promise) =
      StoreBoundary.call(
          executor,
          parse = {
            val m = registration!!
            val keys = m.toHashMap().keys
            require(keys.all { it in COMMIT_KEYS })
            require(m.getType("ref") == ReadableType.String)
            require(m.getType("birthYear") == ReadableType.Number)
            require(m.getType("presenceChecked") == ReadableType.Boolean)
            CommitArgs(eventId, m.getString("ref"), m.getDouble("birthYear"), m.getBoolean("presenceChecked"))
          },
          op = { a -> repository.commitRegistration(a.eventId, a.ref, a.birthYear, a.presenceChecked) },
          resolve = { c ->
            promise.resolve(
                Arguments.createMap().apply {
                  putString("ticket", c.ticket)
                  putDouble("seq", c.seq.toDouble())
                },
            )
          },
          reject = { code -> promise.reject(code, code) },
      )

  override fun recordRefusal(eventId: String?, reasonCode: String?, promise: Promise) =
      StoreBoundary.call(
          executor,
          parse = { eventId to reasonCode },
          op = { (id, reason) -> repository.recordRefusal(id, reason) },
          resolve = { seq -> promise.resolve(Arguments.createMap().apply { putDouble("seq", seq.toDouble()) }) },
          reject = { code -> promise.reject(code, code) },
      )

  override fun lastOutcome(eventId: String?, promise: Promise) =
      StoreBoundary.call(
          executor,
          parse = { eventId },
          op = { id -> repository.lastOutcome(id) },
          resolve = { o ->
            promise.resolve(
                o?.let {
                  Arguments.createMap().apply {
                    putString("ticket", it.ticket)
                    putDouble("at", it.at.toDouble())
                  }
                },
            )
          },
          reject = { code -> promise.reject(code, code) },
      )

  override fun getCounts(eventId: String?, promise: Promise) =
      StoreBoundary.call(
          executor,
          parse = { eventId },
          op = { id -> repository.getCounts(id) },
          resolve = { c ->
            val refused = Arguments.createMap()
            for ((reason, n) in c.refusedByReason) refused.putDouble(reason, n.toDouble())
            val perDevice = Arguments.createArray()
            for ((device, n) in c.perDevice) {
              perDevice.pushMap(
                  Arguments.createMap().apply {
                    putString("deviceCode", device)
                    putDouble("accepted", n.toDouble())
                  },
              )
            }
            promise.resolve(
                Arguments.createMap().apply {
                  putDouble("accepted", c.accepted.toDouble())
                  putMap("refusedByReason", refused)
                  putArray("perDevice", perDevice)
                },
            )
          },
          reject = { code -> promise.reject(code, code) },
      )

  override fun getManualLookupState(eventId: String?, promise: Promise) =
      StoreBoundary.call(
          executor,
          parse = { eventId },
          op = { id -> repository.getManualLookupState(id) },
          resolve = { s ->
            promise.resolve(
                Arguments.createMap().apply {
                  putBoolean("locked", s.locked)
                  putDouble("remaining", s.remaining.toDouble())
                },
            )
          },
          reject = { code -> promise.reject(code, code) },
      )

  override fun resetManualLookup(eventId: String?, promise: Promise) =
      StoreBoundary.call(
          executor,
          parse = { eventId },
          op = { id -> repository.resetManualLookup(id) },
          resolve = { promise.resolve(null) },
          reject = { code -> promise.reject(code, code) },
      )

  // ------------------------------------------------------------- lifecycle (ADR-0005 §4)

  override fun onHostResume() = Unit

  override fun onHostPause() {
    RefsRegistry.issuedRefs.clear()
    closeOnExecutor()
  }

  override fun onHostDestroy() {
    RefsRegistry.issuedRefs.clear()
    closeOnExecutor()
  }

  override fun invalidate() {
    try {
      reactApplicationContext.removeLifecycleEventListener(this)
      closeOnExecutor()
    } catch (_: Throwable) {
      // Nothing may escape (§9.3). The shared executor is never shut down.
    }
    super.invalidate()
  }

  private fun closeOnExecutor() = runtime.closeAllAsync()

  private fun activeEventMap(e: PakStoreRepository.ActiveEvent): WritableMap =
      Arguments.createMap().apply {
        putString("eventId", e.eventId)
        putString("mode", e.mode)
        putString("deviceCode", e.deviceCode)
        putString("state", e.state)
        putString("name", e.name)
        putString("eventDate", e.eventDate)
        putDouble("minAge", e.minAge.toDouble())
        putDouble("cap", e.cap.toDouble())
        putString("display", e.display)
        putString("expiredCards", e.expiredCards)
        putBoolean("rulesLocked", e.rulesLocked)
        putNullableString("supervisorContact", e.supervisorContact)
        putNullableString("fingerprint", e.fingerprint)
        putMap(
            "pinsSet",
            Arguments.createMap().apply {
              putBoolean("admin", e.pinsSet.admin)
              putBoolean("agent", e.pinsSet.agent)
              putBoolean("supervisor", e.pinsSet.supervisor)
            },
        )
      }

  private fun WritableMap.putNullableString(key: String, value: String?) {
    if (value == null) putNull(key) else putString(key, value)
  }

  private data class CommitArgs(
      val eventId: String?,
      val ref: String?,
      val birthYear: Double,
      val presenceChecked: Boolean,
  )

  companion object {
    const val NAME = NativePakStoreSpec.NAME
    private val COMMIT_KEYS = setOf("ref", "birthYear", "presenceChecked")
  }
}
