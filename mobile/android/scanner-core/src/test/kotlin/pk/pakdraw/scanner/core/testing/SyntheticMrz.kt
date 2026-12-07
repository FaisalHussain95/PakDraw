package pk.pakdraw.scanner.core.testing

import pk.pakdraw.scanner.core.mrz.Td1MrzParser

/** Builds fictitious Smart NICOP TD1 MRZ triplets with valid check digits (test-only). */
object SyntheticMrz {
  fun pad(s: String, n: Int): String {
    require(s.length <= n) { "too long" }
    return s + "<".repeat(n - s.length)
  }

  fun cd(s: String): Char = '0' + Td1MrzParser.checkDigit(s)

  fun build(
      documentNumber: String = "AB1234567",
      optional1: String = "9999912345671<",
      dob: String = "900703",
      sex: Char = 'F',
      expiry: String = "310630",
      nationality: String = "PAK",
      optional2: String = "",
      surname: String = "SAMPLE",
      given: String = "NOOR FICTIVE",
  ): List<String> {
    val doc = pad(documentNumber, 9)
    val opt1 = pad(optional1, 15)
    val l1 = "I<PAK" + doc + cd(doc) + opt1
    val opt2 = pad(optional2, 11)
    val l2NoComposite = dob + cd(dob) + sex + expiry + cd(expiry) + nationality + opt2
    val compositeInput = l1.substring(5, 30) + dob + cd(dob) + expiry + cd(expiry) + opt2
    val l2 = l2NoComposite + cd(compositeInput)
    val l3 = pad(surname + "<<" + given.replace(' ', '<'), 30)
    return listOf(l1, l2, l3).also { lines -> lines.forEach { require(it.length == 30) } }
  }

  /** Replaces the character at [pos] of [line] (0-based). */
  fun mutate(lines: List<String>, line: Int, pos: Int, c: Char): List<String> =
      lines.mapIndexed { i, l ->
        if (i != line) l else l.substring(0, pos) + c + l.substring(pos + 1)
      }

  /** A different digit at a position (no composite recomputation). */
  fun corruptDigit(lines: List<String>, line: Int, pos: Int): List<String> {
    val old = lines[line][pos]
    val newDigit = if (old == '9') '0' else old + 1
    return mutate(lines, line, pos, newDigit)
  }

  /** Recomputes the composite check digit (line 2 pos 29) over the current lines. */
  fun withComposite(lines: List<String>): List<String> {
    val l1 = lines[0]
    val l2 = lines[1]
    val input = l1.substring(5, 30) + l2.substring(0, 7) + l2.substring(8, 15) + l2.substring(18, 29)
    return mutate(lines, 1, 29, cd(input))
  }

  /**
   * Corrupts exactly one check digit. Doc/DOB/expiry check digits are part of the composite
   * input, so the composite is recomputed to keep it valid (PD-010 AC3 "exactly one" set).
   */
  fun corruptOnlyCheck(lines: List<String>, line: Int, pos: Int): List<String> {
    val corrupted = corruptDigit(lines, line, pos)
    return if (line == 1 && pos == 29) corrupted else withComposite(corrupted)
  }
}
