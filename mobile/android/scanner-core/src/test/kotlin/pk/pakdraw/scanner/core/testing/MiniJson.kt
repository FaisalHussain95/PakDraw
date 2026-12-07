package pk.pakdraw.scanner.core.testing

/**
 * Minimal JSON reader for test vectors (objects -> Map, arrays -> List, numbers -> Double).
 * Test-only; keeps scanner-core free of a JSON dependency.
 */
object MiniJson {
  fun parse(text: String): Any? {
    val p = Parser(text)
    p.ws()
    val v = p.value()
    p.ws()
    require(p.i == text.length) { "trailing data at ${p.i}" }
    return v
  }

  private class Parser(val s: String) {
    var i = 0

    fun ws() {
      while (i < s.length && s[i].isWhitespace()) i++
    }

    fun value(): Any? {
      ws()
      require(i < s.length) { "unexpected end" }
      return when (val c = s[i]) {
        '{' -> obj()
        '[' -> arr()
        '"' -> str()
        't' -> lit("true", true)
        'f' -> lit("false", false)
        'n' -> lit("null", null)
        else -> if (c == '-' || c.isDigit()) num() else error("unexpected '$c' at $i")
      }
    }

    fun lit(word: String, v: Any?): Any? {
      require(s.startsWith(word, i)) { "bad literal at $i" }
      i += word.length
      return v
    }

    fun num(): Double {
      val start = i
      while (i < s.length && (s[i].isDigit() || s[i] in "+-.eE")) i++
      return s.substring(start, i).toDouble()
    }

    fun str(): String {
      i++ // opening quote
      val sb = StringBuilder()
      while (true) {
        require(i < s.length) { "unterminated string" }
        val c = s[i++]
        when (c) {
          '"' -> return sb.toString()
          '\\' -> {
            when (val e = s[i++]) {
              '"', '\\', '/' -> sb.append(e)
              'b' -> sb.append('\b')
              'f' -> sb.append('\u000C')
              'n' -> sb.append('\n')
              'r' -> sb.append('\r')
              't' -> sb.append('\t')
              'u' -> {
                sb.append(s.substring(i, i + 4).toInt(16).toChar())
                i += 4
              }
              else -> error("bad escape")
            }
          }
          else -> sb.append(c)
        }
      }
    }

    fun arr(): List<Any?> {
      i++
      val out = ArrayList<Any?>()
      ws()
      if (s[i] == ']') {
        i++
        return out
      }
      while (true) {
        out.add(value())
        ws()
        when (s[i++]) {
          ',' -> continue
          ']' -> return out
          else -> error("expected , or ] at ${i - 1}")
        }
      }
    }

    fun obj(): Map<String, Any?> {
      i++
      val out = LinkedHashMap<String, Any?>()
      ws()
      if (s[i] == '}') {
        i++
        return out
      }
      while (true) {
        ws()
        val k = str()
        ws()
        require(s[i++] == ':') { "expected : at ${i - 1}" }
        out[k] = value()
        ws()
        when (s[i++]) {
          ',' -> continue
          '}' -> return out
          else -> error("expected , or } at ${i - 1}")
        }
      }
    }
  }
}
