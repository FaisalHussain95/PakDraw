package pk.pakdraw.scanner

import java.io.File
import java.io.OutputStream
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/**
 * PD-003 AC4: the module creates no file in cache/files dirs.
 *
 * Temp dirs stand in for the app's cacheDir / filesDir / noBackupFilesDir. A recording
 * [ScannerStorage] really writes into them, so any file access by the module's
 * operations would show up both as a recorded call and as a file on disk.
 */
class ScannerStorageTest {

  @get:Rule val tmp = TemporaryFolder()

  /** Test double: writes for real into the stand-in dirs and counts every call. */
  private class RecordingStorage(private val dirs: Map<StorageArea, File>) : ScannerStorage {
    var calls = 0
      private set

    override fun openOutput(area: StorageArea, name: String): OutputStream {
      calls++
      return File(dirs.getValue(area), name).outputStream()
    }

    override fun createTempFile(area: StorageArea, prefix: String, suffix: String?): File {
      calls++
      return File.createTempFile(prefix, suffix, dirs.getValue(area))
    }
  }

  private fun standInDirs(): Map<StorageArea, File> =
      mapOf(
          StorageArea.CACHE to tmp.newFolder("cache"),
          StorageArea.FILES to tmp.newFolder("files"),
          StorageArea.NO_BACKUP_FILES to tmp.newFolder("no_backup"),
      )

  private fun filesUnder(dirs: Map<StorageArea, File>): List<File> =
      dirs.values.flatMap { dir -> dir.walkTopDown().filter { it != dir }.toList() }

  @Test
  fun moduleOperationsCreateNoFileInCacheOrFilesDirs() {
    val dirs = standInDirs()
    val storage = RecordingStorage(dirs)
    val ops = PakScannerOperations(storage)

    // Every public operation of the module today (spec: getInfo only). Repeated, as JS may.
    repeat(3) {
      val info = ops.info()
      assertEquals(PakScannerOperations.Info(info.moduleVersion, true), info)
    }

    assertEquals("storage calls", 0, storage.calls)
    assertEquals("files in stand-in cache/files dirs", emptyList<File>(), filesUnder(dirs))
  }

  @Test
  fun recordingStorageWouldDetectAWrite() {
    // Guards the test above against a probe that can never fire.
    val dirs = standInDirs()
    val storage = RecordingStorage(dirs)
    storage.openOutput(StorageArea.CACHE, "probe").use { it.write(1) }
    storage.createTempFile(StorageArea.FILES, "probe", null)
    assertEquals(2, storage.calls)
    assertEquals(2, filesUnder(dirs).size)
  }

  @Test
  fun productionOperationsUseTheRefusingStorage() {
    assertSame(NoFileScannerStorage, PakScannerOperations.forProduction().storage)
  }

  @Test
  fun productionStorageRefusesEveryCreateOrWriteWithAFixedCode() {
    val secretName = "fictitious-card-front.bin"
    val attempts: List<() -> Any> =
        StorageArea.values().flatMap { area ->
          listOf(
              { NoFileScannerStorage.openOutput(area, secretName) },
              { NoFileScannerStorage.createTempFile(area, secretName, ".jpg") },
          )
        }
    for (attempt in attempts) {
      try {
        attempt()
        fail("NoFileScannerStorage must refuse")
      } catch (e: ScannerStorageRefusedException) {
        assertEquals("E_INTERNAL", e.code)
        // ADR-0001 §8.4: the message is the code; no path, name, area or data.
        assertEquals("E_INTERNAL", e.message)
        assertTrue(Regex("^E_[A-Z_]+$").matches(e.code))
        assertEquals(null, e.cause)
      }
    }
    // Nothing reached the JVM temp dir or the working dir either.
    val tmpDir = File(System.getProperty("java.io.tmpdir"))
    assertFalse(tmpDir.listFiles().orEmpty().any { it.name.startsWith("fictitious-") })
    assertFalse(File(secretName).exists())
  }
}
