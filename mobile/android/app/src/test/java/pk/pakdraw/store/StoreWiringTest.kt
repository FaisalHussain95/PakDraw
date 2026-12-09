package pk.pakdraw.store

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Security review of PakStore: one process-wide repository and executor (M3), shared with the
 * real PakAuth since step 4 (M2, D-43). The runtime identity itself is checked on a device in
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

  /**
   * Step 4 (PD-070 AC9, D-43): the fail-closed stub is gone, and the one runtime wires the real
   * PakAuth: its PIN rows go through the repository (StorePinStore), its windows back the
   * store's StoreAuthorization, and its module uses the shared runtime and executor.
   */
  @Test
  fun realPakAuthIsWiredThroughTheSingleRuntime() {
    val all = sources()
    assertFalse(all.values.any { it.contains("NoPakAuthYet") })
    val runtime = all.getValue("pk/pakdraw/store/PakStoreRuntime.kt")
    assertTrue(runtime.contains("PakAuth(StorePinStore(repository)"))
    assertTrue(runtime.contains("windows.consume("))
    assertTrue(runtime.contains("auth.windows.closeAll()"))
    val authModule = all.getValue("pk/pakdraw/auth/PakAuthModule.kt")
    assertTrue(authModule.contains("PakStoreRuntime.get("))
    assertTrue(authModule.contains("runtime.onBackground()"))
    assertFalse(authModule.contains("shutdown"))
    val authFiles = all.filterKeys { it.startsWith("pk/pakdraw/auth/") }
    assertTrue(authFiles.size >= 6)
    // PakAuth builds no executor, repository or PakAuth of its own outside the runtime.
    assertEquals(emptySet<String>(), authFiles.filterValues { it.contains("Executors.") }.keys)
    val pakAuthCtor = all.filter { (path, src) ->
      !path.endsWith("auth/PakAuth.kt") && Regex("""\bPakAuth\(""").containsMatchIn(src)
    }.keys
    assertEquals(setOf("pk/pakdraw/store/PakStoreRuntime.kt"), pakAuthCtor)
    val storeModule = all.getValue("pk/pakdraw/store/PakStoreModule.kt")
    assertTrue(storeModule.contains("runtime.onBackground()"))
    // Security recheck: windows start closed to the host and follow resume/pause.
    assertTrue(runtime.contains("AuthWindows(clock, hostActive = false)"))
    assertTrue(runtime.contains("auth.windows.onHostPaused()"))
    assertTrue(runtime.contains("auth.windows.onHostResumed()"))
    assertTrue(authModule.contains("override fun onHostResume() = runtime.onForeground()"))
    assertTrue(storeModule.contains("override fun onHostResume() = runtime.onForeground()"))
  }

  /** pk.pakdraw.auth does no file or database I/O itself: its persistence is the PinStore seam. */
  @Test
  fun authPackageHasNoStorageOfItsOwn() {
    val banned =
        Regex("""\b(?:SharedPreferences|getSharedPreferences|noBackupFilesDir|filesDir|cacheDir|openFileOutput|net\.zetetic|android\.database|java\.io\.File|FileOutputStream|Log\.[dviwe]\(|println\()""")
    val offenders =
        sources().filter { (path, src) -> path.startsWith("pk/pakdraw/auth/") && banned.containsMatchIn(src) }.keys
    assertEquals(emptySet<String>(), offenders)
  }
}
