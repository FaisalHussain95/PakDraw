package pk.pakdraw.store

import android.content.Context
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.TimeUnit
import pk.pakdraw.auth.AndroidAuthClock
import pk.pakdraw.auth.AuthWindows
import pk.pakdraw.auth.KeystorePinMac
import pk.pakdraw.auth.PakAuth
import pk.pakdraw.auth.PinRole
import pk.pakdraw.refs.ManualLookupGate
import pk.pakdraw.refs.RefsRegistry

/**
 * The one process-wide PakStore: a single repository and the single executor thread that owns
 * its connections (ADR-0005 §4 "Threading"; security review M3). PakStoreModule, PakAuthModule
 * and later PakEvent all go through [get]; none may build its own repository or executor, so
 * no second connection to an event DB can ever be opened.
 *
 * It also owns the one [PakAuth] (step 4, PD-070 AC9): its PIN rows live in the event DB
 * ([StorePinStore]), and its [AuthWindows] back the store's [StoreAuthorization]. Every
 * [PakAuth] call must run on [executor].
 *
 * Created once: it registers the L12 [ManualLookupGate] and runs the launch sweep first on the
 * executor.
 */
class PakStoreRuntime
private constructor(val repository: PakStoreRepository, val auth: PakAuth) {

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

  /**
   * App background (ADR-0005 §4 "Close", §7; A4 §11.1): every PIN window is closed at once
   * (thread-safe, bumping the window generation), the issued refs are forgotten, and windows
   * and DBs are closed again on the store thread, after anything already queued.
   */
  fun onBackground() {
    try {
      auth.windows.onHostPaused()
    } catch (_: Throwable) {
      // Cannot fail in practice; nothing may escape into a lifecycle callback.
    }
    try {
      RefsRegistry.issuedRefs.clear()
    } catch (_: Throwable) {
      // Same.
    }
    closeAllAsync()
  }

  /** Host resumed: PIN windows may open again (security recheck; none is reopened). */
  fun onForeground() {
    try {
      auth.windows.onHostResumed()
    } catch (_: Throwable) {
      // Cannot fail in practice; nothing may escape into a lifecycle callback.
    }
  }

  /** ADR-0005 §4 "Close", on the store thread. */
  fun closeAllAsync() {
    try {
      executor.execute {
        try {
          // Again on the store thread, serially after any verifyPin queued before background
          // (review L1; the generation check in AuthWindows covers the same race).
          auth.windows.closeAll()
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
                  ?: build(context.applicationContext).also {
                    it.start()
                    instance = it
                  }
            }

    private fun build(app: Context): PakStoreRuntime {
      val clock = AndroidAuthClock(app)
      // Closed to new windows until the first onHostResume (security recheck).
      val windows = AuthWindows(clock, hostActive = false)
      val repository =
          PakStoreRepository.forProduction(
              app,
              StoreAuthorization { eventId, role ->
                PinRole.parse(role)?.let { windows.consume(eventId, it) } ?: false
              },
              RefsRegistry.issuedRefs,
          )
      val auth = PakAuth(StorePinStore(repository), KeystorePinMac(app), clock, windows)
      return PakStoreRuntime(repository, auth)
    }
  }
}
