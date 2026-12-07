# PakDraw

Offline Android raffle app (React Native New Architecture, JS/JSX, plus a native Kotlin scanner module). Start with `CLAUDE.md`, `docs/PLAN.md`, `docs/backlog.md` and `docs/adr/`.

## Quick start

Requirements: Node ≥ 22.11. For Android builds: JDK 17, Android SDK (compileSdk 37, build-tools 37.0.0, NDK 27.1.12297006).

```sh
npm ci
npm run lint                 # ESLint (no-network + pure-domain rules)
npm test                     # Jest domain + mobile, script self-tests
npm run ci:android           # scanner-core + app unit tests, assembleField, manifest + deps checks
npm run android:debug        # debug app on a device/emulator (Metro: npm start -w @pakdraw/mobile)
```

The field APK is `mobile/android/app/build/outputs/apk/field/app-field.apk`. It is test-signed and has no INTERNET permission.

Never commit real card images or OCR output. Real specimens stay in the gitignored `specimens-private/`. Test IDs use the `99999-` prefix.
