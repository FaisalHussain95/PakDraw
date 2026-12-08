package pk.pakdraw.store

import java.io.File
import java.io.FileOutputStream

/**
 * The store's file layout (ADR-0005 §4). The only place in the app that resolves
 * `noBackupFilesDir` (enforced by `scripts/check-scanner-file-io.js`, rule
 * STORE-NO-BACKUP-DIR):
 * ```
 * <noBackupFilesDir>/pakdraw/index.db
 * <noBackupFilesDir>/pakdraw/events/<eventId>/event.db
 * <noBackupFilesDir>/pakdraw/events/<eventId>/dbkey.bin
 * ```
 * Event ids are validated before they become path segments. Nothing here is ever given to
 * JS, and no temp file is created.
 */
internal class StoreFiles(noBackupFilesDir: File) {

  val root: File = File(noBackupFilesDir, ROOT)
  val indexDb: File = File(root, "index.db")
  private val eventsDir: File = File(root, "events")

  fun eventDir(eventId: String): File = File(eventsDir, StoreValidation.requireEventId(eventId))

  fun eventDb(eventId: String): File = File(eventDir(eventId), "event.db")

  fun dbKeyBlob(eventId: String): File = File(eventDir(eventId), "dbkey.bin")

  fun ensureRoot() {
    if (!eventsDir.isDirectory && !eventsDir.mkdirs()) fail(StoreCode.E_STORE_UNAVAILABLE)
  }

  fun ensureEventDir(eventId: String) {
    val dir = eventDir(eventId)
    if (!dir.isDirectory && !dir.mkdirs()) fail(StoreCode.E_STORE_UNAVAILABLE)
  }

  /** Writes the wrapped-key blob (ciphertext only) in place and syncs it. */
  fun writeDbKeyBlob(eventId: String, blob: ByteArray) {
    FileOutputStream(dbKeyBlob(eventId)).use { out ->
      out.write(blob)
      out.fd.sync()
    }
  }

  fun readDbKeyBlob(eventId: String): ByteArray? {
    val f = dbKeyBlob(eventId)
    return if (f.isFile) f.readBytes() else null
  }

  /** Event ids that have a directory (for the launch sweep of orphans). */
  fun eventIdsOnDisk(): List<String> =
      eventsDir.listFiles()?.filter { it.isDirectory }?.map { it.name } ?: emptyList()

  /** Deletes an event's files: DB, its sidecars, the key blob, the directory. */
  fun deleteEventFiles(eventId: String) {
    val dir = eventDir(eventId)
    dir.listFiles()?.forEach { it.delete() }
    dir.delete()
  }

  /** Deletes an orphan directory whose name is not a valid event id (never followed). */
  fun deleteOrphanDir(name: String) {
    if (name.contains('/') || name == "." || name == "..") return
    val dir = File(eventsDir, name)
    dir.listFiles()?.forEach { it.delete() }
    dir.delete()
  }

  companion object {
    const val ROOT = "pakdraw"
  }
}
