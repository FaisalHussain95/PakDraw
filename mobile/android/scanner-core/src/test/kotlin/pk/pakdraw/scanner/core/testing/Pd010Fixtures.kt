package pk.pakdraw.scanner.core.testing

import java.io.File
import pk.pakdraw.scanner.core.ocr.Box
import pk.pakdraw.scanner.core.ocr.OcrBlock

/**
 * Shared loader for the PD-010 fictitious fixtures (`fixtures/synthetic/`, the `.json` files), read in place
 * through the `pakdraw.fixturesDir` system property set by scanner-core/build.gradle.kts (the same
 * mechanism as `pakdraw.testVectorsDir` for the golden vectors). Nothing is copied into the test
 * tree. A missing folder or file fails the test: the fixtures are never skipped.
 *
 * - [fronts] delegates to [SyntheticFronts] (PD-016 already loads `fronts.json`).
 * - [backs]: `backs.json`, OCR blocks of Smart CNIC / Smart NICOP backs.
 * - [mrz]: `mrz.json`, TD1 triplets (valid, corrupted, structural).
 *
 * `role` is a test annotation; the code under test only ever sees [OcrBlock] text and box.
 * Every fixture's `toString` is its id: no value from the card is printed by a failing assertion
 * unless a test puts it in its own message (tests here never do).
 */
object Pd010Fixtures {

  private fun dir(): File {
    val d =
        System.getProperty("pakdraw.fixturesDir")
            ?: error("pakdraw.fixturesDir is not set (scanner-core/build.gradle.kts)")
    return File(d)
  }

  @Suppress("UNCHECKED_CAST")
  private fun load(name: String): List<Map<String, Any?>> {
    val f = File(dir(), name)
    check(f.isFile) { "$name not found in ${f.parent}" }
    val root = MiniJson.parse(f.readText(Charsets.UTF_8)) as Map<String, Any?>
    check(root["fictitious"] == true) { "$name must be marked fictitious" }
    check((root["schemaVersion"] as Double).toInt() == 1) { "$name: unsupported schemaVersion" }
    val list = root["fixtures"] as List<Map<String, Any?>>
    for (fx in list) check(fx["fictitious"] == true) { "${fx["id"]}: not marked fictitious" }
    return list
  }

  /** `index.json` counts, to pin the set the tests ran on. */
  @Suppress("UNCHECKED_CAST")
  val counts: Map<String, Int> by lazy {
    val f = File(dir(), "index.json")
    check(f.isFile) { "index.json not found" }
    val root = MiniJson.parse(f.readText(Charsets.UTF_8)) as Map<String, Any?>
    (root["counts"] as Map<String, Double>).mapValues { it.value.toInt() }
  }

  val fronts: List<SyntheticFronts.Front>
    get() = SyntheticFronts.all

  // ---- backs ----

  class Back(
      val id: String,
      val family: String,
      val variants: List<String>,
      val pairsWithFront: String?,
      val blocks: List<OcrBlock>,
      val roles: List<String>,
      /** `one` | `ambiguous` | `none`. */
      val idResult: String,
      val idCandidates: List<String>,
      val mrzPresent: Boolean,
      /** The 12-digit serial and, on NICOP, the document number. */
      val neverReturned: List<String>,
  ) {
    val clean: Boolean
      get() = "clean" in variants

    /** Text of the blocks annotated [role] (test-side only). */
    fun textsOf(role: String): List<String> =
        blocks.filterIndexed { i, _ -> roles[i] == role }.map { it.text }

    override fun toString(): String = id
  }

  @Suppress("UNCHECKED_CAST")
  val backs: List<Back> by lazy {
    load("backs.json").map { fx ->
      check(fx["kind"] == "back")
      val blocks = fx["blocks"] as List<Map<String, Any?>>
      val expected = fx["expected"] as Map<String, Any?>
      val idc = expected["idCandidates"] as Map<String, Any?>
      Back(
          id = fx["id"] as String,
          family = fx["family"] as String,
          variants = fx["variants"] as List<String>,
          pairsWithFront = fx["pairsWithFront"] as String?,
          blocks = blocks.map(::block),
          roles = blocks.map { it["role"] as String },
          idResult = idc["result"] as String,
          idCandidates = idc["candidates"] as List<String>,
          mrzPresent = expected["mrzPresent"] as Boolean,
          neverReturned = (expected["neverReturned"] as List<String>?) ?: emptyList(),
      )
    }
  }

  // ---- MRZ ----

  class Mrz(
      val id: String,
      val variants: List<String>,
      val referenceDate: String?,
      val lines: List<String>,
      /** `ok` | `invalid_checks` | `invalid_structure` | `unsupported_variant`. */
      val status: String,
      val valid: Boolean,
      /** Structural fixtures only. */
      val reason: String?,
      /** Raw `expected` object (fields per README "MRZ fixtures"). */
      val expected: Map<String, Any?>,
      val corruptionField: String?,
      val corruptionType: String?,
      /** The fictitious holder (`truth`), absent on structural fixtures. */
      val truth: Map<String, Any?>?,
  ) {
    @Suppress("UNCHECKED_CAST")
    val checks: Map<String, String>?
      get() = expected["checks"] as Map<String, String>?

    fun str(key: String): String? = expected[key] as String?

    override fun toString(): String = id
  }

  @Suppress("UNCHECKED_CAST")
  val mrz: List<Mrz> by lazy {
    load("mrz.json").map { fx ->
      check(fx["kind"] == "mrz")
      val expected = fx["expected"] as Map<String, Any?>
      val corruption = fx["corruption"] as Map<String, Any?>?
      Mrz(
          id = fx["id"] as String,
          variants = fx["variants"] as List<String>,
          referenceDate = fx["referenceDate"] as String?,
          lines = fx["lines"] as List<String>,
          status = expected["status"] as String,
          valid = expected["valid"] as Boolean,
          reason = expected["reason"] as String?,
          expected = expected,
          corruptionField = corruption?.get("field") as String?,
          corruptionType = corruption?.get("type") as String?,
          truth = fx["truth"] as Map<String, Any?>?,
      )
    }
  }

  /**
   * The clean valid set: `status: ok` and not `corrupted` (index `mrzValid`). OCR-damaged MRZs that
   * the PD-014 positional fix makes valid are in [ocrFixedMrz] instead.
   */
  val validMrz: List<Mrz>
    get() = mrz.filter { it.status == "ok" && "corrupted" !in it.variants }

  /** `ocr-positional-fix`: a look-alike letter in the DOB, valid after the fix (index `mrzOcrFixed`). */
  val ocrFixedMrz: List<Mrz>
    get() = mrz.filter { "ocr-positional-fix" in it.variants }

  @Suppress("UNCHECKED_CAST")
  private fun block(m: Map<String, Any?>): OcrBlock {
    val b = (m["box"] as List<Double>).map(Double::toFloat)
    return OcrBlock(m["text"] as String, Box(b[0], b[1], b[2], b[3]))
  }
}
