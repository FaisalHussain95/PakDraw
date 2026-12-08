package pk.pakdraw.scanner

import java.io.File
import java.io.OutputStream

/**
 * The only file-system seam of the PakScanner module (PD-003 AC4).
 *
 * The scanner holds identity data (frames, raw OCR, MRZ lines, full ID and DOB) in
 * memory only (CLAUDE.md "No PII at rest", "No temp files"). Any file access the
 * module could ever need goes through this interface, so that:
 * - production wires [NoFileScannerStorage], which refuses every create/write;
 * - JVM tests inject a recording implementation backed by stand-in cache/files dirs
 *   and assert that nothing was written.
 *
 * `scripts/check-scanner-file-io.js` fails CI if code under `pk/pakdraw/scanner`
 * (or scanner-core) touches the file system anywhere but in this file.
 *
 * Adding a production implementation that writes is an ADR-0001 amendment, not a
 * code change. The only foreseen exception in this module is the Tesseract `urd`
 * model data (PD-050), an open decision in ADR-0001 §10.2: read-only model data,
 * no identity content, through one dedicated parameterless method (e.g.
 * `ensureUrduModel()`) with a size and hash check, the only method the guard
 * would allow. The ADR-0001 §5 export fallback (ciphertext only,
 * `noBackupFilesDir`) does not belong to this module.
 */
interface ScannerStorage {
  /** Opens a stream that creates or truncates [name] in [area]. */
  fun openOutput(area: StorageArea, name: String): OutputStream

  /** Creates a temp file in [area]. */
  fun createTempFile(area: StorageArea, prefix: String, suffix: String?): File
}

/** App-private areas a caller could ask for. External storage is not representable. */
enum class StorageArea {
  CACHE,
  FILES,
  NO_BACKUP_FILES,
}

/**
 * Thrown when the scanner tries to touch the file system. The message is the fixed
 * ADR-0001 §8.4 code only: no path, file name, area or data. The module boundary
 * maps it to a rejection with [code].
 */
class ScannerStorageRefusedException : IllegalStateException(CODE) {
  val code: String = CODE

  companion object {
    /** ADR-0001 §8.4: an unexpected native failure. */
    const val CODE = "E_INTERNAL"
  }
}

/** Production storage: refuses everything, before touching any path. */
object NoFileScannerStorage : ScannerStorage {
  override fun openOutput(area: StorageArea, name: String): OutputStream =
      throw ScannerStorageRefusedException()

  override fun createTempFile(area: StorageArea, prefix: String, suffix: String?): File =
      throw ScannerStorageRefusedException()
}
