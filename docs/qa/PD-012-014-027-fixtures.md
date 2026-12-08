# QA: PD-010 fixture evidence for PD-012 AC5, PD-014 AC1–2, PD-027 AC8–9

- Branch: `feat/PD-012-evidence` (uncommitted worktree, from `setup/agent-team` at 3ddfb52), module `mobile/android/scanner-core`.
- Date: 2026-12-08 (round 3: owner decision D-27 "an MRZ alone may PROPOSE, never CONFIRM", after the android-native-dev AC9 and D-27 changes).
- Corpus: PD-010 `fixtures/synthetic/`, **generator v2**, seed 20261207, fictitious only:
  - `fronts.json`: 50 (36 clean, 14 corrupted).
  - `backs.json`: 26, all clean, 13 with a TD1 MRZ.
  - `mrz.json`: 61 in total:
    - 18 clean valid;
    - 4 `ocr-positional-fix` (valid after the fix);
    - 32 `invalid_checks`;
    - 6 `invalid_structure`;
    - 1 `unsupported_variant`.
  - Fronts, backs and names are byte-identical to v1.
- The fixtures are loaded in place through the `pakdraw.fixturesDir` test system property (`scanner-core/build.gradle.kts`), the same mechanism as the `pakdraw.testVectorsDir` golden vectors. Nothing is copied. Loader: `src/test/.../testing/Pd010Fixtures.kt`. A missing file fails the test.
- Commands:
  - `cd mobile/android && ./gradlew -p scanner-core test --offline`
  - `node scripts/generate-synthetic-fixtures.js --check`
  - `node --test scripts/__tests__/synthetic-fixtures.test.js`
  - `node scripts/check-fictitious-data.js`
- Counts only. No field value, line or ID is recorded here.

## Results

| Suite | Tests | Passed | Skipped | Failed |
|---|---|---|---|---|
| scanner-core total | 226 | 225 | 1 (see below) | 0 |
| `IdCandidateFinderFixturesTest` (PD-012 AC5/AC2) | 4 | 4 | 0 | 0 |
| `Td1MrzParserFixturesTest` (PD-014 AC1–4) | 6 | 6 | 0 | 0 |
| `Td1MrzLocatorFixturesSweepTest` (PD-027 AC8) | 5 | 4 | 1 | 0 |
| `RepairedMrzConsensusTest` (PD-027 AC9) | 7 | 7 | 0 | 0 |
| PD-010 generator self-tests (`synthetic-fixtures.test.js`) | 14 | 14 | 0 | 0 |

The 226 include the dev's new `IdConsensusFrameTest` (16) and their updated `NicopMrzTest` (11) and `IdConsensusTest` (14).

Skipped: `ac8_icaoLimit_sameLineInsertDeleteCanPassEveryCheckWithOtherValues`, a known ICAO TD1 limit (accepted). It is a measurement only and stays @Ignore'd.

Other runs:
- Test time: **28.0 s** summed over all scanner-core suites, 30.5 s wall: under the ~30 s budget. The seeded double-edit sweep (1,000 per fixture, about 2.9 s) is computed once per run, cached in the test class companion, and shared by `ac8_doubleEdits_seededSample` and the D-27 mitigation test. It is deterministic (fixed seed) and does not depend on test order. In this run the D-27 test computed it and the sample test reused it in 0.001 s. Before sharing: 31.0 s.
- `generate-synthetic-fixtures.js --check`: PASS.
- `check-fictitious-data`: PASS (183 files).
- `node --test scripts/__tests__/*.test.js`: 80/82. The 2 failures are environmental: `scan-pii.test.js` needs `node_modules/jest`, which is not installed in this worktree. They are unrelated to the fixtures.

The generator-based tests (`IdCandidateFinderTest.fullSyntheticSetHundredPercent`, `Td1MrzParserTest`, `Td1MrzLocatorTest`, `SyntheticCards`) are kept and marked supplementary in their KDoc.

## PD-012 ID candidate finder: AC5 (and AC2) on the PD-010 files

Each fixture runs in reading order plus 5 seeded shuffles (6 reads).

| Set | Fixtures | Reads | Correct | Notes |
|---|---|---|---|---|
| Fronts, clean | 36 | 216 | 216 (100 %) | includes `missing-id-value` (none) and `two-different-ids` (ambiguous) |
| Fronts, corrupted (reported, not scored) | 14 | 84 | 24 match the fixture `idCandidates` | The finder does no letter→digit fix. The fixture `idCandidates` reflect the PD-016 parser fix, so the finder alone is not expected to match |
| Backs, clean | 26 | 156 | 156 (100 %) | 13 with MRZ lines, 1 `serial-adjacent-digit` |
| Front + paired back together | 25 pairs | 25 | 25 | one ID, occurrences ≥ 2 |
| Serial + neighbour digit joined in one OCR line (3 layouts per back) | 26 | 78 | 78 → `none` | AC2 worst case |

On every read, clean or corrupted: 0 candidates came from a ghost, serial, serial-neighbour or MRZ-line block, 0 returned the 12-digit serial or a 13-digit run containing it, and 0 returned a ghost number or a NICOP document number.

**Verdict AC5: met.** AC2 is re-confirmed on the files.

## PD-014 TD1 MRZ parse: AC1–AC2 on `mrz.json`

Decision D1 (coordinator): the parser's positional fix is correct by design. A letter in a digit field is fixed, then the check digit validates it. The PD-010 generator (v2) now models the fix, and the fixtures were regenerated, not hand-edited. Details:
- `dateOfBirthRaw` is the fixed value.
- `expected.corrected` lists the fields the fix touched.
- `counts.mrzValid` counts the clean valid set only.
- The new `counts.mrzOcrFixed` counts the OCR-fixed ones.

| Set | Fixtures | Exact match with fixture `expected` (fields, checks, `valid`, `corrected`, PD-015 mapping) |
|---|---|---|
| AC1 valid, clean | 18 | 18. All fields present, every check `valid`, no OCR fix |
| `ocr-positional-fix` (O read for 0 in the DOB) | 4 | 4. `valid`, DOB `corrected` and equal to `truth` |
| AC2 `bad-check-*` (6 per check) | 24 | 24. Exactly the one failing check, `valid: false` |
| AC2 `ocr-I`/`ocr-O` in optional-data ID | 4 | 4. Composite `invalid`, ID `unreadable` |
| AC2 `ocr-fix-fails-check` (new: a look-alike letter fixed to a *wrong* digit, `S`/`B` in the DOB day) | 4 | 4. DOB check and composite `invalid`, `valid: false`, DOB `corrected`, never proposed or confirmed |
| AC3/AC4 structural + unsupported | 7 | 7 |

**Verdict AC1: met (18/18). AC2: met (32/32 corrupted, plus the 4 OCR-fixed fixtures valid as designed).** `ac2_strict_ocrLetterInDob` is un-ignored and passes.

## PD-027 MRZ locator repair: AC8 sweep on the full PD-010 clean valid set (18 MRZs)

Ground truth is the fixture `expected` object, not a Kotlin parse. "Wrong" means a result that passes every check digit but whose fields differ from the truth.

| Sweep | Cases | repaired | ambiguous (of which insufficientEvidence) | not_located (budget exhausted) | exact path: valid=truth / PD-014 failure | wrong (repair path) | wrong (exact path, ICAO limit) |
|---|---|---|---|---|---|---|---|
| Single insert, line 1 (6 strays × 31 pos) | 3,348 | 196 | 3,152 (1,004) | 0 | 0 / 0 | **0** | 0 |
| Single insert, line 2 | 3,348 | 576 | 2,772 (1,634) | 0 | 0 / 0 | **0** | 0 |
| Single insert, line 3 | 3,348 | 1,530 | 1,818 (0) | 0 | 0 / 0 | **0** | 0 |
| Single delete, line 1 (30 pos) | 540 | 0 | 540 (13) | 0 | 0 / 0 | **0** | 0 |
| Single delete, line 2 | 540 | 0 | 540 (75) | 0 | 0 / 0 | **0** | 0 |
| Single delete, line 3 | 540 | 0 | 540 (0) | 0 | 0 / 0 | **0** | 0 |
| Double: insert+insert, same line | 2,258 | 242 | 2,016 (458) | 0 | 0 / 0 | **0** | 0 |
| Double: delete+delete, same line | 2,179 | 0 | 1,189 (0) | 990 (990) | 0 / 0 | **0** | 0 |
| Double: insert+delete, same line (net 30 chars) | 4,563 | 0 | 0 | 175 (0) | 83 / 2,722 | **0** | 1,583 |
| Double: one edit on each of two lines | 9,000 | 121 | 8,879 (504) | 0 | 0 / 0 | **0** | 0 |
| **Total** | **29,664** | **2,665** | **21,446** | **1,165** | 83 / 2,722 | **0** | 1,583 |

- Strays: `<`, `K`, `7`, `0`, `O`, `I`. The double edits are a seeded sample (seed 20261208, 1,000 per fixture, characters from the full MRZ alphabet). The exhaustive double-edit set is about 10^9 reads.
- Max candidates tried: single edits ≤ 1,299 (bound `SINGLE_EDIT_WORST_CASE` = 4,134), double edits ≤ 8,192 (the budget).
- Exact-path wrong MRZs, 1,583 in total:
  - 1,497 differ only in fields no check digit covers (name line 3, issuing state/document code, nationality, sex, line-2 filler).
  - 86 differ in a check-covered field through a check-digit collision.
  - Of those 86, 6 carry a wrong 13-digit ID and 1 a wrong DOB.

Decision D2 (coordinator): a same-line insert+delete keeps 30 characters, so PD-027 AC5 sends it to the plain PD-014 parse (`Td1MrzLocator.kt:168`). Its 1,583 wrong MRZs are a **known ICAO TD1 limit, not a defect**, and the mitigation goes to consensus. The literal-AC8 test is renamed `ac8_icaoLimit_sameLineInsertDeleteCanPassEveryCheckWithOtherValues` and kept @Ignore'd as a measurement.

Mitigation per owner decision **D-27** ("an MRZ alone may PROPOSE, never CONFIRM"): `NicopMrz` now marks the check-covered fields of an exact valid MRZ `proposed`, not `confirmed`. A repaired MRZ stays `uncertain`. Only front + MRZ agreement gives `confirmed`. PD-026 AC2 is unchanged: three exact MRZ frames may still propose the ID, and the agent confirms per AC7.

Test `ac8_icaoLimit_exactPathWrongMrzAlone_neverConfirms_wrongIdConflictsWithFrontRead` (un-pinned, passes). Each of the 1,583 exact-path wrong MRZs is fed alone as 3 distinct frames (`onMrz(…, frame = 0, 1, 2)`):

| Measure | Count |
|---|---|
| ID `confirmed` alone | **0** |
| ID `proposed` alone: the residual risk the agent's confirmation must catch | **1,463**, of which **6** with a wrong ID |
| ID `missing` alone (no 13-digit run in the optional data) | 120 |
| `MrzIdentity` ID field `confirmed` | 0 |
| `MrzIdentity` DOB field `confirmed` | 0 |
| Wrong-ID cases + a correct front read → `uncertain` (conflict), no value | **6 of 6**, 0 `confirmed` |

**Verdict AC8: met on the repair path: 0 wrong MRZs in 2,665 repairs out of 29,664 damaged reads on all 18 MRZs, lines 1–3, single and double edits.** The exact-path cases are an accepted ICAO limit, mitigated per D-27:
- an MRZ alone never confirms;
- a wrong MRZ ID always conflicts with a correct front read;
- the residual 1,463 MRZ-only `proposed` reads (6 with a wrong ID) depend on the agent's confirmation (PD-026 AC7). This needs a pilot check.

## PD-027 AC9: repaired MRZ and the ID consensus

android-native-dev changed `IdConsensus` (frame keys, a repaired MRZ is a *supporting* read), `NicopMrz` (a repaired MRZ is `uncertain`, with a `repaired` flag) and `FrontResult.feed`. They un-ignored the 3 pinned AC9 tests.

Repaired samples: every `repaired` outcome of the single-insert sweep, 2,302 in total (line 1: 196, line 2: 576, line 3: 1,530). 2,193 of them hold an ID.

| Check | Result |
|---|---|
| One repaired MRZ fed once | 2,193/2,193 `pending`, 1 read, no value: pass |
| Repaired MRZ + agreeing front read → `confirmed`; different front read → `uncertain` | pass |
| Same repaired MRZ from one frame fed 3 times | 0/2,193 `proposed`, 1 read: **pass** (was 2,193 `proposed`) |
| Repaired MRZ alone over 3 frames | 0/2,193 `proposed`: **pass** (was 2,193) |
| DOB of a repaired MRZ (`NicopMrz.toIdentity`) | 0/2,302 `proposed`/`confirmed`: **pass** (was 2,302 `confirmed`) |

**Verdict AC9: met** for repaired MRZs (7/7 tests). `Td1MrzLocatorTest.repairedMrzConfirms…` was renamed and changed by the dev to expect `uncertain`.

## Defects and status

| ID | Title | Status |
|---|---|---|
| D1 | PD-014 AC2: O read for 0 in the DOB, fixture expected invalid | **Closed, not a parser bug.** The fixtures were regenerated (generator v2) to model the positional fix. A separate `ocr-fix-fails-check` set keeps a failing DOB check under AC2 |
| D2 | PD-027 AC8: same-line insert+delete passes every check with other values | **Accepted ICAO TD1 limit**, mitigated by D-27 (dev change in `NicopMrz.kt`). Mitigation test passes |
| D3 | PD-027 AC9: same repaired MRZ from one frame counted N times (`IdConsensus.kt` `onMrz`) | **Fixed by dev**, test passes |
| D4 | PD-027 AC9: repaired MRZ alone → ID `proposed` over N frames | **Fixed by dev**, test passes |
| D5 | PD-027 AC9: repaired MRZ alone → DOB `confirmed` (`NicopMrz.kt`) | **Fixed by dev**, test passes |

### Residual risk (D2, after D-27)

An exact MRZ alone can still make the ID `proposed` over 3 frames: 1,463 of the 1,583 exact-path wrong MRZs in the sample, 6 of them with a wrong ID. This is allowed by PD-026 AC2 and D-27.

- **How to read these numbers.** They are a *conditional* rate on *synthetic* damaged reads. They count how the consensus treats MRZs that were already damaged by seeded same-line double edits (1,000 per fixture) and that still pass every check. They are **not** a field rate. How often such a read happens on real cards and phones is unknown, and only the pilot can measure it.
- **When this residual is acceptable.** Only if both conditions hold:
  1. PD-037 shows a `proposed` ID visibly differently from a `confirmed` one and requires an explicit agent confirmation.
  2. The pilot measures whether agents really compare the proposed ID with the card.
- **Impact of a wrong ID.** A wrong ID gives a wrong per-event HMAC reference, so a duplicate registration can be missed. That is a **draw-fairness** risk (one person, two tickets), not a privacy leak: no ID, image or MRZ is stored or exposed by it.

## Not verified here

- Real ML Kit and real NICOP MRZ reads. The fixtures are synthetic and fictitious, and the pilot must measure the repair rate and the exact-path collision rate on device.
- Timings on a low-end phone. JVM desktop timings only (double-edit sweep about 2.5 s for 18,000 reads).
- App-module wiring of `Td1MrzLocator` / `IdConsensus.onMrz` with real frame sequences: not present yet. The frame-key rule is checked only in scanner-core.
- PD-027 AC10 (exact MRZ only as D-14 ground truth): out of scope.
