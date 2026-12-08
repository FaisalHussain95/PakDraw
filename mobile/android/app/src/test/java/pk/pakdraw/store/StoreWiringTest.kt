package pk.pakdraw.store

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Security review of PakStore: one process-wide repository and executor (M3), and the PakAuth
 * stub fails closed until step 4 (M2). The runtime identity itself is checked on a device in
 * PakStoreRuntimeInstrumentedTest.
 */
class StoreWiringTest {

  private val appMain = File(System.getProperty("pakdraw.repoRoot")!!, "mobile/android/app/src/main/java")

  private fun sources(): Map<String, String> =
      appMain.walkTopDown()
          .filter { it.isFile && it.extension in setOf("kt", "java") }
          .associate { it.path.substringAfter("src/main/java/") to it.readText() }

  @Test
  fun onlyTheRuntimeBuildsTheProductionRepositoryOrAStoreExecutor() {
    val all = sources()
    assertTrue(all.keys.any { it.endsWith("store/PakStoreRuntime.kt") })
    val callers = all.filter { (_, src) -> Regex("""(?<!fun )forProduction\(""").containsMatchIn(src) &&
        src.contains("PakStoreRepository") }.keys
    assertEquals(setOf("pk/pakdraw/store/PakStoreRuntime.kt"), callers)
    val ctor = all.filter { (path, src) ->
      !path.endsWith("PakStoreRepository.kt") && Regex("""\bPakStoreRepository\(""").containsMatchIn(src)
    }.keys
    assertEquals(emptySet<String>(), ctor)
    val executors = all.filter { (path, src) -> path.contains("/store/") && src.contains("Executors.") }.keys
    assertEquals(setOf("pk/pakdraw/store/PakStoreRuntime.kt"), executors)
    val module = all.getValue("pk/pakdraw/store/PakStoreModule.kt")
    assertTrue(module.contains("PakStoreRuntime.get("))
    assertFalse(module.contains("shutdown"))
  }

  /** M2: no PakAuth yet, so writes fail closed (E_PINS_PENDING) and no window ever opens. */
  @Test
  fun pakAuthStubFailsClosed() {
    val id = "AAAAAAAAAAAAAAAAAAAAAA"
    assertTrue(NoPakAuthYet.pinsPending(id))
    for (role in listOf("admin", "agent", "supervisor")) assertFalse(NoPakAuthYet.consumeWindow(id, role))
    assertEquals(StoreAuthorization.PinsSet(false, false, false), NoPakAuthYet.pinsSet(id))
  }
}
