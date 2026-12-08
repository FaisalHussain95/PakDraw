# ADR-0006: QR rendering and scanning; native camera and QR views

- Status: **Accepted** (2026-12-08, security-reviewed). The review's changes are folded in (H2, M9, L2, L4, L14). Owner decision D-41: ML Kit telemetry is kept (§5).
- Date: 2026-12-08
- Stories: PD-078 (pairing QRs), PD-084, PD-085, PD-033 (camera preview), PD-025 (`FLAG_SECURE`).
- Related: [ADR-0001](0001-parsing-hmac-location-and-bridge-contract.md) §4 and A4, [ADR-0004](0004-event-keys-and-device-pairing.md) rev 2 §5.

## 1. Context

- Pairing (ADR-0004 §5) shows and scans four binary QRs (`J`, `P`, `R`, `W`). `W` holds the wrapped `K_ref`. No QR payload may cross the bridge (ADR-0001 §4.3, PD-078 AC5).
- Offline: no `INTERNET`, no Play Services module downloads (CLAUDE.md). `P` is about 1.0–1.2 KB: a dense QR that must scan on a low-end phone, screen to screen.
- PD-033 needs a CameraX preview for the card scanner. The pairing scanner needs a camera too, and one native camera component should serve both.
- New Architecture: native views are Fabric components with codegen specs in `mobile/src/native/`.

## 2. Decision

1. **Encode** with **ZXing core** (`com.google.zxing:core:3.5.4`) in Kotlin, drawn by a Fabric view **`PakQrView`** whose only props are `{ sessionId: string, active: boolean }`.
2. **Decode** with **bundled ML Kit barcode scanning** (`com.google.mlkit:barcode-scanning:17.3.0`), restricted to `FORMAT_QR_CODE`. **ZXing core** decoding is the fallback.
3. One CameraX Fabric view **`PakCameraView`** with props `{ sessionId: string, active: boolean, purpose: 'card' | 'qr', torch: boolean }`.
4. **No payload in JS, ever**: a decoded QR goes straight from the analyzer to the native pairing session. JS gets only `onPairing` state changes (ADR-0001 A4).

## 3. `PakQrView` (render)

- Spec: `mobile/src/native/PakQrViewNativeComponent.js` (Flow, codegen). Props: `sessionId`, `active`. No other prop, no event, no command.
- The view asks the native pairing registry (`PakEvent`) for the QR of `sessionId`'s **current step**: `J` (agent, `show_join_qr`), `P` (admin, `show_pairing_qr`), `R` (agent, `confirm_code`), `W` (admin, `show_w`), and the final-batch receipt `F` (admin, `onReceipt` state `show_receipt`, ADR-0004 §10.2). In any other state, or if `active` is false, the view is blank. The view never takes a payload from JS.
- Rendering: `QRCodeWriter`, byte mode, error correction **L** (screen to screen, nothing to damage; this keeps `P` near version 25–28), quiet zone 4 modules, integer pixels per module, black on white. The bitmap lives only in the view's memory. It is recycled and cleared on state change, `active = false`, unmount and `onHostPause`. It is never written to disk or cache, never shared, and has no long-press or copy action.
- Accessibility: one generic content description ("QR code", EN/UR). Nothing derived from the payload.
- The screen has `FLAG_SECURE` (PD-025). While a QR is shown, the view may raise the window brightness and restores it on leave.
- `J` is regenerated every 120 s (ADR-0004 §5.3). The view redraws by itself, and JS sees only the state.

## 4. `PakCameraView` (preview and analysis)

- Spec: `mobile/src/native/PakCameraViewNativeComponent.js`. Props: `sessionId`, `active`, `purpose`, `torch`. `purpose` is fixed for the life of the view: changing it requires unmounting. This amends ADR-0001 §4, which listed `active` and `torch` only (A4).
- CameraX `PreviewView` + `ImageAnalysis` with `STRATEGY_KEEP_ONLY_LATEST`, YUV_420_888, about 1280×720 for `qr`. The analyzer runs on a dedicated single-thread executor. `ImageProxy.close()` is called in `finally`. Nothing runs on the UI or JS thread. Bind/unbind follows `active` and the host lifecycle.
- **`purpose: 'card'`**: the PD-033 scanner pipeline (ADR-0001 §4). **The barcode scanner never runs in card mode.** Smart CNICs carry a QR, and PakDraw does not read it (PLAN §8: only if NADRA publishes a format).
- **`purpose: 'qr'`**: each frame goes to the QR decoder. A decoded value is passed **in native memory** to the `PakEvent` session `sessionId` (pairing, or a receipt scan, ADR-0004 §10.2), which checks the magic, version and type (ADR-0004 §5.2). A value that is not a PakDraw pairing QR (for example a card QR) is dropped unparsed and unlogged, and at most once per 2 s JS sees `onPairing { state, error: 'E_PAIR_INVALID_QR' }`. Decoded byte arrays are zeroed after the hand-off. Decoding stops once the session leaves its scanning state.
- Camera permission: the existing `E_CAMERA_PERMISSION` / `E_CAMERA_UNAVAILABLE` codes, through `onPairing.error` in `qr` mode and `onError` in `card` mode.

## 5. Decoder: bundled ML Kit, ZXing fallback

- **ML Kit** `com.google.mlkit:barcode-scanning:17.3.0` (bundled: the model `mlkit_barcode_models` and `libbarhopper_v3.so` are inside the AAR, nothing is downloaded). Client: `BarcodeScannerOptions.setBarcodeFormats(Barcode.FORMAT_QR_CODE)`. We read `rawBytes` only, never `displayValue` or the parsed types.
- **Transitive artifacts (security review H2).** The bundled AARs' POMs declare the **thin** `com.google.android.gms:play-services-mlkit-text-recognition:19.0.1` / `play-services-mlkit-barcode-scanning:18.3.1`, then `play-services-mlkit-text-recognition-common`, `com.google.firebase:firebase-components` / `firebase-encoders*` and `com.google.android.datatransport` (telemetry). `check-field-deps.js` waives **only** pinned `-common`/API and registry artifacts whose direct parent is the pinned bundled root or another waived node. It **never** waives the thin artifacts themselves. The provisional fixture built from the POMs therefore **fails today**. android-native-dev produces the real `npm run android:field-deps` output, and the waiver set is rebuilt from it. If the thin artifacts are really in the graph, they must be excluded (Gradle `exclude`) with ML Kit still working, or a reviewed decision is needed before ML Kit ships.
- **No install-time model download.** `check-field-manifest.js` rule `FIELD-NO-MLKIT-DOWNLOAD` fails on `<meta-data android:name="com.google.mlkit.vision.DEPENDENCIES">` in the merged field manifest.
- **Offline proof (android-native-dev, instrumented, field build)**:
  1. Play Services **enabled** and the device network **on** (the realistic case: Play Services runs in its own process and could download for us). On a fresh install, the first bundled OCR and the first QR decode must request **no** module or model download (checked in `adb shell dumpsys` for Play Services module requests and in logcat for ML Kit/Dynamite download lines), and our process must make **no** Clearcut or Play Services logging binder call (`adb shell am trace-ipc start` / `stop` around the test, no transaction to a `com.google.android.gms` logging or Clearcut interface).
  2. Play Services disabled and airplane mode: both still work on the first frame.
  3. A dex search of the field APK (`apkanalyzer dex packages` or `dexdump`) for `ClearcutLogger` and `DynamiteModule`. Any hit is traced to its caller and reviewed.
  - **If any Play Services path exists for barcode decoding, QR decoding falls back to ZXing only** (drop `com.google.mlkit:barcode-scanning`). Text recognition gets the same review under PD-033.
- **Telemetry components (M9, L14): kept (owner decision D-41).** The owner chose **not** to strip ML Kit's datatransport components, to stay within the ML Kit terms. There is no `tools:node="remove"` for them. `FIELD-COMPONENTS` in `check-field-manifest.js` allow-lists exactly `com.google.mlkit.common.internal.MlKitComponentDiscoveryService`, `com.google.android.datatransport.runtime.backends.TransportBackendDiscovery`, `com.google.android.datatransport.runtime.scheduling.jobscheduling.JobInfoSchedulerService` and `com.google.android.datatransport.runtime.scheduling.jobscheduling.AlarmManagerSchedulerBroadcastReceiver`. Any other new component still fails.
  - Without `INTERNET` these components cannot send anything. The H2 proofs above still apply: no module or model download, and no Play Services network path triggered by our app.
  - **Owner-accepted residual risk**: ML Kit's local datatransport events database (`databases/com.google.android.datatransport.events`, with its SQLite sidecars of the same name) may be created in app data. It holds ML Kit usage metadata only (SDK, API and timing events), never identity data, images or OCR text. It is excluded from backup like all app data. The QA "no file outside `noBackupFilesDir/pakdraw/`" check (ADR-0005 §4) exempts **that file by exact name only**, so it still catches everything else. qa-engineer also checks, on a dump after a full fictitious flow, that the file has no PD-020 pattern hits.
- **`DEPS-NO-CODE-SCANNER`** matches `play-services-vision*` broadly. It may need narrowing once the real graph is known (L2).
- **ZXing fallback**: `QRCodeReader` + `HybridBinarizer` on the Y plane (`PlanarYUVLuminanceSource`), `TRY_HARDER`, `POSSIBLE_FORMATS = QR_CODE`. It is used for the session when the ML Kit client fails to initialise or reports itself unavailable. It is not run in parallel on every frame (CPU on low-end phones). ZXing also decodes in JVM tests, so the full J → P → R → W protocol round-trips in CI without a device.
- Licences: ZXing core **Apache-2.0**, its `NOTICE` text reproduced in the field build's licence screen (L4). ML Kit: Google ML Kit terms, with its `third_party_licenses` notices included in the field build's licence screen.

## 6. Rejected options

| Option | Why not |
|---|---|
| Google code scanner (`com.google.android.gms:play-services-code-scanner`) | Its scanner module is downloaded through Play Services. It runs its own UI and returns the raw value to the app. Banned by the new `DEPS-NO-CODE-SCANNER` rule |
| Thin ML Kit (`play-services-mlkit-barcode-scanning` alone) | The model is downloaded by Play Services (`DEPS-NO-UNBUNDLED-MLKIT`) |
| Legacy Mobile Vision (`play-services-vision`) | Deprecated, and downloads native code through Play Services (`DEPS-NO-CODE-SCANNER`) |
| `react-native-vision-camera` code scanner or frame processors | Delivers decoded values (and frames, for frame processors) to JS. Also a second camera stack beside CameraX |
| `react-native-qrcode-svg` or any JS encoder | The payload would be a JS prop |
| QR as a base64 image through JS | An image on the bridge (ADR-0001 §4.3) |
| `zxing-android-embedded` (`IntentIntegrator`) | A separate legacy-camera activity that returns the payload in an `Intent` result. Duplicates CameraX |
| A fully native pairing activity | Would keep payloads native, but it moves the EN/UR, RTL screens out of React Native, where rn-dev owns them. The Fabric views give the same isolation |
| ZXing only, no ML Kit | Weaker on dense, tilted, low-light screen-to-screen QRs, which matters for `P`. Kept as the fallback |

## 7. Consequences

- **android-native-dev**: produce the real field dependency graph first and rebuild the waiver from it (H2); add `com.google.zxing:core:3.5.4` and `com.google.mlkit:barcode-scanning:17.3.0` with pinned hashes (M10); run the three offline proofs of §5 and add the four allow-listed ML Kit components only when ML Kit lands (M9); build `PakQrView` and `PakCameraView` (with `purpose`) as Fabric components; run the analyzer as in §4; implement the ZXing fallback; run the offline proof of §5; measure the `P` scan time (version, distance, light) on the pilot low-end phones, with the ADR-0004 §5.8 fallback if it is too slow; re-run `npm run android:field-deps` and `check:field-manifest`.
- **rn-dev**: pairing screens mount `PakQrView` / `PakCameraView` with `sessionId` and `active` only, and drive the UI from `onPairing` (ADR-0001 A4). Never pass anything else to these views.
- **qa-engineer**: keep `FIELD-COMPONENTS`, `FIELD-NO-MLKIT-DOWNLOAD` and the deps waiver self-tests green; a static check that the two view specs keep exactly these props; a JVM round trip J → P → R → W through ZXing encode and decode; a test that card mode never instantiates the barcode scanner; a PD-020 logcat scan while a foreign QR (fictitious card-like content) is shown in `qr` mode.
- **security-reviewer**: review §3–§5. The kept telemetry components and the events DB are owner-accepted residual risks.
