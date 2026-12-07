package pk.pakdraw.scanner.core

/**
 * Pure Kotlin scanner logic: ID matcher + stability, MRZ and front parsers,
 * Kotlin port of canonical ID/date normalization (ADR-0001).
 *
 * Rules: no Android imports, no I/O, no logging of values. Inputs are OCR
 * results already in memory; outputs are field proposals with confidences.
 */
object ScannerCore {
  const val MODULE_VERSION = "0.0.1"
}
