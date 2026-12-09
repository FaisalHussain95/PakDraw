package pk.pakdraw.auth

import android.content.Context
import android.util.Base64
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.security.KeyStore
import java.security.SecureRandom
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import pk.pakdraw.refs.BoundedIssuedRefs
import pk.pakdraw.refs.ManualLookupGate
import pk.pakdraw.refs.Ref
import pk.pakdraw.store.DeviceSecurity
import pk.pakdraw.store.KeyguardDeviceSecurity
import pk.pakdraw.store.PakStoreRepository
import pk.pakdraw.store.StoreAuthorization
import pk.pakdraw.store.StoreClock
import pk.pakdraw.store.StoreException
import pk.pakdraw.store.StoreFiles
import pk.pakdraw.store.StorePinStore

/**
 * PakAuth on a device with the real Keystore `K_pin` and the real encrypted store
 * (PD-070 AC2, AC3, AC8, AC9; ADR-0004 §8; ADR-0005 §4, §6). Fictitious events and PINs only.
 * The monotonic clock is injected so waits and windows can be stepped; everything else is real.
 *
 * Precondition: a secure lock screen (`adb shell locksettings set-pin <pin>`), screen unlocked.
 */
@RunWith(AndroidJUnit4::class)
class PakAuthInstrumentedTest {

  private lateinit var context: Context
  private lateinit var root: File
  private val wall = StoreClock { 1_796_000_000_000L } // fictitious wall clock
  private val clock = object : AuthClock {
    var elapsed = 5_000_000L
    var boot = 11

    override fun elapsedMs() = elapsed

    override fun bootCount() = boot
  }
  private val refs = BoundedIssuedRefs()
  private val security by lazy { KeyguardDeviceSecurity(context) }
  private lateinit var windows: AuthWindows
  private lateinit var repo: PakStoreRepository
  private lateinit var auth: PakAuth

  @Before
  fun setUp() {
    context = InstrumentationRegistry.getInstrumentation().targetContext
    root = File(context.noBackupFilesDir, StoreFiles.ROOT)
    assertTrue("This test needs a secure lock screen: adb shell locksettings set-pin 1234", security.isDeviceSecure())
    wipe()
    restart()
  }

  @After
  fun tearDown() {
    repo.closeAll()
    wipe()
  }

  private fun wipe() {
    root.deleteRecursively()
    val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    for (a in ks.aliases().toList()) if (a.startsWith("pd.")) ks.deleteEntry(a)
  }

  /** What a force-stop and relaunch gives: new objects over the same files and Keystore. */
  private fun restart(sec: DeviceSecurity = security) {
    if (this::repo.isInitialized) repo.closeAll()
    windows = AuthWindows(clock)
    repo =
        PakStoreRepository.forTest(
            context,
            sec,
            wall,
            StoreAuthorization { id, role -> PinRole.parse(role)?.let { windows.consume(id, it) } ?: false },
            refs,
        )
    auth = PakAuth(StorePinStore(repo), KeystorePinMac(context), clock, windows)
  }

  private fun newEventId(): String =
      Base64.encodeToString(ByteArray(16).also { SecureRandom().nextBytes(it) }, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)

  private fun issuedRef(eventId: String): String {
    val v = Base64.encodeToString(ByteArray(32).also { SecureRandom().nextBytes(it) }, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
    refs.issue(eventId, Ref.parse(v)!!)
    return v
  }

  private fun event(mode: String, device: String): String {
    val id = newEventId()
    repo.createEventStore(
        PakStoreRepository.NewEvent(id, mode, device, "Test Mela Beta", 20_795L, 18, "ticket", null, null),
    )
    repo.activateEvent(id)
    return id
  }

  private fun code(block: () -> Unit): String? =
      try {
        block()
        null
      } catch (e: StoreException) {
        e.code.name
      } catch (e: AuthException) {
        e.code.name
      }

  private fun hasPinKey(id: String) = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }.containsAlias("pd.$id.pin")

  // ------------------------------------------------------------------ PD-070 AC9

  @Test
  fun pinsPendingRefusesEveryStoreWriteAndPersistsNothing() {
    val id = event("agent", "A02")
    val ref = issuedRef(id)
    fun writes(): List<() -> Unit> =
        listOf(
            { repo.commitRegistration(id, ref, 1990.0, true) },
            { repo.recordRefusal(id, "under_majority_age") },
            { repo.consumeManualLookup(id) },
            { repo.resetManualLookup(id) },
        )
    for (w in writes()) assertEquals("E_PINS_PENDING", code(w))
    auth.setPin(id, "agent", "2468")
    for (w in writes()) assertEquals("E_PINS_PENDING", code(w))
    assertEquals("E_PINS_PENDING", code { auth.verifyPin(id, "agent", "2468") })

    // Nothing was persisted by the refused writes.
    val counts = repo.getCounts(id)
    assertEquals(0L, counts.accepted)
    assertEquals(emptyMap<String, Long>(), counts.refusedByReason)
    assertNull(repo.lastOutcome(id))
    assertEquals(PakStoreRepository.LookupState(false, 3), repo.getManualLookupState(id))
    assertEquals(PakStoreRepository.PinsSet(admin = false, agent = true, supervisor = false), repo.getActiveEvent()!!.pinsSet)

    auth.setPin(id, "supervisor", "13579")
    assertEquals("A02-0001", repo.commitRegistration(id, ref, 1990.0, true).ticket)
    assertEquals(PakStoreRepository.PinsSet(admin = false, agent = true, supervisor = true), repo.getActiveEvent()!!.pinsSet)
  }

  @Test
  fun adminDeviceNeedsA01AgentPinBeforeRegisteringAndItMustDifferFromAdmin() {
    val id = event("admin", "A01")
    assertEquals("E_AUTH_REQUIRED", code { auth.setPin(id, "admin", "8642") })
    auth.setInitialAdminPins(id, "8642", "97531")
    assertTrue(auth.verifyPin(id, "admin", "8642").ok)
    val ref = issuedRef(id)
    assertEquals("E_PINS_PENDING", code { repo.commitRegistration(id, ref, 1990.0, true) })
    assertEquals("E_PIN_REUSED", code { auth.setPin(id, "agent", "8642") })
    // B1: the first A01 agent PIN needs an admin or supervisor window; the refusal spent it.
    assertEquals("E_AUTH_REQUIRED", code { auth.setPin(id, "agent", "1122") })
    assertEquals("E_PINS_PENDING", code { repo.commitRegistration(id, ref, 1990.0, true) })
    assertTrue(auth.verifyPin(id, "supervisor", "97531").ok)
    assertEquals("E_PIN_REUSED", code { auth.setPin(id, "agent", "97531") }) // agent ≠ supervisor
    assertTrue(auth.verifyPin(id, "admin", "8642").ok)
    auth.setPin(id, "agent", "1122")
    assertEquals("A01-0001", repo.commitRegistration(id, ref, 1990.0, true).ticket)
    assertEquals(PakStoreRepository.PinsSet(admin = true, agent = true, supervisor = true), repo.getActiveEvent()!!.pinsSet)
  }

  // ------------------------------------------------------------------ PD-070 AC3

  @Test
  fun keystoreVerifierAndBackoffSurviveRestart() {
    val id = event("agent", "A03")
    auth.setPin(id, "agent", "2468")
    auth.setPin(id, "supervisor", "13579")
    assertTrue(hasPinKey(id))
    repeat(4) { assertEquals(PakAuth.VerifyResult(false, false, 0), auth.verifyPin(id, "agent", "0000")) }
    assertEquals(PakAuth.VerifyResult(false, true, 30), auth.verifyPin(id, "agent", "0000"))

    restart() // force-stop and relaunch
    clock.elapsed += 12_000
    assertEquals(PakAuth.VerifyResult(false, true, 18), auth.verifyPin(id, "agent", "2468"))

    clock.boot += 1 // reboot: the full wait re-arms from boot
    clock.elapsed = 4_000
    restart()
    assertEquals(PakAuth.VerifyResult(false, true, 26), auth.verifyPin(id, "agent", "2468"))
    clock.elapsed += 26_000
    assertTrue(auth.verifyPin(id, "agent", "2468").ok)
    assertEquals(PakAuth.VerifyResult(false, false, 0), auth.verifyPin(id, "agent", "0000"))

    // The DB file holds no PIN digits in clear (it is ciphertext throughout).
    repo.closeAll()
    val bytes = File(root, "events/$id/event.db").readBytes()
    assertFalse(String(bytes, Charsets.ISO_8859_1).contains("13579"))
  }

  /** §11.9 item 3 (M2 decision): the reuse-check budget is its own persisted column set. */
  @Test
  fun reuseChecksArePersistedApartFromLoginFailures() {
    val id = event("agent", "A08")
    auth.setPin(id, "agent", "2468")
    assertEquals("E_PIN_REUSED", code { auth.setPin(id, "supervisor", "2468") })
    restart()
    val agent = repo.readPins(id).getValue(PinRole.AGENT)
    assertEquals(1, agent.reuseChecks)
    assertEquals(0, agent.failures)
    auth.setPin(id, "supervisor", "13579")
    assertTrue(auth.verifyPin(id, "agent", "2468").ok) // its own success resets both budgets
    assertEquals(0, repo.readPins(id).getValue(PinRole.AGENT).reuseChecks)
  }

  // ------------------------------------------------------------------ PD-070 AC8, A4 §11.1

  @Test
  fun supervisorWindowServesOnePrivilegedCallWithinThirtySeconds() {
    val id = event("agent", "A04")
    auth.setPin(id, "agent", "2468")
    auth.setPin(id, "supervisor", "13579")
    assertEquals("E_AUTH_REQUIRED", code { repo.resetManualLookup(id) })
    assertTrue(auth.verifyPin(id, "agent", "2468").ok)
    assertEquals("E_AUTH_REQUIRED", code { repo.resetManualLookup(id) }) // agent PIN alone refused
    assertTrue(auth.verifyPin(id, "supervisor", "13579").ok)
    repo.resetManualLookup(id)
    assertEquals("E_AUTH_REQUIRED", code { repo.resetManualLookup(id) }) // second action, second PIN
    assertTrue(auth.verifyPin(id, "supervisor", "13579").ok)
    clock.elapsed += 30_000
    assertEquals("E_AUTH_REQUIRED", code { repo.resetManualLookup(id) }) // after 30 s
    assertTrue(auth.verifyPin(id, "supervisor", "13579").ok)
    auth.lockSession(id)
    assertEquals("E_AUTH_REQUIRED", code { repo.resetManualLookup(id) }) // lockSession / background
    assertEquals(ManualLookupGate.Decision.ALLOWED, repo.consumeManualLookup(id))
  }

  // ------------------------------------------------------------------ H1 guard, crypto-shredding

  @Test
  fun everyPakAuthCallRefusesWhileTheScreenLockIsOff() {
    val id = event("agent", "A05")
    auth.setPin(id, "agent", "2468")
    restart(
        object : DeviceSecurity {
          override fun isDeviceSecure() = false
        },
    )
    assertEquals("E_DEVICE_NOT_SECURE", code { auth.setPin(id, "supervisor", "13579") })
    assertEquals("E_DEVICE_NOT_SECURE", code { auth.verifyPin(id, "agent", "2468") })
    assertEquals("E_DEVICE_NOT_SECURE", code { auth.lockSession(id) })
  }

  @Test
  fun cryptoShreddingErasesVerifiersAndKPin() {
    val id = event("agent", "A06")
    auth.setPin(id, "agent", "2468")
    auth.setPin(id, "supervisor", "13579")
    assertTrue(hasPinKey(id))
    repo.purgeEvent(id)
    assertFalse(hasPinKey(id))
    assertFalse(File(root, "events/$id").exists())
    assertEquals("E_EVENT_NOT_FOUND", code { auth.verifyPin(id, "agent", "2468") })
    assertEquals("E_EVENT_NOT_FOUND", code { auth.setPin(id, "agent", "2468") })
  }

  /**
   * Indicative timings (aggregated, reported through the instrumentation status, never logged):
   * setPin and verifyPin with the real Keystore HMAC and the encrypted DB write.
   */
  @Test
  fun indicativeTimings() {
    val id = event("agent", "A07")
    auth.setPin(id, "supervisor", "13579")
    val n = 40
    val tSet = LongArray(n)
    val tVerify = LongArray(n)
    for (i in 0 until n) {
      clock.elapsed += 3_600_000 // human pace: each change charges the supervisor's reuse budget
      if (i > 0) assertTrue(auth.verifyPin(id, "agent", "2468").ok)
      val t0 = System.nanoTime()
      auth.setPin(id, "agent", "2468")
      tSet[i] = System.nanoTime() - t0
      val t1 = System.nanoTime()
      assertTrue(auth.verifyPin(id, "agent", "2468").ok)
      tVerify[i] = System.nanoTime() - t1
    }
    fun pct(a: LongArray, p: Int) = a.sorted()[(a.size * p) / 100 - 1] / 1e6
    val status = android.os.Bundle()
    status.putString(
        "pakauth-timings",
        String.format(
            java.util.Locale.ROOT,
            "setPinP50=%.1fms setPinP95=%.1fms verifyPinP50=%.1fms verifyPinP95=%.1fms",
            pct(tSet, 50),
            pct(tSet, 95),
            pct(tVerify, 50),
            pct(tVerify, 95),
        ),
    )
    InstrumentationRegistry.getInstrumentation().sendStatus(0, status)
  }
}
