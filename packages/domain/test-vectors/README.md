# Shared golden test vectors

Rules implemented twice, once in JS (`packages/domain/src`, the reference) and once in Kotlin (`mobile/android/scanner-core`), are tested against the same JSON vectors in this folder (ADR-0001 §3). The two sides must not drift.

- One file per rule, e.g. `canonical-id.json` (PD-011) and `card-date.json` (PD-013).
- Shape: `{ "rule": "...", "version": 1, "cases": [ { "input": "...", "expected": { ... } } ] }`.
- Jest reads the files directly. Kotlin tests read them from the `pakdraw.testVectorsDir` system property set in `scanner-core/build.gradle.kts`.
- Fictitious values only. IDs start with `99999-` (D-7). No real names, numbers or dates.
