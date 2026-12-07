# Shared golden test vectors

Rules implemented twice, once in JS (`packages/domain/src`, the reference) and once in Kotlin (`mobile/android/scanner-core`), are tested against the same JSON vectors in this folder (ADR-0001 §3). The two sides must not drift.

| File | Story | JS reference |
|---|---|---|
| `canonical-id.json` | PD-011 | `normalizeCanonicalId` in `src/canonicalId.js` |
| `card-date.json` | PD-013 | `normalizeCardDate` in `src/dates.js` |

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

- Each case has `input` (string) and exactly one of `expected` (success value) or `error` (reason code). `note` is a human description and is not compared.
- `canonical-id`: `expected` is the canonical string `#####-#######-#` (ASCII digits).
  Reason codes: `empty`, `invalid_character`, `wrong_length`, `misplaced_separator` (`not_a_string` exists in JS only).
- `card-date`: `expected` is `{ "y": 1990, "m": 7, "d": 3 }`.
  Reason codes: `empty`, `invalid_character`, `invalid_format`, `year_out_of_range`, `invalid_date`.
- Non-ASCII and invisible characters are written as `\uXXXX` escapes (astral characters as surrogate pairs) so reviewers can see them. Input length limits are in UTF-16 code units (JS `length` = Kotlin `String.length`).
- The order in which reasons are checked is part of the contract: see the header comment of each JS function. Vectors pin it (e.g. a letter wins over a wrong length).

## Rules

- Jest reads the files directly (`test/vectors.test.js`). Kotlin tests read them from the `pakdraw.testVectorsDir` system property set in `scanner-core/build.gradle.kts`.
- Fictitious values only. IDs start with `99999-` (D-7). No real names, numbers or dates.
- Add a case here first, make JS pass, then port to Kotlin. A case added on one side breaks the other until it is ported.
