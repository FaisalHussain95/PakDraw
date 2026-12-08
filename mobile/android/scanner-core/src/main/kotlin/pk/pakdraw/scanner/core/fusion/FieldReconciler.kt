package pk.pakdraw.scanner.core.fusion

import pk.pakdraw.scanner.core.model.Field
import pk.pakdraw.scanner.core.model.FieldSource
import pk.pakdraw.scanner.core.model.FieldStatus

/**
 * Reconciles one field read from two sources (front vs MRZ, or two captures).
 *
 * - Agreement raises confidence. The fused field is `confirmed` when a side already is, or when
 *   two *different* sources (e.g. front and MRZ, not two front captures) both give a solid
 *   (`proposed`/`confirmed`) value: that is the second agreeing source D-27 requires, since an MRZ
 *   alone is only `proposed`. `confirmed` means two sources agree; it never authenticates the
 *   card (CLAUDE.md invariant). Two captures of one source agreeing stay `proposed`.
 * - Disagreement is a **conflict**: the fused field has no value and is `uncertain`, so neither
 *   reading wins silently (PD-015 AC5, PLAN §4.C.3). The agent decides.
 * - One-sided readings pass through unchanged.
 *
 * The identity number does not go through here: reconciling two single reads would let one read
 * become `proposed`/`confirmed`. It comes from [pk.pakdraw.scanner.core.id.IdConsensus] (PD-026),
 * which applies the same conflict rule over N reads per source.
 */
object FieldReconciler {

  data class Outcome<T : Any>(val field: Field<T>, val conflict: Boolean)

  const val AGREEMENT_BONUS = 0.1

  fun <T : Any> reconcile(a: Field<T>, b: Field<T>): Outcome<T> {
    val av = a.value
    val bv = b.value
    if (av == null && bv == null) {
      return Outcome(if (a.status == FieldStatus.UNCERTAIN) a else b, conflict = false)
    }
    if (av == null) return Outcome(b, conflict = false)
    if (bv == null) return Outcome(a, conflict = false)
    if (av != bv) {
      return Outcome(
          Field(null, 0.0, FieldStatus.UNCERTAIN, FieldSource.FUSED, a.corrected || b.corrected),
          conflict = true,
      )
    }
    val twoSources =
        a.source != b.source && a.source != FieldSource.FUSED && b.source != FieldSource.FUSED &&
            a.isSolid && b.isSolid
    val status =
        when {
          a.status == FieldStatus.CONFIRMED || b.status == FieldStatus.CONFIRMED || twoSources ->
              FieldStatus.CONFIRMED
          a.status == FieldStatus.PROPOSED || b.status == FieldStatus.PROPOSED ->
              FieldStatus.PROPOSED
          else -> FieldStatus.UNCERTAIN
        }
    val confidence = (maxOf(a.confidence, b.confidence) + AGREEMENT_BONUS).coerceAtMost(1.0)
    return Outcome(
        Field(av, confidence, status, FieldSource.FUSED, a.corrected || b.corrected),
        conflict = false,
    )
  }
}
