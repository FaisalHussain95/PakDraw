package pk.pakdraw.scanner.core.ocr

/**
 * Engine-independent OCR model. The app maps ML Kit `Text.Line` (or Tesseract lines) to
 * [OcrBlock]s in image pixel coordinates (y grows downwards). Everything in scanner-core works
 * on this model, so parsers are JVM-testable without ML Kit.
 *
 * Privacy: the text is raw OCR output. It stays native and in memory; [toString] is redacted.
 */
data class Box(val left: Float, val top: Float, val right: Float, val bottom: Float) {
  val width: Float
    get() = right - left

  val height: Float
    get() = bottom - top

  val centerX: Float
    get() = (left + right) / 2f

  val centerY: Float
    get() = (top + bottom) / 2f

  fun overlapX(o: Box): Float = minOf(right, o.right) - maxOf(left, o.left)

  fun overlapY(o: Box): Float = minOf(bottom, o.bottom) - maxOf(top, o.top)

  /** Horizontal slice for characters [from, to) of a text of [length], assuming even spacing. */
  fun sliceX(from: Int, to: Int, length: Int): Box {
    if (length <= 0) return this
    val w = width / length
    return Box(left + w * from, top, left + w * to, bottom)
  }

  companion object {
    val ZERO = Box(0f, 0f, 0f, 0f)
  }
}

data class OcrBlock(val text: String, val box: Box) {
  override fun toString(): String = "OcrBlock(len=${text.length}, box=$box)"
}
