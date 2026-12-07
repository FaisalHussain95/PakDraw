package pk.pakdraw.scanner.core.id

import pk.pakdraw.scanner.core.model.Field
import pk.pakdraw.scanner.core.model.FieldSource
import pk.pakdraw.scanner.core.model.FieldStatus
import pk.pakdraw.scanner.core.mrz.MrzIdentity
import pk.pakdraw.scanner.core.text.CanonicalId

/** Where an ID read came from (PD-026 AC3). */
enum class IdSource(val wire: String) {
  /** Front OCR: analysis frames and full-resolution captures. */
  FRONT("front"),
  /** Number printed on the back (Smart CNIC/NICOP top right). */
  BACK("back"),
  /** TD1 MRZ line-1 optional data, only when every check digit is valid. */
  MRZ("mrz"),
}

/** PD-026 status of the ID field. `pending` and `missing` never carry a value. */
enum class IdStatus(val wire: String) {
  MISSING("missing"),
  /** Fewer than N agreeing reads, no disagreement. */
  PENDING("pending"),
  /** N agreeing reads from one source, no disagreement anywhere. */
  PROPOSED("proposed"),
  /** Two or more sources agree, no disagreement anywhere. */
  CONFIRMED("confirmed"),
  /** Any two reads disagree (or a frame had two IDs): no automatic choice. */
  UNCERTAIN("uncertain"),
}

/**
 * PD-026: an ID is never proposed from a single read.
 *
 * Each source keeps its last [window] reads (default [requiredReads]) in a ring buffer of digit
 * arrays. The status is computed over every source's window:
 * - two different IDs anywhere, or an ambiguous frame (two IDs in one read) → `uncertain`, with no
 *   value: neither read wins (PD-015 AC5, PLAN §4.C.3);
 * - otherwise one ID, read by two or more sources → `confirmed`;
 * - otherwise one source with at least [requiredReads] agreeing reads → `proposed`;
 * - otherwise `pending` (or `missing` with no read at all).
 *
 * A misread leaves the window after [window] newer reads of that source, so in the analysis stream
 * it delays the proposal by at most [window] frames instead of blocking the card. Captures and the
 * MRZ feed the same windows; the caller [reset]s between cards.
 *
 * Only status, the count of agreeing reads and which sources agreed are exposed ([Snapshot]); the
 * value is available through [value]/[toField] only once `proposed` or `confirmed`. Evicted reads
 * are overwritten in place, and [reset] zeroes every slot. Not thread-safe: one instance per
 * session, on the analysis/OCR executor. No allocation per read except the returned [Snapshot].
 *
 * Default N = [DEFAULT_REQUIRED_READS] = 3; see the companion for the T-fix / T-capture rationale.
 */
class IdConsensus(
    val requiredReads: Int = DEFAULT_REQUIRED_READS,
    val window: Int = requiredReads,
) {
  init {
    require(requiredReads >= 2) { "PD-026: an ID is never proposed from a single read" }
    require(window >= requiredReads) { "window must hold N reads" }
  }

  /** What may leave the scanner core about the ID: no digits (PD-026 AC4). */
  data class Snapshot(
      val status: IdStatus,
      /** Reads agreeing with the leading ID (the only ID unless `uncertain`). PD-030 integer. */
      val agreeingReads: Int,
      /** Bitmask over [IdSource.ordinal] of the sources that read the leading ID. */
      private val sourceMask: Int,
  ) {
    val agreeingSources: Set<IdSource>
      get() = IdSource.entries.filterTo(LinkedHashSet()) { sourceMask and (1 shl it.ordinal) != 0 }

    val conflict: Boolean
      get() = status == IdStatus.UNCERTAIN
  }

  private val slots = Array(SOURCES) { Array(window) { CharArray(13) } }
  private val kinds = Array(SOURCES) { ByteArray(window) }
  private val heads = IntArray(SOURCES)
  /** Per slot: the read was fixed at a documented position (MRZ repair, front letter→digit). */
  private val fixed = Array(SOURCES) { BooleanArray(window) }

  /**
   * Feeds one OCR read. [IdCandidateFinder.Result.None] changes nothing. [corrected] marks a read
   * whose digits were fixed at documented positions (e.g. the PD-016 front ID zone); it still
   * counts as one read, and a `proposed` field built from it carries `corrected = true`.
   */
  fun onRead(
      source: IdSource,
      result: IdCandidateFinder.Result,
      corrected: Boolean = false,
  ): Snapshot {
    when (result) {
      is IdCandidateFinder.Result.Found -> push(source, result.id, corrected)
      is IdCandidateFinder.Result.Ambiguous -> pushAmbiguous(source)
      IdCandidateFinder.Result.None -> {}
    }
    return snapshot()
  }

  /** Feeds one canonical ID (`#####-#######-#`) read by [source]. */
  fun onRead(source: IdSource, canonicalId: String): Snapshot {
    require(CanonicalId.isCanonical(canonicalId)) { "not a canonical ID" }
    push(source, canonicalId)
    return snapshot()
  }

  /**
   * Feeds the MRZ. Counts as a read only when every check digit is valid and the optional data
   * holds exactly one 13-digit run (PD-015). A failed MRZ is not evidence either way.
   */
  fun onMrz(identity: MrzIdentity): Snapshot {
    val id = identity.identityNumber.value
    if (identity.valid && id != null) push(IdSource.MRZ, id, identity.identityNumber.corrected)
    return snapshot()
  }

  /** Clears one source, e.g. the back face was re-taken. */
  fun clear(source: IdSource) {
    val s = source.ordinal
    for (k in 0 until window) {
      slots[s][k].fill('0')
      kinds[s][k] = EMPTY
      fixed[s][k] = false
    }
    heads[s] = 0
  }

  /** New card or session: every slot is zeroed. */
  fun reset() {
    for (s in IdSource.entries) clear(s)
  }

  fun snapshot(): Snapshot {
    var total = 0
    var ambiguous = false
    var leadSource = -1
    var leadSlot = -1
    var distinct = 0
    for (s in 0 until SOURCES) for (k in 0 until window) {
      when (kinds[s][k]) {
        EMPTY -> continue
        AMBIGUOUS -> ambiguous = true
        else -> {
          total++
          if (leadSource < 0) {
            leadSource = s
            leadSlot = k
            distinct = 1
          } else if (distinct == 1 && !slots[s][k].contentEquals(slots[leadSource][leadSlot])) {
            distinct = 2
          }
        }
      }
    }
    if (total == 0 && !ambiguous) return Snapshot(IdStatus.MISSING, 0, 0)
    if (ambiguous || distinct > 1) return conflictSnapshot()

    var mask = 0
    var best = 0
    for (s in 0 until SOURCES) {
      var n = 0
      for (k in 0 until window) if (kinds[s][k] == ID) n++
      if (n > 0) mask = mask or (1 shl s)
      if (n > best) best = n
    }
    val status =
        when {
          Integer.bitCount(mask) >= 2 -> IdStatus.CONFIRMED
          best >= requiredReads -> IdStatus.PROPOSED
          else -> IdStatus.PENDING
        }
    return Snapshot(status, total, mask)
  }

  /** Canonical ID once `proposed` or `confirmed`; null otherwise (never a pending/conflicting read). */
  fun value(): String? {
    val st = snapshot().status
    if (st != IdStatus.PROPOSED && st != IdStatus.CONFIRMED) return null
    for (s in 0 until SOURCES) for (k in 0 until window) {
      if (kinds[s][k] == ID) return CanonicalId.format(slots[s][k])
    }
    return null
  }

  /**
   * The ID field for `onResult` (ADR-0001 §4.2). `pending` and `uncertain` both map to an
   * `uncertain` field **without a value**: the agent types or re-scans, nothing is pre-filled from
   * fewer than N reads or from a conflict. `missing` stays `missing`.
   */
  fun toField(): Field<String> {
    val snap = snapshot()
    val sources = snap.agreeingSources
    val single = sources.singleOrNull()
    val source =
        when (single) {
          IdSource.FRONT -> FieldSource.FRONT
          IdSource.MRZ -> FieldSource.MRZ
          // The bridge has no `back` source (ADR-0001 §4.2); the back number is reported as fused.
          IdSource.BACK, null -> FieldSource.FUSED
        }
    return when (snap.status) {
      IdStatus.MISSING -> Field.missing(FieldSource.FRONT)
      IdStatus.PENDING,
      IdStatus.UNCERTAIN -> Field(null, 0.0, FieldStatus.UNCERTAIN, source)
      IdStatus.PROPOSED -> {
        val fixed = single != null && anyFixed(single)
        Field(value(), if (fixed) CONFIDENCE_PROPOSED_CORRECTED else CONFIDENCE_PROPOSED,
            FieldStatus.PROPOSED, source, corrected = fixed)
      }
      IdStatus.CONFIRMED -> Field(value(), CONFIDENCE_CONFIRMED, FieldStatus.CONFIRMED, source)
    }
  }

  private fun conflictSnapshot(): Snapshot {
    // Largest group of identical reads, for the PD-030 count only. Ties: first in source order.
    var best = 0
    var bestMask = 0
    for (s in 0 until SOURCES) for (k in 0 until window) {
      if (kinds[s][k] != ID) continue
      var n = 0
      var mask = 0
      for (t in 0 until SOURCES) for (m in 0 until window) {
        if (kinds[t][m] == ID && slots[t][m].contentEquals(slots[s][k])) {
          n++
          mask = mask or (1 shl t)
        }
      }
      if (n > best) {
        best = n
        bestMask = mask
      }
    }
    return Snapshot(IdStatus.UNCERTAIN, best, bestMask)
  }

  private fun anyFixed(source: IdSource): Boolean {
    val s = source.ordinal
    for (k in 0 until window) if (kinds[s][k] == ID && fixed[s][k]) return true
    return false
  }

  private fun push(source: IdSource, canonicalId: String, corrected: Boolean = false) {
    val s = source.ordinal
    val slot = slots[s][heads[s]]
    var n = 0
    for (c in canonicalId) if (c in '0'..'9') slot[n++] = c
    check(n == 13) { "not a canonical ID" }
    kinds[s][heads[s]] = ID
    fixed[s][heads[s]] = corrected
    heads[s] = (heads[s] + 1) % window
  }

  private fun pushAmbiguous(source: IdSource) {
    val s = source.ordinal
    slots[s][heads[s]].fill('0')
    kinds[s][heads[s]] = AMBIGUOUS
    fixed[s][heads[s]] = false
    heads[s] = (heads[s] + 1) % window
  }

  override fun toString(): String = "IdConsensus(${snapshot()})"

  companion object {
    /**
     * N = 3 (lead-dev to review; PD-034 tunes it on the pilot phones).
     *
     * T-fix (< 5 % manual ID corrections): a wrong ID reaches `proposed` only if N reads in a row
     * of one source return the *same* wrong ID with no correct read among them (one correct read
     * makes the window `uncertain`). Even if every misread of a card were the same wrong ID (fully
     * systematic), a per-read misread rate p gives p^N: at p = 5 %, N = 2 → 0.25 %, N = 3 →
     * 0.0125 % of cards. Independent misreads rarely agree digit for digit, which lowers this by
     * another one to two orders of magnitude. N = 2 already meets T-fix on paper, but consecutive
     * analysis frames are nearly the same image, so two identical misreads in a row (glare on one
     * stroke) is the realistic failure; a third frame is cheap insurance against it.
     *
     * T-capture (~1 s, ≤ 2 s): at 8–10 fps, N = 3 agreeing reads take ~0.3–0.4 s, inside the 4–5
     * stable frames PLAN §4.B.5 already waits for the contour, so the ID trigger is never the
     * slower one. N = 4–5 would cost 0.1–0.2 s per extra read for a gain already below T-fix
     * resolution, and every extra read is another chance to hit a misread and restart.
     *
     * Cross-source agreement (front + back or valid MRZ) needs no N: two independent prints or a
     * check-digit-protected MRZ agreeing digit for digit is stronger evidence than N frames of one
     * image.
     */
    const val DEFAULT_REQUIRED_READS = 3

    const val CONFIDENCE_PROPOSED = 0.9
    /**
     * `proposed` from a window holding a read fixed at documented positions (front letter→digit,
     * MRZ repair): same fix penalty as the front parser (−0.15), and the field is `corrected`.
     */
    const val CONFIDENCE_PROPOSED_CORRECTED = 0.75
    const val CONFIDENCE_CONFIRMED = 0.99

    private val SOURCES = IdSource.entries.size
    private const val EMPTY: Byte = 0
    private const val ID: Byte = 1
    private const val AMBIGUOUS: Byte = 2
  }
}
