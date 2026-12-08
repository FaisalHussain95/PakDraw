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
  /**
   * TD1 MRZ line-1 optional data, only when every check digit is valid. A PD-027 *repaired* MRZ
   * is a supporting read only (PD-027 AC9): it never counts toward the N agreeing reads, it can
   * only agree with a front read (→ `confirmed`) or contradict any read (→ `uncertain`).
   */
  MRZ("mrz"),
}

/** PD-026 status of the ID field. `pending` and `missing` never carry a value. */
enum class IdStatus(val wire: String) {
  MISSING("missing"),
  /** Fewer than N agreeing reads, no disagreement. */
  PENDING("pending"),
  /**
   * N agreeing (non-supporting) reads from one source, no disagreement anywhere. Includes N exact
   * MRZ frames alone (PD-026 AC2, D-27); the agent still confirms it (PD-026 AC7).
   */
  PROPOSED("proposed"),
  /**
   * Two or more sources agree, no disagreement anywhere. A repaired MRZ counts as the second
   * source only beside a front read (PD-027 AC9). An MRZ alone, exact or repaired, never reaches
   * this (D-27: it may propose, never confirm). `confirmed` means sources agree; it does not
   * authenticate the card.
   */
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
 * - otherwise one ID, read by two or more sources → `confirmed`; a *supporting* read (repaired
 *   MRZ, PD-027 AC9) is a second source only beside a front read;
 * - otherwise one source with at least [requiredReads] agreeing non-supporting reads → `proposed`;
 * - otherwise `pending` (or `missing` with no read at all).
 *
 * **One read per frame and source (PD-027 AC9).** Every read carries a frame key. Pass the
 * analysis/capture frame sequence as `frame` (≥ 0); without it, [FrontParse.feed] and [onMrz] use
 * the identity of the parse result, so one result delivered twice is still one read. A read whose
 * frame key is already in that source's window does not add a read: the same ID is ignored, a
 * different ID makes that frame ambiguous (→ `uncertain`). Raw [onRead] calls with no frame count
 * one read each (PD-026 behaviour). Beyond the window, each source remembers its last
 * [SEEN_KEYS] frame keys until [reset]/[clear]: a frame key fed again after its read left the
 * window is ignored (not counted again, and not compared, since its digits were overwritten). A
 * key older than the last [SEEN_KEYS] of that source would count again; at 8–10 fps that is
 * more than 6 s of frames, and callers [reset] per card.
 *
 * **Source labels.** MRZ reads enter only through [onMrz] ([onRead] rejects [IdSource.MRZ]).
 * Callers must never pass MRZ-derived digits to [onRead] as `FRONT` or `BACK`: that would turn
 * one MRZ into a second source and give `confirmed`. `BACK` is the printed number (top right of
 * the back) read by [IdCandidateFinder], which never takes a candidate from an MRZ line
 * ([IdCandidateFinder.looksLikeMrzLine]; PD-010 evidence: `IdCandidateFinderFixturesTest.
 * ac5_ac2_backs_onlyTheId_serialNeverReturnedOrMerged`, 0 candidates from MRZ blocks). A back
 * image whose printed ID and MRZ agree is therefore two separately printed, separately read
 * zones (→ `confirmed`), and a wrong MRZ disagrees with the printed ID (→ `uncertain`).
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
      /** Same, counting only non-supporting reads (excludes a repaired MRZ). */
      private val primaryMask: Int = sourceMask,
  ) {
    internal val primarySources: Set<IdSource>
      get() = IdSource.entries.filterTo(LinkedHashSet()) { primaryMask and (1 shl it.ordinal) != 0 }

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
  /** Per slot: frame key of the read ([NO_FRAME]: never merged with another read). */
  private val frames = Array(SOURCES) { LongArray(window) { NO_FRAME } }
  /** Per slot: supporting read (repaired MRZ): never counts toward N or as a lone source. */
  private val supporting = Array(SOURCES) { BooleanArray(window) }
  /** Per source: ring of the last [SEEN_KEYS] frame keys pushed (no digits). */
  private val seen = Array(SOURCES) { LongArray(SEEN_KEYS) { NO_FRAME } }
  private val seenHeads = IntArray(SOURCES)

  /**
   * Feeds one OCR read of the printed ID ([IdSource.FRONT] or [IdSource.BACK]; [IdSource.MRZ] is
   * rejected: use [onMrz]). Never pass digits that came from an MRZ line. [IdCandidateFinder.Result.None]
   * changes nothing. [corrected] marks a read whose digits were fixed at documented positions
   * (e.g. the PD-016 front ID zone); it still counts as one read, and a `proposed` field built from
   * it carries `corrected = true`.
   */
  fun onRead(
      source: IdSource,
      result: IdCandidateFinder.Result,
      corrected: Boolean = false,
      /** Frame sequence (≥ 0), or [NO_FRAME]: see the class KDoc. */
      frame: Long = NO_FRAME,
  ): Snapshot = onReadKeyed(source, result, corrected, frame(frame))

  /** [onRead] with a frame key that may be an instance key ([newInstanceKey]). */
  internal fun onReadKeyed(
      source: IdSource,
      result: IdCandidateFinder.Result,
      corrected: Boolean,
      key: Long,
  ): Snapshot {
    checkPrinted(source)
    when (result) {
      is IdCandidateFinder.Result.Found -> push(source, result.id, corrected, key)
      is IdCandidateFinder.Result.Ambiguous -> pushAmbiguous(source, key)
      IdCandidateFinder.Result.None -> {}
    }
    return snapshot()
  }

  /**
   * Feeds one canonical ID (`#####-#######-#`) of the printed number read by [source] (`FRONT` or
   * `BACK`; never MRZ-derived digits, see the class KDoc).
   */
  fun onRead(source: IdSource, canonicalId: String, frame: Long = NO_FRAME): Snapshot {
    checkPrinted(source)
    require(CanonicalId.isCanonical(canonicalId)) { "not a canonical ID" }
    push(source, canonicalId, frame = frame(frame))
    return snapshot()
  }

  /**
   * Feeds the MRZ. Counts as a read only when every check digit is valid and the optional data
   * holds exactly one 13-digit run (PD-015). A failed MRZ is not evidence either way. A
   * [MrzIdentity.repaired] MRZ is a supporting read (PD-027 AC9). Without [frame], the
   * [identity] instance is the frame: the same result fed again is one read.
   */
  fun onMrz(identity: MrzIdentity, frame: Long = NO_FRAME): Snapshot {
    val id = identity.identityNumber.value
    if (identity.valid && id != null) {
      push(IdSource.MRZ, id, identity.identityNumber.corrected,
          if (frame == NO_FRAME) identity.readKey else frame(frame), identity.repaired)
    }
    return snapshot()
  }

  /** MRZ reads enter only through [onMrz]. The message carries no value. */
  private fun checkPrinted(source: IdSource) {
    require(source != IdSource.MRZ) { "MRZ reads go through onMrz" }
  }

  /** Caller frame keys are ≥ 0 (negative keys are reserved for result instances). */
  internal fun frame(frame: Long): Long {
    require(frame == NO_FRAME || frame >= 0) { "frame must be ≥ 0" }
    return frame
  }

  /** Clears one source, e.g. the back face was re-taken. */
  fun clear(source: IdSource) {
    val s = source.ordinal
    for (k in 0 until window) {
      slots[s][k].fill('0')
      kinds[s][k] = EMPTY
      fixed[s][k] = false
      frames[s][k] = NO_FRAME
      supporting[s][k] = false
    }
    heads[s] = 0
    seen[s].fill(NO_FRAME)
    seenHeads[s] = 0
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
    var primary = 0
    var anySupporting = false
    var best = 0
    for (s in 0 until SOURCES) {
      var n = 0
      var any = false
      for (k in 0 until window) {
        if (kinds[s][k] != ID) continue
        any = true
        if (supporting[s][k]) anySupporting = true else n++
      }
      if (any) mask = mask or (1 shl s)
      if (n > 0) primary = primary or (1 shl s)
      if (n > best) best = n
    }
    val frontRead = primary and (1 shl IdSource.FRONT.ordinal) != 0
    val status =
        when {
          Integer.bitCount(primary) >= 2 -> IdStatus.CONFIRMED
          // PD-027 AC9: a repaired MRZ confirms only by agreeing with a front read.
          anySupporting && frontRead -> IdStatus.CONFIRMED
          best >= requiredReads -> IdStatus.PROPOSED
          else -> IdStatus.PENDING
        }
    return Snapshot(status, total, mask, primary)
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
    // `proposed` comes from one source's N primary reads; name that source.
    val sources = if (snap.status == IdStatus.PROPOSED) snap.primarySources else snap.agreeingSources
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

  /** Slot of [source] already holding a read of [frame], or -1. */
  private fun slotOfFrame(s: Int, frame: Long): Int {
    if (frame == NO_FRAME) return -1
    for (k in 0 until window) if (kinds[s][k] != EMPTY && frames[s][k] == frame) return k
    return -1
  }

  private fun push(
      source: IdSource,
      canonicalId: String,
      corrected: Boolean = false,
      frame: Long = NO_FRAME,
      supportingRead: Boolean = false,
  ) {
    val s = source.ordinal
    val digits = scratch
    var n = 0
    for (c in canonicalId) if (c in '0'..'9' && n < 13) digits[n++] = c
    check(n == 13 && canonicalId.count { it in '0'..'9' } == 13) { "not a canonical ID" }
    val same = slotOfFrame(s, frame)
    if (same >= 0) {
      // Same frame, same source: one read. Same ID → nothing new; a different ID → ambiguous.
      if (kinds[s][same] != ID || !slots[s][same].contentEquals(digits)) {
        slots[s][same].fill('0')
        kinds[s][same] = AMBIGUOUS
        fixed[s][same] = false
        supporting[s][same] = false
      } else if (!supportingRead && supporting[s][same]) {
        supporting[s][same] = false // an exact read of that frame outranks its repaired copy
      }
      digits.fill('0')
      return
    }
    if (wasSeen(s, frame)) { // frame already counted, its read has left the window
      digits.fill('0')
      return
    }
    remember(s, frame)
    val k = heads[s]
    digits.copyInto(slots[s][k])
    digits.fill('0')
    kinds[s][k] = ID
    fixed[s][k] = corrected
    frames[s][k] = frame
    supporting[s][k] = supportingRead
    heads[s] = (k + 1) % window
  }

  private fun pushAmbiguous(source: IdSource, frame: Long = NO_FRAME) {
    val s = source.ordinal
    val same = slotOfFrame(s, frame)
    if (same < 0 && wasSeen(s, frame)) return
    if (same < 0) remember(s, frame)
    val k = if (same >= 0) same else heads[s]
    slots[s][k].fill('0')
    kinds[s][k] = AMBIGUOUS
    fixed[s][k] = false
    frames[s][k] = frame
    supporting[s][k] = false
    if (same < 0) heads[s] = (k + 1) % window
  }

  private val scratch = CharArray(13)

  private fun wasSeen(s: Int, frame: Long): Boolean {
    if (frame == NO_FRAME) return false
    for (k in 0 until SEEN_KEYS) if (seen[s][k] == frame) return true
    return false
  }

  private fun remember(s: Int, frame: Long) {
    if (frame == NO_FRAME) return
    seen[s][seenHeads[s]] = frame
    seenHeads[s] = (seenHeads[s] + 1) % SEEN_KEYS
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

    /** Frame keys remembered per source beyond the window (until [reset]). */
    const val SEEN_KEYS = 64

    /** No frame key: the read is never merged with another one. */
    const val NO_FRAME: Long = Long.MIN_VALUE

    private val instanceKeys = java.util.concurrent.atomic.AtomicLong(0)

    /** A fresh key for one parse result (negative, never a caller frame, never [NO_FRAME]). */
    internal fun newInstanceKey(): Long = -1L - instanceKeys.getAndIncrement()

    private val SOURCES = IdSource.entries.size
    private const val EMPTY: Byte = 0
    private const val ID: Byte = 1
    private const val AMBIGUOUS: Byte = 2
  }
}
