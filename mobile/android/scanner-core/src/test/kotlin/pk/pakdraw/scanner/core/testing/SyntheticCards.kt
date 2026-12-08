package pk.pakdraw.scanner.core.testing

import kotlin.random.Random
import pk.pakdraw.scanner.core.ocr.Box
import pk.pakdraw.scanner.core.ocr.OcrBlock

/**
 * Fictitious Smart CNIC / Smart NICOP OCR blocks following docs/card-layouts.md (values below
 * labels, two-column rows, ghost 5-digit number bottom-left). Supplementary generator: the PD-010
 * fixtures in fixtures/synthetic/ are loaded by [Pd010Fixtures]. Every value is invented; IDs start
 * with 99999-.
 */
object SyntheticCards {

  enum class Relation { FATHER, HUSBAND, NONE, BOTH }

  enum class IdStyle { DASHED, PLAIN, URDU_DIGITS, ARABIC_DIGITS, SPACES, EN_DASH }

  data class Person(
      val name: String,
      val nameUrdu: String,
      val relationName: String,
      val gender: String,
      val country: String,
      val id: String,
      val dob: String,
      val doi: String,
      val doe: String,
  )

  val PEOPLE =
      listOf(
          Person("Ayla Fictive", "آئلہ فرضی", "Kamran Fictive", "F", "Pakistan", "99999-1234567-1",
              "03.07.1990", "15.01.2020", "15.01.2030"),
          Person("Zarin Testwala", "زرین ٹیسٹ والا", "Bilal Testwala", "F", "United Kingdom",
              "99999-7654321-2", "29.02.2000", "01.06.2021", "01.06.2031"),
          Person("Omer Sampleton", "عمر نمونہ", "Faraz Sampleton", "M", "Pakistan",
              "99999-0000001-3", "31.12.1985", "10.10.2019", "10.10.2029"),
          Person("Noor Demoya", "نور ڈیمو", "Jalal Demoya", "F", "Canada", "99999-5555555-4",
              "01.01.2008", "02.02.2024", "02.02.2034"),
          Person("Bilal Mockford", "بلال فرضی", "Tariq Mockford", "M", "Saudi Arabia",
              "99999-2468135-5", "17.08.1972", "05.05.2022", "05.05.2032"),
      )

  const val GHOST = "40417"
  const val SERIAL = "123456789012"

  private const val CHAR_W = 15f
  private const val LABEL_H = 26f
  private const val VALUE_H = 34f

  private fun block(text: String, x: Float, y: Float, h: Float = VALUE_H, charW: Float = CHAR_W) =
      OcrBlock(text, Box(x, y, x + maxOf(1, text.length) * charW, y + h))

  fun styleId(id: String, style: IdStyle): String =
      when (style) {
        IdStyle.DASHED -> id
        IdStyle.PLAIN -> id.replace("-", "")
        IdStyle.SPACES -> id.replace('-', ' ')
        IdStyle.EN_DASH -> id.replace('-', '–')
        IdStyle.URDU_DIGITS -> id.map { if (it in '0'..'9') '۰' + (it - '0') else it }.joinToString("")
        IdStyle.ARABIC_DIGITS -> id.map { if (it in '0'..'9') '٠' + (it - '0') else it }.joinToString("")
      }

  data class FrontOptions(
      val relation: Relation = Relation.FATHER,
      val idStyle: IdStyle = IdStyle.DASHED,
      val mergeRows: Boolean = false,
      val dropDobValue: Boolean = false,
      val withGhost: Boolean = true,
      val shuffleSeed: Int? = null,
      /** Typo injected into the relation keyword (1 edit), e.g. "Fathcr". */
      val relationTypo: Boolean = false,
      val uppercaseLabels: Boolean = false,
  )

  fun front(p: Person, o: FrontOptions = FrontOptions()): List<OcrBlock> {
    val out = ArrayList<OcrBlock>()
    fun label(t: String, x: Float, y: Float) =
        out.add(block(if (o.uppercaseLabels) t.uppercase() else t, x, y, LABEL_H, 12f))

    out.add(block("PAKISTAN", 60f, 20f, 40f))
    out.add(block("National Identity Card", 60f, 70f, 30f))
    out.add(block("اسلامی جمہوریہ پاکستان", 900f, 20f, 40f))

    label("Name", 60f, 180f)
    out.add(block(p.name, 60f, 214f))
    out.add(block(p.nameUrdu, 60f, 258f))

    val father = if (o.relationTypo) "Fathcr Name" else "Father Name"
    val husband = if (o.relationTypo) "Husbnd Name" else "Husband Name"
    when (o.relation) {
      Relation.FATHER -> label(father, 60f, 330f)
      Relation.HUSBAND -> label(husband, 60f, 330f)
      Relation.NONE -> {}
      Relation.BOTH -> {
        label(father, 60f, 330f)
        label(husband, 420f, 330f)
      }
    }
    out.add(block(p.relationName, 60f, 364f))
    out.add(block(p.nameUrdu.reversed(), 60f, 408f)) // invented Urdu relation line

    val id = styleId(p.id, o.idStyle)
    rows(out, o, 60f, 520f, 480f, "Gender", "Country of Stay", p.gender, p.country)
    rows(out, o, 60f, 640f, 480f, "Identity Number", "Date of Birth", id,
        if (o.dropDobValue) null else p.dob)
    rows(out, o, 60f, 760f, 480f, "Date of Issue", "Date of Expiry", p.doi, p.doe)

    if (o.withGhost) out.add(block(GHOST, 70f, 960f, 30f, 12f))
    out.add(block("Holder Signature", 1100f, 960f, 24f, 11f))

    o.shuffleSeed?.let { seed -> out.shuffle(Random(seed)) }
    return out
  }

  private fun rows(
      out: MutableList<OcrBlock>,
      o: FrontOptions,
      x1: Float,
      y: Float,
      x2: Float,
      l1: String,
      l2: String,
      v1: String,
      v2: String?,
  ) {
    val lab1 = if (o.uppercaseLabels) l1.uppercase() else l1
    val lab2 = if (o.uppercaseLabels) l2.uppercase() else l2
    if (o.mergeRows) {
      // OCR engine merged both columns into one line: label row and value row.
      val labelText = lab1 + " ".repeat(((x2 - x1) / 12f).toInt() - lab1.length) + lab2
      out.add(OcrBlock(labelText, Box(x1, y, x1 + labelText.length * 12f, y + LABEL_H)))
      if (v2 == null) {
        out.add(block(v1, x1, y + 34f))
      } else {
        val gap = maxOf(1, ((x2 - x1) / CHAR_W).toInt() - v1.length)
        val valueText = v1 + " ".repeat(gap) + v2
        out.add(OcrBlock(valueText, Box(x1, y + 34f, x1 + valueText.length * CHAR_W, y + 34f + VALUE_H)))
      }
    } else {
      out.add(block(lab1, x1, y, LABEL_H, 12f))
      out.add(block(lab2, x2, y, LABEL_H, 12f))
      out.add(block(v1, x1, y + 34f))
      if (v2 != null) out.add(block(v2, x2, y + 34f))
    }
  }

  /** Back of a Smart CNIC/NICOP: ID top right, address, QR serial (12 digits). */
  fun back(p: Person, serialNextToDigit: Boolean = false, idStyle: IdStyle = IdStyle.DASHED): List<OcrBlock> =
      listOf(
          block(styleId(p.id, idStyle), 1200f, 40f),
          block("Present Address", 60f, 150f, 26f),
          block("House 7 Fiction Street Testabad", 60f, 184f),
          block("Permanent Address", 60f, 260f, 26f),
          block("Village Imaginary Tehsil Nowhere", 60f, 294f),
          block(if (serialNextToDigit) "$SERIAL 3" else SERIAL, 1150f, 620f),
          block("4", 1150f + 13 * CHAR_W, 620f),
      )
}
