package pk.pakdraw.scanner.core.testing

import java.io.File
import pk.pakdraw.scanner.core.ocr.Box
import pk.pakdraw.scanner.core.ocr.OcrBlock

/**
 * PD-010 fronts (`fixtures/synthetic/fronts.json`, fictitious only) through `pakdraw.fixturesDir`
 * (scanner-core/build.gradle.kts). A missing file fails the test. `role` is a test annotation:
 * the parser never sees it ([Front.blocks] carries text and box only).
 */
object SyntheticFronts {

  class Expected(val value: String?, val status: String)

  class Front(
      val id: String,
      val family: String,
      val variants: List<String>,
      val blocks: List<OcrBlock>,
      val roles: List<String>,
      val expectedFields: Map<String, Expected>,
      val expectedOverall: String,
      /** `one` | `ambiguous` | `none` and the canonical candidates. */
      val idResult: String,
      val idCandidates: List<String>,
      val neverAssigned: List<String>,
  ) {
    val corrupted: Boolean
      get() = "corrupted" in variants

    fun without(role: String): List<OcrBlock> = blocks.filterIndexed { i, _ -> roles[i] != role }

    override fun toString(): String = id
  }

  val all: List<Front> by lazy { load() }

  @Suppress("UNCHECKED_CAST")
  private fun load(): List<Front> {
    val dir =
        System.getProperty("pakdraw.fixturesDir")
            ?: error("pakdraw.fixturesDir is not set (scanner-core/build.gradle.kts)")
    val f = File(dir, "fronts.json")
    check(f.isFile) { "fronts.json not found in $dir" }
    val root = MiniJson.parse(f.readText(Charsets.UTF_8)) as Map<String, Any?>
    check(root["fictitious"] == true) { "fixtures must be marked fictitious" }
    return (root["fixtures"] as List<Map<String, Any?>>).map { fx ->
      check(fx["fictitious"] == true)
      val blocks = fx["blocks"] as List<Map<String, Any?>>
      val expected = fx["expected"] as Map<String, Any?>
      val fields = expected["fields"] as Map<String, Map<String, Any?>>
      val idc = expected["idCandidates"] as Map<String, Any?>
      Front(
          id = fx["id"] as String,
          family = fx["family"] as String,
          variants = fx["variants"] as List<String>,
          blocks =
              blocks.map {
                val b = (it["box"] as List<Double>).map(Double::toFloat)
                OcrBlock(it["text"] as String, Box(b[0], b[1], b[2], b[3]))
              },
          roles = blocks.map { it["role"] as String },
          expectedFields =
              fields.mapValues { (_, v) -> Expected(v["value"] as String?, v["status"] as String) },
          expectedOverall = expected["overall"] as String,
          idResult = idc["result"] as String,
          idCandidates = idc["candidates"] as List<String>,
          neverAssigned = (expected["neverAssigned"] as List<String>?) ?: emptyList(),
      )
    }
  }
}
