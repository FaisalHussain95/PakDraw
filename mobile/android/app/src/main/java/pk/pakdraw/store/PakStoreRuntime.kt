package pk.pakdraw.store

import android.content.Context
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.TimeUnit
import pk.pakdraw.refs.ManualLookupGate
import pk.pakdraw.refs.RefsRegistry

/**
 * The one process-wide PakStore: a single repository and the single executor thread that owns
 * its connections (ADR-0005 §4 "Threading"; security review M3). PakStoreModule, and later
 * PakEvent and PakAuth, all go through [get]; none may build its own repository or executor,
 * so no second connection to an event DB can ever be opened.
 *
 * Created once: it registers the L12 [ManualLookupGate] and runs the launch sweep first on the
 * executor.
 */
class PakStoreRuntime private constructor(val repository: PakStoreRepository) {

  val executor: ExecutorService =
      Executors.newSingleThreadExecutor { r -> Thread(r, "PakStore").apply { isDaemon = true } }

  @Volatile private var storeThread: Thread? = null

  private fun start() {
    executor.execute {
      storeThread = Thread.currentThread()
      try {
        repository.sweepOnLaunch()
      } catch (_: Throwable) {
        // Retried at the next launch; nothing to report over the bridge.
      }
    }
    RefsRegistry.manualLookupGate = ManualLookupGate { eventId -> consumeFromOtherThread(eventId) }
  }

  /** ADR-0005 §4 "Close", on the store thread. */
  fun closeAllAsync() {
    try {
      executor.execute {
        try {
          repository.closeAll()
        } catch (_: Throwable) {
          // Best effort.
        }
      }
    } catch (_: Throwable) {
      // Never shut down in practice; nothing to report.
    }
  }

  /**
   * The L12 gate for `PakScanner.hmacReference`, called on the scanner's executor. Never from
   * the store thread (it would wait on itself): that returns UNAVAILABLE. On timeout the task
   * is cancelled, so a late lookup is never counted after the caller gave up (review L1).
   */
  private fun consumeFromOtherThread(eventId: String): ManualLookupGate.Decision {
    if (Thread.currentThread() === storeThread) return ManualLookupGate.Decision.UNAVAILABLE
    var future: Future<ManualLookupGate.Decision>? = null
    return try {
      future =
          executor.submit<ManualLookupGate.Decision> {
            try {
              repository.consumeManualLookup(eventId)
            } catch (_: Throwable) {
              ManualLookupGate.Decision.UNAVAILABLE
            }
          }
      future.get(GATE_TIMEOUT_MS, TimeUnit.MILLISECONDS)
    } catch (_: Throwable) {
      future?.cancel(true)
      ManualLookupGate.Decision.UNAVAILABLE
    }
  }

  companion object {
    private const val GATE_TIMEOUT_MS = 2_000L

    @Volatile private var instance: PakStoreRuntime? = null

    /** The process-wide store. Production wiring; `noBackupFilesDir` is resolved inside. */
    fun get(context: Context): PakStoreRuntime =
        instance
            ?: synchronized(this) {
              instance
                  ?: PakStoreRuntime(
                          PakStoreRepository.forProduction(
                              context.applicationContext,
                              // TODO(step 4, PakAuth): real verifiers. NoPakAuthYet fails closed.
                              NoPakAuthYet,
                              RefsRegistry.issuedRefs,
                          ),
                      )
                      .also {
                        it.start()
                        instance = it
                      }
            }
  }
}
