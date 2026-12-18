# PocketDay Pro

A fully offline personal expense and money manager for Android, built with React Native and TypeScript.
Everything stays on the phone, encrypted. The release build has no internet permission.

## What is in this folder

| Path | Contents |
| --- | --- |
| `App.tsx`, `index.js` | App shell, navigation, lock screen |
| `src/core` | Money maths (integer minor units, exact fractions), dates, keypad calculator, insights, reports, receipt parsing, calculators |
| `src/db` | Database schema and migrations, double-entry ledger, budgets, goals, loans, recurring payments, investments, trips, backup and restore |
| `src/screens`, `src/ui` | Every screen, the 13 themes, charts and shared controls |
| `src/i18n/bn.ts` | Bengali text for every English sentence in the app |
| `src/native` | Contract between the JavaScript and the Android code |
| `android/app/src/main/java/com/pocketday/pro` | Android Keystore, encrypted receipts, offline OCR, PDF writer, backup format, reminders, home screen widgets |
| `assets` | Bundled fonts (Inter, Manrope, Poppins, Noto Sans Bengali, a serif) and their licences |
| `android/app/src/main/assets/tessdata` | English and Bengali OCR models |
| `test` | Automated tests (see `TEST-REPORT.md`) |
| `preview` | A browser preview of the same screens, used for layout and end-to-end checks |

## Build it yourself

Requirements: Node 22, JDK 17, Android SDK with platform 37 and NDK 28.2.13676358 (Android Studio installs these).

```bash
npm ci
npm run typecheck && npm test && npm run test:java   # logic, database and backup tests
cd android
./gradlew assembleRelease bundleRelease               # unsigned unless a key is supplied, see below
```

The build downloads Gradle libraries once, including the OCR engine from jitpack.io. After that the app itself never uses the network.

### Signing key

Updates only install over an earlier copy when both are signed with the **same key**. Create it once and keep it safe, outside this folder:

```bash
keytool -genkeypair -v -keystore ~/pocketday-release.jks -alias pocketday -keyalg RSA -keysize 4096 -validity 10000
```

Build with it:

```bash
PD_KEYSTORE=~/pocketday-release.jks PD_KEYSTORE_PASSWORD='…' ./gradlew assembleRelease bundleRelease
```

On GitHub, save the key as repository secrets so every build uses it: `PD_KEYSTORE_B64` (output of `base64 -w0 pocketday-release.jks`) and `PD_KEYSTORE_PASSWORD`. Without those secrets the workflow signs with a throw-away key: such an APK installs and runs, but a later build cannot update it.

### Continuous build

`.github/workflows/build.yml` runs all tests, builds the signed APK and AAB, checks that the release has no internet permission, then installs the release on Android 8.0 and Android 14 emulators in airplane mode and drives it like a user (`test/device/run.py`). Results are published to the branches `results-26` and `results-34`.

## Installing on a phone

1. Copy `PocketDay-Pro.apk` to the phone.
2. Open it and allow installing from that source when Android asks.
3. Android 8.0 or later is needed.

## Security design

- The SQLite database is encrypted with SQLCipher. Its 256-bit key is random and wrapped by an AES key held in Android Keystore.
- Receipt images are encrypted one by one (AES-GCM) in private storage.
- PINs and passwords are never stored: only a PBKDF2-SHA256 hash (210,000 rounds) with a random salt. After five misses the app waits 30 seconds, doubling up to 15 minutes, and this survives restarts.
- Android cloud backup and device transfer are turned off for all app data.
- Screenshots and the recent-apps preview are blocked by default.
- Backups (`.pdbak`) are encrypted with a key made from the backup password only (PBKDF2-SHA256, 310,000 rounds, AES-256-GCM in authenticated chunks), so they restore on any phone and any change to the file is detected.

## Licences

Fonts: SIL Open Font License (see `assets/licenses`). Icons: Lucide (ISC). OCR: Tesseract (Apache 2.0) via Tesseract4Android, trained data from tessdata_fast (Apache 2.0).
