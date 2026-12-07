package pk.pakdraw.scanner.core.testing

import java.io.File

/**
 * Loads golden vectors. Accepts both shapes in use:
 * - a top-level array of `{ input, expected | error }` (agreed with rn-dev for Sprint 1);
 * - `{ rule, version, cases: [...] }` (packages/domain/test-vectors/README.md).
 */
object Vectors {
  data class Case(val input: String, val expected: Any?, val error: Any?, val hasError: Boolean)

  fun fromResource(name: String): List<Case> {
    val stream =
        Vectors::class.java.getResourceAsStream("/vectors/$name")
            ?: error("missing test resource vectors/$name")
    return parse(stream.bufferedReader(Charsets.UTF_8).use { it.readText() })
  }

  /** Shared vectors from packages/domain/test-vectors, or null when the file is not there. */
  fun shared(name: String): List<Case>? {
    val dir = System.getProperty("pakdraw.testVectorsDir") ?: return null
    val f = File(dir, name)
    if (!f.isFile) return null
    return parse(f.readText(Charsets.UTF_8))
  }

  @Suppress("UNCHECKED_CAST")
  fun parse(text: String): List<Case> {
    val root = MiniJson.parse(text)
    val cases: List<Any?> =
        when (root) {
          is List<*> -> root
          is Map<*, *> -> root["cases"] as? List<Any?> ?: error("no 'cases' array")
          else -> error("unsupported vector file shape")
        }
    return cases.map { c ->
      val m = c as Map<String, Any?>
      Case(
          input = m["input"] as? String ?: error("case without string input"),
          expected = m["expected"],
          error = m["error"],
          hasError = m.containsKey("error"),
      )
    }
  }
}
