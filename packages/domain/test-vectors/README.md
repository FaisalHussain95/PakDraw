# Shared golden test vectors

ID and card-date normalization are implemented **only in Kotlin** (`mobile/android/scanner-core`), by owner decision (option A). There is no JS implementation. These JSON files are the executable specification. The Kotlin tests run every case. Jest checks the schema only (`test/vectors.test.js`).

The cases were checked against a JS prototype of these rules (commit `67e7d34`) before it was removed, so the files are consistent with the rules below.

| File | Story | Implementation |
|---|---|---|
| `canonical-id.json` | PD-011 | Kotlin `scanner-core` (android-native-dev) |
| `card-date.json` | PD-013 | Kotlin `scanner-core` (android-native-dev) |

JS only does display formatting of manual-entry keystrokes (`src/idInputMask.js`), which is never used for HMAC or dedup. Native normalizes the raw typed string and returns the HMAC ref plus the canonical display value.

## Shape

```json
{
  "rule": "canonical-id",
  "version": 1,
  "description": "...",
  "cases": [
    { "input": "...", "expected": "99999-1234567-1", "note": "..." },
    { "input": "...", "error": "wrong_length", "note": "..." }
  ]
}
```

- Each case has `input` (string), `note` (description, not compared) and exactly one of `expected` (success value) or `error` (reason code). Inputs are unique.
- Non-ASCII and invisible characters are written as `\uXXXX` escapes (astral characters as surrogate pairs). Length limits are in UTF-16 code units (Kotlin `String.length`).
- The order in which reasons are checked is part of the contract. Vectors pin it (e.g. a letter wins over a wrong length).

## Character classes (both rules)

- **Digits**: ASCII `0-9`, Arabic-Indic U+0660–U+0669, Extended Arabic-Indic (Urdu) U+06F0–U+06F9. Scripts may be mixed. Nothing else maps: no fullwidth, Devanagari or mathematical digits, no letter-to-digit substitution (O→0, l→1 belongs to fusion, PD-051).
- **Dashes**: U+002D, U+2010, U+2011, U+2012, U+2013, U+2014, U+2015, U+2212, U+FE63, U+FF0D. Not U+00AD (soft hyphen) or U+FE58.
- **Spaces**: U+0020, U+0009 (tab), U+00A0, U+2007, U+2009, U+202F. Not U+200B (zero-width space) or newline.
- **Bidi controls, removed anywhere before parsing**: U+061C, U+200E, U+200F, U+202A–U+202E, U+2066–U+2069.
- Iterate by code point: an astral character is one `other` character.

## `canonical-id` (PD-011)

`expected` is `#####-#######-#` in ASCII digits. Checks, in order:

1. Input longer than 64 UTF-16 units (before bidi removal) → `wrong_length`.
2. Remove bidi controls, trim leading/trailing spaces. Nothing left → `empty`.
3. Any character that is not a digit, dash or space → `invalid_character`.
4. Digit count ≠ 13 → `wrong_length` (so `-` alone is `wrong_length`).
5. Separator groups (maximal runs of dashes/spaces between digits) must hold at most one dash and sit after digit 5 and/or after digit 12. Either or both may be missing. A group at the start or end, elsewhere, or with two dashes → `misplaced_separator`.

No check-digit or semantic validation (OQ-9). A reason code never contains the input.

## `card-date` (PD-013)

`expected` is `{ "y": 1990, "m": 7, "d": 3 }`. Format `D[D]<sep>M[M]<sep>YYYY`. `<sep>` is `.`, `/` or any dash, and both separators must be the same kind (two different dash variants count as the same kind). Checks, in order:

1. Input longer than 32 UTF-16 units → `invalid_format`.
2. Remove bidi controls, trim outer spaces. Nothing left → `empty`.
3. Any character that is not a digit, `.`, `/`, dash or space → `invalid_character`.
4. Inner space, leading/trailing/doubled separator, not exactly three parts, mixed separator kinds, day or month not 1–2 digits, year not 4 digits → `invalid_format`.
5. Year outside 1900–2099 → `year_out_of_range` (checked before the day).
6. Impossible Gregorian date (month 0/13, day 0, 31.04, 29.02 in a non-leap year) → `invalid_date`.

The result is held in memory only. Native emits it to JS as ISO `YYYY-MM-DD` (ADR-0001 §4.2).

## Rules

- Kotlin tests read the files through the `pakdraw.testVectorsDir` system property set in `scanner-core/build.gradle.kts`.
- Fictitious values only. IDs start with `99999-` (D-7). No real names, numbers or dates.
- To change a rule, update this README and the vectors in the same change, then the Kotlin code.
