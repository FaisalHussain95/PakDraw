package pk.pakdraw.auth

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test

/**
 * PakAuth rules (ADR-0001 A4 §11.1, §11.4; ADR-0004 §7, §8; PD-070 AC2, AC3, AC7, AC8, AC9;
 * PD-063; PD-091 AC2; D-39) on the JVM, with an injected clock, store and MAC. Fictitious PINs
 * and event ids only.
 */
class PakAuthTest {

  private val agentEvent = "AgentEventAAAAAAAAAAAA" // 22 chars, fictitious
  private val adminEvent = "AdminEventAAAAAAAAAAAA"

  private lateinit var clock: FakeClock
  private lateinit var store: FakePinStore
  private lateinit var mac: FakePinMac
  private lateinit var auth: PakAuth

  @Before
  fun setUp() {
    clock = FakeClock()
    store = FakePinStore()
    mac = FakePinMac()
    store.add(agentEvent, DeviceMode.AGENT)
    store.add(adminEvent, DeviceMode.ADMIN)
    auth = newAuth()
  }

  /** A new PakAuth over the same persisted rows: what a force-stop and restart gives. */
  private fun newAuth() = PakAuth(store, mac, clock, AuthWindows(clock))

  private fun code(block: () -> Unit): String? =
      try {
        block()
        null
      } catch (e: AuthException) {
        assertEquals(e.code.name, e.message)
        assertNull(e.cause)
        assertEquals(0, e.stackTrace.size)
        e.code.name
      }

  private fun readyAgent() {
    auth.setPin(agentEvent, "agent", "2468")
    auth.setPin(agentEvent, "supervisor", "13579")
  }

  /** A01 as after createEvent, then the first agent PIN set under the admin window (B1). */
  private fun readyAdmin() {
    auth.setInitialAdminPins(adminEvent, "8642", "97531")
    assertTrue(auth.verifyPin(adminEvent, "admin", "8642").ok)
    auth.setPin(adminEvent, "agent", "1122")
  }

  private fun failures(event: String, role: PinRole) = store.pins.getValue(event).getValue(role).failures

  private fun reuse(event: String, role: PinRole) = store.pins.getValue(event).getValue(role).reuseChecks

  // ------------------------------------------------------------------ format and roles

  @Test
  fun pinMustBeFourToSixAsciiDigits() {
    for (bad in listOf(null, "", "123", "1234567", "12a4", "12 34", "١٢٣٤", "１２３４", "-123")) {
      assertEquals(bad.toString(), "E_PIN_FORMAT", code { auth.setPin(agentEvent, "agent", bad) })
    }
    for (good in listOf("0000", "12345", "999999")) {
      store.pins.getValue(agentEvent).clear()
      auth.setPin(agentEvent, "agent", good)
    }
  }

  @Test
  fun rolesAreClosedAndTheAdminPinExistsOnlyOnTheAdminDevice() {
    assertEquals("E_INVALID_ARGUMENT", code { auth.setPin(agentEvent, "admin", "1234") })
    assertEquals("E_INVALID_ARGUMENT", code { auth.setPin(agentEvent, "Agent", "1234") })
    assertEquals("E_INVALID_ARGUMENT", code { auth.setPin(agentEvent, null, "1234") })
    assertEquals("E_INVALID_ARGUMENT", code { auth.verifyPin("short", "agent", "1234") })
    store.events.getValue(agentEvent).active = false
    assertEquals("E_INVALID_ARGUMENT", code { auth.setPin(agentEvent, "agent", "1234") })
  }

  // ------------------------------------------------------------------ pins_pending (M3)

  @Test
  fun agentIsPendingUntilAgentAndSupervisorPinsAreSet() {
    assertTrue(auth.pinsPending(agentEvent))
    assertEquals("E_PINS_PENDING", code { auth.verifyPin(agentEvent, "agent", "2468") })
    auth.setPin(agentEvent, "agent", "2468")
    assertTrue(auth.pinsPending(agentEvent))
    assertEquals("E_PINS_PENDING", code { auth.verifyPin(agentEvent, "agent", "2468") })
    assertEquals("E_PINS_PENDING", code { auth.requireWindow(agentEvent, PinRole.AGENT) })
    auth.setPin(agentEvent, "supervisor", "13579")
    assertFalse(auth.pinsPending(agentEvent))
    assertTrue(auth.verifyPin(agentEvent, "agent", "2468").ok)
  }

  @Test
  fun adminDeviceIsNotPendingOnceCreatedButA01AgentMustBeSetForItsOwnVerify() {
    auth.setInitialAdminPins(adminEvent, "8642", "97531")
    assertFalse(auth.pinsPending(adminEvent))
    assertTrue(auth.verifyPin(adminEvent, "admin", "8642").ok)
    assertEquals("E_PINS_PENDING", code { auth.verifyPin(adminEvent, "agent", "1122") })
  }

  // ------------------------------------------------------------------ first A01 agent PIN (B1)

  @Test
  fun theFirstA01AgentPinWithoutAWindowIsRefused() {
    auth.setInitialAdminPins(adminEvent, "8642", "97531")
    assertEquals("E_AUTH_REQUIRED", code { auth.setPin(adminEvent, "agent", "1122") })
    assertFalse(store.pins.getValue(adminEvent).containsKey(PinRole.AGENT))
    // An agent window cannot exist yet, and the first supervisor PIN on A01 is createEvent's.
    val fresh = "FreshAdminBBBBBBBBBBBB"
    store.add(fresh, DeviceMode.ADMIN)
    assertEquals("E_AUTH_REQUIRED", code { auth.setPin(fresh, "supervisor", "97531") })
    // Agent devices keep the windowless in-person setup.
    auth.setPin(agentEvent, "agent", "2468")
  }

  @Test
  fun theFirstA01AgentPinNeedsAndConsumesAnAdminOrSupervisorWindow() {
    auth.setInitialAdminPins(adminEvent, "8642", "97531")
    assertTrue(auth.verifyPin(adminEvent, "admin", "8642").ok)
    auth.setPin(adminEvent, "agent", "1122")
    assertFalse(auth.windows.isOpen(adminEvent, PinRole.ADMIN))
    store.pins.getValue(adminEvent).remove(PinRole.AGENT)
    assertTrue(auth.verifyPin(adminEvent, "supervisor", "97531").ok)
    auth.setPin(adminEvent, "agent", "3344")
    assertFalse(auth.windows.isOpen(adminEvent, PinRole.SUPERVISOR))
    assertTrue(auth.verifyPin(adminEvent, "agent", "3344").ok)
    assertEquals(emptyList<Pair<PinAudit, PinRole>>(), store.audits) // a first set is not a reset
  }

  // ------------------------------------------------------------------ verifier at rest (AC3)

  @Test
  fun onlyASaltedKeystoreVerifierIsStoredNeverThePin() {
    readyAgent()
    val rec = store.pins.getValue(agentEvent).getValue(PinRole.AGENT)
    assertEquals(16, rec.salt.size)
    assertEquals(32, rec.verifier.size)
    assertFalse(String(rec.verifier, Charsets.ISO_8859_1).contains("2468"))
    assertEquals("PinRecord(redacted)", rec.toString())
    // Same PIN, other role: different verifier (role and salt are in the message).
    val sup = store.pins.getValue(agentEvent).getValue(PinRole.SUPERVISOR)
    assertFalse(rec.salt.contentEquals(sup.salt))
    // Re-setting the same PIN draws a new salt and verifier.
    assertTrue(auth.verifyPin(agentEvent, "agent", "2468").ok)
    auth.setPin(agentEvent, "agent", "2468")
    val again = store.pins.getValue(agentEvent).getValue(PinRole.AGENT)
    assertFalse(rec.verifier.contentEquals(again.verifier))
    assertTrue(agentEvent in mac.keys)
  }

  // ------------------------------------------------------------------ changes and resets

  @Test
  fun changingAnExistingPinNeedsItsOwnWindowOrASupervisorWindowForTheAgentOnly() {
    readyAgent()
    assertEquals("E_AUTH_REQUIRED", code { auth.setPin(agentEvent, "agent", "3579") })
    assertEquals("E_AUTH_REQUIRED", code { auth.setPin(agentEvent, "supervisor", "3579") })

    assertTrue(auth.verifyPin(agentEvent, "agent", "2468").ok)
    assertEquals("E_AUTH_REQUIRED", code { auth.setPin(agentEvent, "supervisor", "3579") })
    auth.setPin(agentEvent, "agent", "3579") // own window, consumed
    assertEquals("E_AUTH_REQUIRED", code { auth.setPin(agentEvent, "agent", "4680") })
    assertTrue(auth.verifyPin(agentEvent, "agent", "3579").ok)

    assertTrue(auth.verifyPin(agentEvent, "supervisor", "13579").ok)
    auth.setPin(agentEvent, "agent", "5791") // supervisor window resets the agent PIN
    assertEquals(listOf(PinAudit.RESET to PinRole.AGENT), store.audits)
    assertTrue(auth.verifyPin(agentEvent, "agent", "5791").ok)
  }

  @Test
  fun nothingEverResetsTheAdminPin() {
    readyAdmin()
    assertEquals("E_AUTH_REQUIRED", code { auth.setPin(adminEvent, "admin", "4444") })
    assertTrue(auth.verifyPin(adminEvent, "supervisor", "97531").ok)
    assertEquals("E_AUTH_REQUIRED", code { auth.setPin(adminEvent, "admin", "4444") })
    assertTrue(auth.verifyPin(adminEvent, "agent", "1122").ok)
    assertEquals("E_AUTH_REQUIRED", code { auth.setPin(adminEvent, "admin", "4444") })
    assertEquals("E_AUTH_REQUIRED", code { auth.setInitialAdminPins(adminEvent, "4444", "5555") })
    // Only the admin itself changes it.
    assertTrue(auth.verifyPin(adminEvent, "admin", "8642").ok)
    auth.setPin(adminEvent, "admin", "4444")
    assertTrue(auth.verifyPin(adminEvent, "admin", "4444").ok)
    // The first admin PIN comes only from createEvent.
    val fresh = "FreshAdminAAAAAAAAAAAA"
    store.add(fresh, DeviceMode.ADMIN)
    assertEquals("E_AUTH_REQUIRED", code { auth.setPin(fresh, "admin", "4444") })
  }

  // ------------------------------------------------------------------ reuse (L13)

  @Test
  fun supervisorAndA01AgentMustDifferFromTheAdminPin() {
    assertEquals("E_PIN_REUSED", code { auth.setInitialAdminPins(adminEvent, "8642", "8642") })
    assertEquals(emptyMap<PinRole, PinRecord>(), store.pins.getValue(adminEvent))
    auth.setInitialAdminPins(adminEvent, "8642", "97531")
    assertTrue(auth.verifyPin(adminEvent, "admin", "8642").ok)
    assertEquals("E_PIN_REUSED", code { auth.setPin(adminEvent, "agent", "8642") })
    assertFalse(store.pins.getValue(adminEvent).containsKey(PinRole.AGENT))
    assertTrue(auth.verifyPin(adminEvent, "admin", "8642").ok)
    auth.setPin(adminEvent, "agent", "1122")
    assertTrue(auth.verifyPin(adminEvent, "supervisor", "97531").ok)
    assertEquals("E_PIN_REUSED", code { auth.setPin(adminEvent, "supervisor", "8642") })
    assertTrue(auth.verifyPin(adminEvent, "supervisor", "97531").ok)
    auth.setPin(adminEvent, "supervisor", "246802")
    assertTrue(auth.verifyPin(adminEvent, "admin", "8642").ok)
    assertEquals("E_PIN_REUSED", code { auth.setPin(adminEvent, "admin", "246802") })
    assertTrue(auth.verifyPin(adminEvent, "admin", "8642").ok)
    assertEquals("E_PIN_REUSED", code { auth.setPin(adminEvent, "admin", "1122") })
    assertTrue(auth.verifyPin(adminEvent, "admin", "8642").ok)
    auth.setPin(adminEvent, "admin", "1357")
  }

  // ------------------------------------------------------------------ agent ≠ supervisor (M3, §11.9 item 7)

  @Test
  fun agentAndSupervisorPinsDifferOnEveryDevice() {
    auth.setPin(agentEvent, "agent", "2468")
    assertEquals("E_PIN_REUSED", code { auth.setPin(agentEvent, "supervisor", "2468") })
    assertEquals(1, reuse(agentEvent, PinRole.AGENT)) // charged to the reuse budget
    assertEquals(0, failures(agentEvent, PinRole.AGENT)) // never to the login budget
    auth.setPin(agentEvent, "supervisor", "13579")
    assertTrue(auth.verifyPin(agentEvent, "agent", "2468").ok)
    assertEquals("E_PIN_REUSED", code { auth.setPin(agentEvent, "agent", "13579") })
    readyAdmin()
    assertTrue(auth.verifyPin(adminEvent, "agent", "1122").ok)
    assertEquals("E_PIN_REUSED", code { auth.setPin(adminEvent, "agent", "97531") })
    assertTrue(auth.verifyPin(adminEvent, "supervisor", "97531").ok)
    assertEquals("E_PIN_REUSED", code { auth.setPin(adminEvent, "supervisor", "1122") })
  }

  // ------------------------------------------------------------------ reuse-check budget (M2, §11.9 item 3)

  @Test
  fun guessingThroughRepeatedSelfChangesHitsTheReuseBackoff() {
    readyAdmin()
    assertTrue(auth.verifyPin(adminEvent, "supervisor", "97531").ok) // fresh budgets
    assertTrue(auth.verifyPin(adminEvent, "admin", "8642").ok)
    // An A01 agent tests admin PINs by changing its own PIN: 4 free checks, the 5th is charged
    // into the 30 s wait, the 6th is refused, and refused checks compare and charge nothing.
    val guesses = listOf("1001", "1002", "1003", "1004", "1005")
    var current = "1122"
    for (g in guesses) {
      assertTrue(auth.verifyPin(adminEvent, "agent", current).ok)
      auth.setPin(adminEvent, "agent", g)
      current = g
    }
    assertEquals(5, reuse(adminEvent, PinRole.ADMIN))
    assertTrue(auth.verifyPin(adminEvent, "agent", current).ok)
    assertEquals("E_PIN_LOCKED", code { auth.setPin(adminEvent, "agent", "8642") })
    assertEquals(5, reuse(adminEvent, PinRole.ADMIN))
    assertTrue(auth.verifyPin(adminEvent, "agent", current).ok)
    assertEquals("E_PIN_LOCKED", code { auth.setPin(adminEvent, "agent", "1006") })
    // The schedule continues: after 30 s one more check, then 60 s.
    clock.elapsed += 30_000
    assertTrue(auth.verifyPin(adminEvent, "agent", current).ok)
    auth.setPin(adminEvent, "agent", "1006")
    clock.elapsed += 59_000
    assertTrue(auth.verifyPin(adminEvent, "agent", "1006").ok)
    assertEquals("E_PIN_LOCKED", code { auth.setPin(adminEvent, "agent", "1007") })
    // Logins are untouched: the admin signs in at once, which also resets its reuse budget.
    assertEquals(0, failures(adminEvent, PinRole.ADMIN))
    assertEquals(PakAuth.VerifyResult(true, false, 0), auth.verifyPin(adminEvent, "admin", "8642"))
    assertEquals(0, reuse(adminEvent, PinRole.ADMIN))
  }

  @Test
  fun tenAdminPinChangesSpacedLikeAHumanAllSucceedAndLeaveLoginsAlone() {
    readyAdmin()
    assertTrue(auth.verifyPin(adminEvent, "supervisor", "97531").ok) // fresh budget
    var current = "8642"
    for (i in 1..10) {
      clock.elapsed += 3_600_000 // a human pace, longer than any reuse wait
      assertTrue(auth.verifyPin(adminEvent, "admin", current).ok)
      val next = "50${i}0"
      assertNull(code { auth.setPin(adminEvent, "admin", next) })
      current = next
    }
    assertTrue(auth.verifyPin(adminEvent, "admin", current).ok)
    assertEquals(0, failures(adminEvent, PinRole.AGENT))
    assertEquals(0, failures(adminEvent, PinRole.SUPERVISOR))
    assertEquals(10, reuse(adminEvent, PinRole.SUPERVISOR)) // charged, never reset by the admin
    assertTrue(auth.verifyPin(adminEvent, "supervisor", "97531").ok)
    assertEquals(0, reuse(adminEvent, PinRole.SUPERVISOR))
  }

  @Test
  fun aSupervisorResetsTheA01AgentPinWhileTheAdminIsInLoginBackoff() {
    readyAdmin()
    for (i in 1..10) {
      clock.elapsed += 3_600_000
      auth.verifyPin(adminEvent, "agent", "0000")
    }
    for (i in 1..9) {
      clock.elapsed += 3_600_000
      auth.verifyPin(adminEvent, "admin", "0000")
    }
    assertEquals(PakAuth.VerifyResult(false, true, 3600), auth.verifyPin(adminEvent, "admin", "8642"))
    assertTrue(auth.verifyPin(adminEvent, "supervisor", "97531").ok)
    auth.setPin(adminEvent, "agent", "6655") // admin still in its 1 h login wait
    assertEquals(9, failures(adminEvent, PinRole.ADMIN))
    assertTrue(auth.verifyPin(adminEvent, "agent", "6655").ok)
    assertEquals(listOf(PinAudit.LOCKED to PinRole.AGENT, PinAudit.RESET to PinRole.AGENT), store.audits)
  }

  @Test
  fun aKillMidCheckLeavesTheReuseChargeCounted() {
    readyAdmin()
    assertTrue(auth.verifyPin(adminEvent, "supervisor", "97531").ok)
    assertTrue(auth.verifyPin(adminEvent, "admin", "8642").ok)
    mac.failNext = true
    try {
      auth.setPin(adminEvent, "admin", "4321")
      fail("expected the simulated death")
    } catch (_: IllegalStateException) {
      // expected
    }
    assertEquals(1, reuse(adminEvent, PinRole.SUPERVISOR))
    assertEquals(1, reuse(adminEvent, PinRole.AGENT))
    assertEquals(0, failures(adminEvent, PinRole.SUPERVISOR))
  }

  @Test
  fun reuseChecksNeverTouchLoginCountsNorLockTheAgentForGood() {
    readyAdmin()
    for (i in 1..9) {
      clock.elapsed += 3_600_000
      auth.verifyPin(adminEvent, "agent", "0000")
    }
    for (i in 1..12) {
      clock.elapsed += 3_600_000
      assertTrue(auth.verifyPin(adminEvent, "admin", "8642").ok)
      assertEquals("E_PIN_REUSED", code { auth.setPin(adminEvent, "admin", "1122") })
    }
    assertEquals(9, failures(adminEvent, PinRole.AGENT))
    assertEquals(12, reuse(adminEvent, PinRole.AGENT))
    assertFalse(PinBackoff.permanentlyLocked(PinRole.AGENT, failures(adminEvent, PinRole.AGENT)))
    assertEquals(emptyList<Pair<PinAudit, PinRole>>(), store.audits)
  }

  @Test
  fun theReuseWaitSurvivesRestartAndReArmsAfterReboot() {
    readyAgent()
    var current = "2468"
    for (g in listOf("1001", "1002", "1003", "1004", "1005")) {
      assertTrue(auth.verifyPin(agentEvent, "agent", current).ok)
      auth.setPin(agentEvent, "agent", g) // each self-change compares against the supervisor
      current = g
    }
    assertEquals(5, reuse(agentEvent, PinRole.SUPERVISOR))
    auth = newAuth() // force-stop and relaunch: the persisted wait is still in force
    assertTrue(auth.verifyPin(agentEvent, "agent", current).ok)
    assertEquals("E_PIN_LOCKED", code { auth.setPin(agentEvent, "agent", "1006") })
    clock.elapsed += 10_000
    assertEquals(
        20_000,
        PinBackoff.reuseRemainingMs(store.pins.getValue(agentEvent).getValue(PinRole.SUPERVISOR), clock.elapsed, clock.boot),
    )
    clock.boot += 1
    clock.elapsed = 5_000
    assertEquals(
        25_000,
        PinBackoff.reuseRemainingMs(store.pins.getValue(agentEvent).getValue(PinRole.SUPERVISOR), clock.elapsed, clock.boot),
    )
  }

  // ------------------------------------------------------------------ windows spent by comparisons (L2)

  @Test
  fun eReusedSpendsTheWindow() {
    readyAgent()
    assertTrue(auth.verifyPin(agentEvent, "agent", "2468").ok)
    assertEquals("E_PIN_REUSED", code { auth.setPin(agentEvent, "agent", "13579") })
    assertEquals("E_AUTH_REQUIRED", code { auth.setPin(agentEvent, "agent", "3579") })
  }

  // ------------------------------------------------------------------ background race (L1)

  @Test
  fun aVerifyQueuedBeforeBackgroundOpensNoWindowAfterIt() {
    readyAgent()
    val generation = auth.windows.generation() // read on the JS thread when the call is made
    auth.windows.closeAll() // app goes to background before the executor runs the verify
    val r = auth.verifyPin(agentEvent, "supervisor", "13579", generation)
    assertTrue(r.ok)
    assertFalse(auth.windows.isOpen(agentEvent, PinRole.SUPERVISOR))
    assertEquals("E_AUTH_REQUIRED", code { auth.requireWindow(agentEvent, PinRole.SUPERVISOR) })
    // A verify made after the background opens its window as usual.
    assertTrue(auth.verifyPin(agentEvent, "supervisor", "13579", auth.windows.generation()).ok)
    assertTrue(auth.windows.isOpen(agentEvent, PinRole.SUPERVISOR))
    // Expiry alone does not void a verify in flight (only closeAll does).
    val g = auth.windows.generation()
    clock.elapsed += 31_000
    assertFalse(auth.windows.isOpen(agentEvent, PinRole.SUPERVISOR))
    assertTrue(auth.verifyPin(agentEvent, "agent", "2468", g).ok)
    assertTrue(auth.windows.isOpen(agentEvent, PinRole.AGENT))
  }

  @Test
  fun aVerifyWhileTheHostIsPausedOpensNoWindow() {
    readyAgent()
    assertTrue(auth.verifyPin(agentEvent, "supervisor", "13579").ok)
    auth.windows.onHostPaused() // activity paused: the open window is dropped
    assertFalse(auth.windows.isOpen(agentEvent, PinRole.SUPERVISOR))
    // JS starts a verify after backgrounding, with the generation read after the pause.
    val r = auth.verifyPin(agentEvent, "supervisor", "13579", auth.windows.generation())
    assertTrue(r.ok) // the PIN result is still reported (and its counters reset)
    assertFalse(auth.windows.isOpen(agentEvent, PinRole.SUPERVISOR))
    assertEquals("E_AUTH_REQUIRED", code { auth.requireWindow(agentEvent, PinRole.SUPERVISOR) })
    assertFalse(auth.windows.open(agentEvent, PinRole.SUPERVISOR)) // no generation either
    // Resume does not reopen anything; a new verify does.
    auth.windows.onHostResumed()
    assertFalse(auth.windows.isOpen(agentEvent, PinRole.SUPERVISOR))
    assertTrue(auth.verifyPin(agentEvent, "supervisor", "13579", auth.windows.generation()).ok)
    assertTrue(auth.windows.isOpen(agentEvent, PinRole.SUPERVISOR))
  }

  @Test
  fun windowsBuiltClosedToTheHostOpenNothingUntilTheFirstResume() {
    val w = AuthWindows(clock, hostActive = false)
    assertFalse(w.open(agentEvent, PinRole.AGENT))
    w.onHostResumed()
    assertTrue(w.open(agentEvent, PinRole.AGENT))
    assertTrue(w.consume(agentEvent, PinRole.AGENT))
  }

  // ------------------------------------------------------------------ backoff (AC3, ADR-0004 §8)

  @Test
  fun backoffFollowsTheScheduleAndASuccessResetsIt() {
    readyAgent()
    for (i in 1..4) assertEquals(PakAuth.VerifyResult(false, false, 0), auth.verifyPin(agentEvent, "supervisor", "0000"))
    assertEquals(PakAuth.VerifyResult(false, true, 30), auth.verifyPin(agentEvent, "supervisor", "0000"))
    // During the wait: nothing compared, nothing counted, even the right PIN.
    clock.elapsed += 10_000
    assertEquals(PakAuth.VerifyResult(false, true, 20), auth.verifyPin(agentEvent, "supervisor", "13579"))
    assertEquals(5, failures(agentEvent, PinRole.SUPERVISOR))
    assertNull(auth.windows.takeIf { it.isOpen(agentEvent, PinRole.SUPERVISOR) })
    val expected = listOf(60L, 300L, 900L, 3600L, 3600L, 3600L)
    clock.elapsed += 20_000
    for (wait in expected) {
      assertEquals(PakAuth.VerifyResult(false, true, wait), auth.verifyPin(agentEvent, "supervisor", "0000"))
      clock.elapsed += wait * 1000
    }
    assertEquals(11, failures(agentEvent, PinRole.SUPERVISOR)) // supervisor never locks for good
    assertTrue(auth.verifyPin(agentEvent, "supervisor", "13579").ok)
    assertEquals(0, failures(agentEvent, PinRole.SUPERVISOR))
    assertEquals(PakAuth.VerifyResult(false, false, 0), auth.verifyPin(agentEvent, "supervisor", "0000"))
  }

  @Test
  fun aWrongFormatGuessIsCountedLikeAnyWrongPin() {
    readyAgent()
    assertEquals(PakAuth.VerifyResult(false, false, 0), auth.verifyPin(agentEvent, "agent", "12"))
    assertEquals(PakAuth.VerifyResult(false, false, 0), auth.verifyPin(agentEvent, "agent", null))
    assertEquals(2, failures(agentEvent, PinRole.AGENT))
  }

  @Test
  fun countAndWaitSurviveForceStopAndRestart() {
    readyAgent()
    repeat(5) { auth.verifyPin(agentEvent, "agent", "0000") }
    clock.elapsed += 5_000
    auth = newAuth() // process killed and restarted, same boot
    assertEquals(PakAuth.VerifyResult(false, true, 25), auth.verifyPin(agentEvent, "agent", "2468"))
    clock.elapsed += 25_000
    auth = newAuth()
    assertEquals(PakAuth.VerifyResult(false, true, 60), auth.verifyPin(agentEvent, "agent", "0000"))
    assertEquals(6, failures(agentEvent, PinRole.AGENT))
  }

  @Test
  fun theFailureIsWrittenBeforeTheComparisonSoAKillCannotSkipIt() {
    readyAgent()
    mac.failNext = true // the process dies inside the comparison
    try {
      auth.verifyPin(agentEvent, "agent", "0000")
      fail("expected the simulated death")
    } catch (_: IllegalStateException) {
      // expected
    }
    assertEquals(1, failures(agentEvent, PinRole.AGENT))
  }

  @Test
  fun aRebootReArmsTheFullWaitFromBoot() {
    readyAgent()
    repeat(5) { auth.verifyPin(agentEvent, "agent", "0000") }
    clock.elapsed += 30_000
    auth.verifyPin(agentEvent, "agent", "0000") // 6 failures: 60 s
    clock.elapsed += 50_000 // 10 s left
    clock.boot += 1
    clock.elapsed = 15_000 // 15 s after the reboot
    auth = newAuth()
    assertEquals(PakAuth.VerifyResult(false, true, 45), auth.verifyPin(agentEvent, "agent", "2468"))
    // Unknown boot count: a backwards elapsed clock is a reboot too.
    clock.boot = -1
    store.pins.getValue(agentEvent).computeIfPresent(PinRole.AGENT) { _, r ->
      PinRecord(r.salt, r.verifier, r.failures, 900_000L, -1)
    }
    clock.elapsed = 20_000
    assertEquals(PakAuth.VerifyResult(false, true, 40), auth.verifyPin(agentEvent, "agent", "2468"))
  }

  @Test
  fun theWallClockPlaysNoPart() {
    // PakAuth has no wall-clock input at all: only elapsedRealtime and the boot count.
    val src = java.io.File(System.getProperty("pakdraw.repoRoot")!!, "mobile/android/app/src/main/java/pk/pakdraw/auth")
    val offenders =
        src.listFiles()!!.filter { Regex("""currentTimeMillis|Calendar\.|java\.time|Date\(""").containsMatchIn(it.readText()) }
    assertEquals(emptyList<String>(), offenders.map { it.name })
  }

  @Test
  fun theAgentPinLocksAfterTenFailuresUntilASupervisorSetsANewOne() {
    readyAgent()
    for (i in 1..10) {
      clock.elapsed += 3_600_000
      auth.verifyPin(agentEvent, "agent", "0000")
    }
    assertEquals(listOf(PinAudit.LOCKED to PinRole.AGENT), store.audits)
    clock.elapsed += 10 * 3_600_000
    assertEquals(PakAuth.VerifyResult(false, true, 0), auth.verifyPin(agentEvent, "agent", "2468"))
    assertEquals(10, failures(agentEvent, PinRole.AGENT))
    // The agent cannot open its own window; the supervisor resets it.
    assertEquals("E_AUTH_REQUIRED", code { auth.setPin(agentEvent, "agent", "3690") })
    assertTrue(auth.verifyPin(agentEvent, "supervisor", "13579").ok)
    auth.setPin(agentEvent, "agent", "3690")
    assertEquals(0, failures(agentEvent, PinRole.AGENT))
    assertTrue(auth.verifyPin(agentEvent, "agent", "3690").ok)
  }

  // ------------------------------------------------------------------ windows (AC8, A4 §11.1)

  @Test
  fun aWindowIsOpenedBySuccessOnlyForThatRoleAndServesOneCall() {
    readyAgent()
    auth.verifyPin(agentEvent, "supervisor", "0000")
    assertEquals("E_AUTH_REQUIRED", code { auth.requireWindow(agentEvent, PinRole.SUPERVISOR) })
    assertTrue(auth.verifyPin(agentEvent, "agent", "2468").ok)
    assertEquals("E_AUTH_REQUIRED", code { auth.requireWindow(agentEvent, PinRole.SUPERVISOR) })
    assertTrue(auth.verifyPin(agentEvent, "supervisor", "13579").ok)
    assertFalse(auth.windows.consume(adminEvent, PinRole.SUPERVISOR)) // other event
    auth.requireWindow(agentEvent, PinRole.SUPERVISOR)
    // Two privileged actions in a row need two PIN entries.
    assertEquals("E_AUTH_REQUIRED", code { auth.requireWindow(agentEvent, PinRole.SUPERVISOR) })
  }

  @Test
  fun aWindowExpiresAfterThirtySeconds() {
    readyAgent()
    assertTrue(auth.verifyPin(agentEvent, "supervisor", "13579").ok)
    clock.elapsed += 29_999
    assertTrue(auth.windows.isOpen(agentEvent, PinRole.SUPERVISOR))
    clock.elapsed += 1
    assertEquals("E_AUTH_REQUIRED", code { auth.requireWindow(agentEvent, PinRole.SUPERVISOR) })
  }

  @Test
  fun lockSessionAndANewVerificationCloseEarlierWindows() {
    readyAgent()
    assertTrue(auth.verifyPin(agentEvent, "supervisor", "13579").ok)
    auth.lockSession(agentEvent)
    assertEquals("E_AUTH_REQUIRED", code { auth.requireWindow(agentEvent, PinRole.SUPERVISOR) })
    assertTrue(auth.verifyPin(agentEvent, "supervisor", "13579").ok)
    assertTrue(auth.verifyPin(agentEvent, "agent", "2468").ok)
    assertFalse(auth.windows.isOpen(agentEvent, PinRole.SUPERVISOR))
    // lockSession closes windows even when the event id is then refused.
    assertTrue(auth.verifyPin(agentEvent, "agent", "2468").ok)
    assertEquals("E_INVALID_ARGUMENT", code { auth.lockSession("bad") })
    assertFalse(auth.windows.isOpen(agentEvent, PinRole.AGENT))
  }

  // ------------------------------------------------------------------ no PIN in any failure

  @Test
  fun noFailureCarriesThePin() {
    readyAdmin()
    val pins = listOf("8642", "97531", "1122", "4321")
    val calls: List<() -> Unit> =
        listOf(
            { auth.setPin(adminEvent, "admin", "4321") },
            { auth.setPin(adminEvent, "agent", "8642") },
            { auth.setPin(adminEvent, "agent", "86x2") },
            { auth.setInitialAdminPins(adminEvent, "8642", "8642") },
            { auth.verifyPin(adminEvent, "nobody", "8642") },
        )
    for (c in calls) {
      try {
        c()
      } catch (e: Throwable) {
        val text = e.toString() + e.message + e.stackTrace.joinToString()
        for (p in pins) assertFalse(text.contains(p))
        assertTrue(e is AuthException)
      }
    }
  }

  @Test
  fun digitsAreAsciiBytesOfTheRightLength() {
    assertArrayEquals(byteArrayOf(0x30, 0x39, 0x31, 0x38), PinFormat.digits("0918"))
    assertNull(PinFormat.digits("٠٩١٨"))
  }
}
