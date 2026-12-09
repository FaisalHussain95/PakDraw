package pk.pakdraw.store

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
import pk.pakdraw.auth.PinRecord
import pk.pakdraw.auth.PinRole
import pk.pakdraw.refs.BoundedIssuedRefs
import pk.pakdraw.refs.ManualLookupGate
import pk.pakdraw.refs.Ref

/**
 * PakStore on a real device or emulator (ADR-0005 §3 L4, §4 L5, §7; ADR-0004 §4.1 H1).
 * Fictitious events and references only: no card data exists anywhere in these tests.
 *
 * Precondition: a secure lock screen (`adb shell locksettings set-pin <pin>`), screen
 * unlocked. Without it the store refuses to open (that refusal is itself tested below with
 * a fake guard).
 */
@RunWith(AndroidJUnit4::class)
class PakStoreInstrumentedTest {

  private lateinit var context: Context
  private lateinit var root: File
  private var now = 1_796_000_000_000L // 2026-12-01, fictitious wall clock
  private val clock = StoreClock { now }
  private val refs = BoundedIssuedRefs()
  private val realSecurity by lazy { KeyguardDeviceSecurity(context) }

  private var authWindow = false
  private val auth = StoreAuthorization { _, role -> (authWindow && role == "supervisor").also { authWindow = false } }

  private val name = "Test Mela Alpha"

  @Before
  fun setUp() {
    context = InstrumentationRegistry.getInstrumentation().targetContext
    root = File(context.noBackupFilesDir, StoreFiles.ROOT)
    assertTrue(
        "This test needs a secure lock screen: adb shell locksettings set-pin 1234",
        realSecurity.isDeviceSecure(),
    )
    wipe()
  }

  @After
  fun tearDown() {
    wipe()
  }

  private fun wipe() {
    root.deleteRecursively()
    val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    for (a in ks.aliases().toList()) if (a.startsWith("pd.")) ks.deleteEntry(a)
  }

  private fun repo(security: DeviceSecurity = realSecurity, policy: PakStoreRepository.ManualLookupPolicy = PakStoreRepository.ManualLookupPolicy()) =
      PakStoreRepository.forTest(context, security, clock, auth, refs, policy)

  private fun newEventId(): String =
      Base64.encodeToString(ByteArray(16).also { SecureRandom().nextBytes(it) }, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)

  /** A fictitious ref (random 32 bytes), issued as the scanner would. */
  private fun issuedRef(eventId: String): String {
    val v =
        Base64.encodeToString(ByteArray(32).also { SecureRandom().nextBytes(it) }, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
    refs.issue(eventId, Ref.parse(v)!!)
    return v
  }

  private fun createActive(r: PakStoreRepository, mode: String = "agent", device: String = "A02"): String {
    val id = newEventId()
    r.createEventStore(
        PakStoreRepository.NewEvent(
            eventId = id,
            mode = mode,
            deviceCode = device,
            name = name,
            eventDay = 20_795L, // 2026-12-08
            minAge = 18,
            display = "ticket",
            supervisorContact = "Desk 3",
            fingerprint = "AB12 CD34 EF56 GH78",
        ),
    )
    r.activateEvent(id)
    // PIN rows (shape only; PakAuthInstrumentedTest covers real verifiers): not pins_pending.
    val roles = if (mode == "admin") PinRole.entries else listOf(PinRole.AGENT, PinRole.SUPERVISOR)
    r.writePins(id, roles.associateWith { PinRecord(ByteArray(16) { 1 }, ByteArray(32) { 2 }, 0, 0L, 0) }, null)
    return id
  }

  private fun code(block: () -> Unit): StoreCode? =
      try {
        block()
        null
      } catch (e: StoreException) {
        e.code
      }

  // ------------------------------------------------------------------------------- tests

  @Test
  fun createPersistAcrossCloseAndReopen() {
    val r1 = repo()
    val id = createActive(r1)
    val ref = issuedRef(id)
    val committed = r1.commitRegistration(id, ref, 1990.0, true)
    assertEquals("A02-0001", committed.ticket)
    assertEquals(1L, committed.seq)
    assertEquals(2L, r1.recordRefusal(id, "under_majority_age"))
    r1.closeAll()

    val r2 = repo()
    val active = r2.getActiveEvent()!!
    assertEquals(id, active.eventId)
    assertEquals(name, active.name)
    assertEquals("2026-12-08", active.eventDate)
    assertEquals("agent", active.mode)
    assertEquals("A02", active.deviceCode)
    assertEquals("refuse", active.expiredCards)
    assertEquals(PakStoreRepository.Hit("A02-0001", "A02"), r2.findByRef(id, ref))
    val counts = r2.getCounts(id)
    assertEquals(1L, counts.accepted)
    assertEquals(mapOf("under_majority_age" to 1L), counts.refusedByReason)
    assertEquals(listOf("A02" to 1L), counts.perDevice)
    assertEquals("A02-0001", r2.lastOutcome(id)!!.ticket)
    assertEquals("A02-0003", r2.commitRegistration(id, issuedRef(id), 1985.0, true).ticket)
    r2.closeAll()
  }

  @Test
  fun pragmasAndProviderAreReadBackOnEveryOpen() {
    val r = repo()
    val id = createActive(r)
    repeat(2) {
      val d = r.diagnostics(id)
      assertEquals("libtomcrypt", d["cipher_provider"])
      assertTrue(d["cipher_version"]!!, d["cipher_version"]!!.startsWith("4."))
      assertEquals("1", d["cipher_memory_security"])
      assertEquals("wal", d["journal_mode"]!!.lowercase())
      assertEquals("2", d["temp_store"]) // MEMORY
      assertEquals("1", d["secure_delete"])
      assertEquals("1", d["foreign_keys"])
      assertEquals(StoreSchema.EVENT_TABLES.sorted().joinToString(","), d["tables"])
      r.closeAll()
    }
  }

  @Test
  fun dbIsCiphertextAndIndexHoldsNoName() {
    val r = repo()
    val id = createActive(r)
    r.commitRegistration(id, issuedRef(id), 1990.0, true)
    r.closeAll()
    val db = File(root, "events/$id/event.db").readBytes()
    assertFalse("SQLite header in clear", String(db, 0, 16, Charsets.ISO_8859_1).startsWith("SQLite format 3"))
    assertFalse("event name in clear", containsBytes(db, name.toByteArray()))
    val index = File(root, "index.db").readBytes()
    assertFalse("event name in the device index", containsBytes(index, name.toByteArray()))
  }

  @Test
  fun cryptoShreddingMakesEveryCopyUnreadable() {
    val r = repo()
    val id = createActive(r)
    r.commitRegistration(id, issuedRef(id), 1990.0, true)
    r.closeAll()
    val blob = File(root, "events/$id/dbkey.bin").readBytes() // a copy an attacker kept
    val keys = DbKeyWrapper(context)
    assertTrue(keys.hasWrappingKey(id))

    r.purgeEvent(id)

    assertFalse("wrapping key deleted", keys.hasWrappingKey(id))
    assertFalse("event files deleted", File(root, "events/$id").exists())
    assertEquals(StoreCode.E_STORE_UNAVAILABLE, code { keys.unwrap(id, blob) })
    val listed = r.listEvents().single { it.eventId == id }
    assertEquals("purged", listed.state)
    assertNull(listed.name)
    assertNull(r.getActiveEvent())
    assertEquals(StoreCode.E_EVENT_NOT_FOUND, code { r.getCounts(id) })
    r.closeAll()
  }

  @Test
  fun noWalOrJournalLeftAfterClose() {
    val r = repo()
    val id = createActive(r)
    repeat(20) { r.commitRegistration(id, issuedRef(id), 1980.0 + it, true) }
    r.closeAll()
    val leftovers =
        root.walkTopDown()
            .filter { it.isFile && Regex("-(wal|shm|journal)$").containsMatchIn(it.name) && it.length() > 0 }
            .map { it.name }
            .toList()
    assertEquals(emptyList<String>(), leftovers)
    val kept = File(root, "events/$id").list()!!.filterNot { Regex("-(wal|shm|journal)$").containsMatchIn(it) }
    assertEquals(setOf("dbkey.bin", "event.db"), kept.toSet())
  }

  @Test
  fun nothingIsWrittenOutsideTheStoreDirectory() {
    val data = context.dataDir
    val before = snapshot(data)
    val r = repo()
    val id = createActive(r)
    repeat(5) { r.commitRegistration(id, issuedRef(id), 1990.0, true) }
    r.recordRefusal(id, "card_expired")
    r.getCounts(id)
    r.consumeManualLookup(id)
    r.closeAll()
    r.purgeEvent(id)
    val after = snapshot(data)
    val storeRoot = root.canonicalPath + File.separator
    val changed =
        (after.keys + before.keys)
            .filter { before[it] != after[it] }
            .filterNot { it.startsWith(storeRoot) || it == root.canonicalPath }
            // ADR-0006 §5 / D-41: ML Kit's events DB is exempt by exact name only.
            .filterNot { File(it).name.startsWith("com.google.android.datatransport.events") }
            .map { it.removePrefix(data.canonicalPath) }
    assertEquals(emptyList<String>(), changed)
  }

  @Test
  fun everyCallRefusesWhileTheScreenLockIsOff() {
    val r = repo()
    val id = createActive(r)
    val ref = issuedRef(id)
    r.closeAll()
    val insecure =
        object : DeviceSecurity {
          override fun isDeviceSecure() = false
        }
    val r2 = repo(insecure)
    val calls: List<() -> Unit> =
        listOf(
            { r2.getActiveEvent() },
            { r2.listEvents() },
            { r2.findByRef(id, ref) },
            { r2.commitRegistration(id, ref, 1990.0, true) },
            { r2.recordRefusal(id, "duplicate") },
            { r2.lastOutcome(id) },
            { r2.getCounts(id) },
            { r2.getManualLookupState(id) },
            { r2.resetManualLookup(id) },
            { r2.consumeManualLookup(id) },
        )
    for (c in calls) assertEquals(StoreCode.E_DEVICE_NOT_SECURE, code(c))
  }

  @Test
  fun provenanceShapesAndDuplicates() {
    val r = repo()
    val id = createActive(r)
    val madeUp = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8" // valid shape, never issued
    assertEquals(StoreCode.E_REF_NOT_ISSUED, code { r.findByRef(id, madeUp) })
    assertEquals(StoreCode.E_REF_NOT_ISSUED, code { r.commitRegistration(id, madeUp, 1990.0, true) })
    assertEquals(StoreCode.E_INVALID_ARGUMENT, code { r.findByRef(id, "99999-1234567-1") })
    assertEquals(StoreCode.E_STORE_INVALID_VALUE, code { r.commitRegistration(id, "99999-1234567-1", 1990.0, true) })
    val ref = issuedRef(id)
    assertEquals(StoreCode.E_INVALID_ARGUMENT, code { r.commitRegistration(id, ref, 1990.0, false) })
    assertEquals(StoreCode.E_STORE_INVALID_VALUE, code { r.commitRegistration(id, ref, 19900703.0, true) })
    assertEquals(StoreCode.E_STORE_INVALID_VALUE, code { r.commitRegistration(id, ref, 1990.5, true) })
    assertEquals(StoreCode.E_STORE_INVALID_VALUE, code { r.recordRefusal(id, "free text") })
    assertNull(r.findByRef(id, ref))
    r.commitRegistration(id, ref, 1990.0, true)
    assertEquals(StoreCode.E_STORE_DUPLICATE, code { r.commitRegistration(id, ref, 1990.0, true) })
    assertEquals(1L, r.getCounts(id).accepted)
    assertEquals(StoreCode.E_INVALID_ARGUMENT, code { r.getCounts("../../x") })
    assertEquals(StoreCode.E_EVENT_NOT_FOUND, code { r.getCounts(newEventId()) })
    r.closeAll()
  }

  @Test
  fun manualLookupLimitIsPersistedAndOnlyTheSupervisorResetsIt() {
    val policy = PakStoreRepository.ManualLookupPolicy(limit = 3, windowMs = 60_000L)
    val r = repo(policy = policy)
    val id = createActive(r)
    assertEquals(PakStoreRepository.LookupState(false, 3), r.getManualLookupState(id))
    repeat(3) { assertEquals(ManualLookupGate.Decision.ALLOWED, r.consumeManualLookup(id)) }
    assertEquals(PakStoreRepository.LookupState(true, 0), r.getManualLookupState(id))
    assertEquals(ManualLookupGate.Decision.LOCKED, r.consumeManualLookup(id))
    r.closeAll()

    // Force-stop / restart: a new repository reads the persisted lock.
    now += 10 * 60_000L // the lookups left the window, the lock stays
    val r2 = repo(policy = policy)
    assertTrue(r2.getManualLookupState(id).locked)
    assertEquals(StoreCode.E_AUTH_REQUIRED, code { r2.resetManualLookup(id) })
    authWindow = true
    r2.resetManualLookup(id)
    assertEquals(PakStoreRepository.LookupState(false, 3), r2.getManualLookupState(id))

    // Clock set back: earlier lookups do not age out early.
    repeat(2) { r2.consumeManualLookup(id) }
    now -= 24 * 60 * 60_000L
    assertEquals(1, r2.getManualLookupState(id).remaining)
    r2.closeAll()
  }

  @Test
  fun interruptedCreationIsSweptAtLaunch() {
    val r = repo()
    val id = newEventId()
    r.createEventStore(
        PakStoreRepository.NewEvent(id, "agent", "A03", name, 20_795L, 18, "ticket", null, null),
    )
    // No activateEvent: the process "dies" in `joining`.
    r.closeAll()
    assertTrue(File(root, "events/$id/dbkey.bin").exists())
    val r2 = repo()
    r2.sweepOnLaunch()
    assertFalse(DbKeyWrapper(context).hasWrappingKey(id))
    assertFalse(File(root, "events/$id").exists())
    assertNull(r2.getActiveEvent())
    r2.closeAll()
  }

  @Test
  fun freeTextAndSecondActiveEventAreRefusedAtCreation() {
    val r = repo()
    val bad =
        PakStoreRepository.NewEvent(newEventId(), "admin", "A01", "Mela 99999-1234567-1", 20_795L, 18, "ticket", null, null)
    assertEquals(StoreCode.E_STORE_INVALID_VALUE, code { r.createEventStore(bad) })
    assertFalse(File(root, "events/${bad.eventId}").exists())
    createActive(r)
    assertEquals(
        StoreCode.E_EVENT_EXISTS,
        code { r.createEventStore(PakStoreRepository.NewEvent(newEventId(), "admin", "A01", name, 20_795L, 18, "ticket", null, null)) },
    )
    r.closeAll()
  }

  /**
   * Indicative timings for the debug bench (aggregated numbers only, reported through the
   * instrumentation status, never logged). The PD-061 / PD-019 AC5 figures come from the pilot
   * phones, not from an emulator.
   */
  @Test
  fun indicativeTimings() {
    val r = repo()
    val id = createActive(r)
    val rows = 1_000
    val committed = ArrayList<String>(rows)
    val tCommit = LongArray(rows)
    for (i in 0 until rows) {
      val ref = issuedRef(id)
      val t0 = System.nanoTime()
      r.commitRegistration(id, ref, 1990.0, true)
      tCommit[i] = System.nanoTime() - t0
      if (i % 10 == 0) committed.add(ref)
    }
    r.closeAll()
    val t0 = System.nanoTime()
    r.getActiveEvent() // unwrap + open + first read
    val openNs = System.nanoTime() - t0
    val tFind =
        LongArray(200) { i ->
          // Half hits, half misses; re-issued because the provenance set keeps only 64 refs.
          val ref = if (i % 2 == 0) committed[i % committed.size] else issuedRef(id)
          refs.issue(id, Ref.parse(ref)!!)
          val s0 = System.nanoTime()
          r.findByRef(id, ref)
          System.nanoTime() - s0
        }
    r.closeAll()
    fun p95Ms(a: LongArray) = a.sorted()[(a.size * 95) / 100 - 1] / 1e6
    val status = android.os.Bundle()
    status.putString(
        "pakstore-timings",
        String.format(
            java.util.Locale.ROOT,
            "open=%.1fms commitP95=%.2fms findByRefP95@%d=%.2fms",
            openNs / 1e6,
            p95Ms(tCommit),
            rows,
            p95Ms(tFind),
        ),
    )
    InstrumentationRegistry.getInstrumentation().sendStatus(0, status)
  }

  // ------------------------------------------------------------------------------- helpers

  private fun snapshot(dir: File): Map<String, Pair<Long, Long>> =
      dir.walkTopDown()
          .onEnter { it.canRead() }
          .filter { it.isFile }
          .associate { it.canonicalPath to (it.length() to it.lastModified()) }

  private fun containsBytes(hay: ByteArray, needle: ByteArray): Boolean {
    outer@ for (i in 0..hay.size - needle.size) {
      for (j in needle.indices) if (hay[i + j] != needle[j]) continue@outer
      return true
    }
    return false
  }
}
