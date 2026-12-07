# Field signing key (owner only)

This directory holds the **real signing key of the `field` APK** (PD-008, PD-081, OQ-20). Everything here except this README is gitignored, and CI fails if a keystore, a signing properties file or a private key is ever tracked (`scripts/check-no-signing-files.js`). CI never holds the key: it builds an unsigned test APK (`-PpakdrawCiUnsignedField=true`) named `...-UNSIGNED-TEST-DO-NOT-INSTALL-...`, which must never be installed on a field device.

Why it matters: Android only accepts an update signed with the same key. Whoever holds this key can push an "update" that reads the event database, uses the app's Keystore keys and adds `INTERNET` back. Whoever loses it can no longer update installed field apps. They would have to uninstall them, which deletes the event data on the phone.

## 1. Generate the key (once, on the owner's machine)

From the repo root:

```sh
keytool -genkeypair -v -keystore signing/pakdraw-field.jks -alias pakdraw-field -keyalg RSA -keysize 4096 -validity 10000
```

- `keytool` prompts for the password and the name fields. Do not pass `-storepass` or `-keypass` on the command line, because they would end up in your shell history.
- Use a long random password (a passphrase of 5 or more random words, or 20 or more random characters). Never use `android`: the build refuses it.
- Recent JDKs create a PKCS12 store despite the `.jks` name. In PKCS12 the key password is the store password, so put the same value in both fields below.
- Restrict access: `chmod 600 signing/*`.

## 2. Create `signing/keystore.properties`

Template. The values are placeholders: replace them on your machine only, and never paste the real values into a tracked file, an issue, a chat or an agent prompt.

```properties
# signing/keystore.properties (gitignored). storeFile is relative to signing/.
storeFile=pakdraw-field.jks
storePassword=REPLACE_WITH_STORE_PASSWORD
keyAlias=pakdraw-field
keyPassword=REPLACE_WITH_KEY_PASSWORD
```

## 3. Build and record the certificate fingerprint

```sh
cd mobile/android && ./gradlew :app:assembleField
```

`:app:checkFieldSigning` runs first. It fails with a named rule (`FIELD-SIGN-NO-CONFIG`, `FIELD-SIGN-DEBUG-CERT`, `FIELD-SIGN-DEBUG-PASSWORD`, ...) when the file is missing or the key is a public debug key. When it passes, it prints `field signing certificate SHA-256 AA:BB:...`. The fingerprint is public. Send it to lead-dev: PD-080 pins it in `mobile/android/gradle.properties` (`pakdrawFieldCertSha256`), and from then on any other certificate fails the build.

## 4. Offline backup (required before the first real event)

- Keep at least **two offline copies** of `pakdraw-field.jks`, for example two encrypted USB drives stored in two different places. Do not use cloud storage, email or a messaging app.
- Store the password **separately** from the key files, for example on paper in a safe or in an offline password manager.
- Test a restore once: copy the backup to a clean machine, recreate `keystore.properties` and check that the build prints the same SHA-256.
- If the key leaks, treat it as an incident: stop distributing APKs signed with it, tell lead-dev and security-reviewer, and plan a key rotation (new key, reinstall on every device after the current event is closed and exported).
