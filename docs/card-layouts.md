# Card layouts observed (no personal data)

Notes from real cards the product owner shared on 2026-12-07. **The images are real identity documents (one belongs to a third party) and must never be committed, uploaded or copied into tests.** Only the layout facts below are recorded. Test fixtures must be synthetic cards built from these layouts, with invented values.

## Smart NICOP — front (bilingual)
- Header "PAKISTAN / National Identity Card" (same generic title as Smart CNIC → card family is decided by other cues, e.g. "Country of Stay" ≠ Pakistan, or the MRZ on the back).
- Left column, top to bottom: `Name` (Latin) + Urdu name under it; `Father Name` **or** `Husband Name` (Latin) + Urdu; `Gender` | `Country of Stay`; `Identity Number` | `Date of Birth`; `Date of Issue` | `Date of Expiry`.
- Values sit **below** their labels. Dates are `DD.MM.YYYY`. ID is `#####-#######-#`.
- Chip on the left, photo on the right, small ghost photo + 5-digit number bottom-left (not the ID — must not be confused with it).

## Smart NICOP — back
- ID number repeated top right; Present / Permanent address in Latin; QR code; 12-digit serial under the QR (not the ID).
- **ICAO TD1 MRZ, 3 × 30 characters**: line 1 `I<PAK` + document number (9 chars, alphanumeric) + check digit + optional field containing the 13-digit ID; line 2 DOB `YYMMDD`+check, sex, expiry `YYMMDD`+check, `PAK`, optional data, composite check; line 3 `SURNAME<<GIVEN`.
- → The MRZ can confirm ID, DOB, expiry and sex with checksums; document number ≠ identity number.

## Smart CNIC — front
- Same layout as Smart NICOP front, `Country of Stay` = Pakistan. Here the relation label was `Husband Name`.

## Smart CNIC — back
- ID number top right, QR, 12-digit serial; addresses **in Urdu only**; **no MRZ** (an Urdu "lost card" notice instead).
- → Back adds nothing needed for registration except cities, which are in Urdu — Tesseract `urd` territory; front-only scan is the normal path for CNIC.

## Capture conditions seen
- Card on a busy patterned fabric (strong false-contour risk), slight perspective, phone held portrait with card landscape, warm indoor light.
- Flatbed scan of a card on white page, card occupying a small part of the frame.
