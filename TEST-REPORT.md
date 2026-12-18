# PocketDay Pro 1.0.0: test report

Every result below was produced by actually running the test. Nothing is marked as passed without running it.

## Build tested

| Item | Value |
| --- | --- |
| Source | github.com/shamim330/pocketday-pro, commit 748a69f |
| Build | GitHub Actions run 50357570705, `./gradlew assembleRelease bundleRelease` on ubuntu-latest, JDK 17, React Native 0.89.1, Hermes, new architecture |
| APK | PocketDay-Pro.apk, 120 MB (arm64-v8a, armeabi-v7a, x86_64), SHA-256 31a38614b022f2c29d39098bbfec64c5a155478e182dd4c69b91b3c284c2f76c |
| AAB | PocketDay-Pro.aab, SHA-256 1cd8b1c2124515ca6ac0cae6fe28d5a25b41b943199588126486fba6ca42918a |
| Signature | APK signature scheme v2, certificate SHA-256 cb591c6b8f8844d45b1a44b7e5ce30a2555303f92330a9da5c3770bef9f6ae36 (the permanent key) |
| Package | com.pocketday.pro, versionCode 1, versionName 1.0.0, minSdk 26 (Android 8.0), targetSdk 37 |
| Permissions in the release | POST_NOTIFICATIONS, RECEIVE_BOOT_COMPLETED, WAKE_LOCK, USE_BIOMETRIC, USE_FINGERPRINT, and an internal receiver permission. **No INTERNET permission** (checked with `aapt2 dump badging` and on the installed app). |
| Native libraries | 16 KB page aligned (checked with `zipalign -c -P 16`) |
| Bundled assets | 15 fonts, English and Bengali OCR models, JavaScript bundle. Nothing is downloaded at run time. |

## 1. Logic, money and database tests (`npm test`, Node 22, real SQLite)

29 of 29 passed.

| Test | Result |
| --- | --- |
| money formatting and parsing | Pass |
| exact arithmetic | Pass |
| keypad calculator | Pass |
| calendar: month ends, leap years, custom month start | Pass |
| receipt parser | Pass |
| calculators | Pass |
| every text in the app has Bengali | Pass |
| translations keep every placeholder | Pass |
| section 27 financial accuracy table | Pass |
| section 3 dashboard scenario | Pass |
| transfer with fee (section 8) and idempotent double tap | Pass |
| interrupted transfer rolls back completely | Pass |
| refunds: refund date, limits, category | Pass |
| edit, delete, undo, purge, bulk | Pass |
| search and filters | Pass |
| loans: principal is never income or expense, interest is | Pass |
| goals: transfers into savings are not spending; allocations add no asset | Pass |
| recurring: catch-up once, never twice, skip, snooze, month end | Pass |
| budgets: scopes, rollover, closed, overspend, alerts once | Pass |
| multi-currency uses the rate saved at posting time | Pass |
| investments: no double counting, gain on sale | Pass |
| insights explain themselves and stay quiet without history | Pass |
| profiles are isolated | Pass |
| backup: replace, merge, duplicates, rollback, versions | Pass |
| migration upgrades in place and rolls back on failure | Pass |
| reports reconcile and exports are safe | Pass |
| net worth trend, balances over time, reminders | Pass |
| 13 themes, five featured first, text contrast at least 4.5 to 1 | Pass |
| every suggested layout lists every widget once | Pass |

The section 27 accuracy table (opening cash ৳10,000, salary ৳50,000, food ৳5,000, rent ৳12,000, transport ৳3,000, internal transfer ৳5,000) produces income ৳50,000, expenses ৳20,000, net ৳30,000, balance ৳40,000, savings rate 60%. The transfer does not change the balance.

## 2. Backup format tests (`npm run test:java`)

13 of 13 passed.

| Test | Result |
| --- | --- |
| round trip json | Pass |
| round trip image | Pass |
| wrong password | Pass |
| not a backup | Pass |
| empty file | Pass |
| cut file | Pass |
| cut at chunk boundary | Pass |
| bytes added at end | Pass |
| 60 random single-bit changes all detected | Pass |
| swapped chunks | Pass |
| unsafe file names refused | Pass |
| plain text is not visible | Pass |
| PBKDF2-SHA256 known answer | Pass |

## 3. Screen tests through the real screens (browser preview, real SQLite)

28 of 28 passed. These tap and type through the same React Native screens rendered in Chromium with a stand-in for the Android parts.

| Test | Result |
| --- | --- |
| mismatched PIN is refused  | Pass |
| onboarding creates wallet, balance and budget  | Pass |
| keypad shows 720 live  | Pass |
| double tap on Save records once  | Pass |
| income recorded  | Pass |
| wallet added  | Pass |
| transfer ৳5,000 with ৳10 fee  | Pass |
| search finds by amount  | Pass |
| search text kept on return  | Pass |
| delete restores balance  | Pass |
| undo brings it back  | Pass |
| scan saves nothing by itself  | Pass |
| corrected receipt saved once with its image  | Pass |
| declined camera offers other ways  | Pass |
| privacy mode hides amounts in text and labels  | Pass |
| widgets hide amounts  | Pass |
| backup file name  | Pass |
| wrong backup password refused, data untouched  | Pass |
| backup restored exactly  | Pass |
| lock hides every screen  | Pass |
| five wrong PINs start a wait  | Pass |
| right PIN unlocks after the wait  | Pass |
| language switches instantly  | Pass |
| new profile is empty and separate  | Pass |
| theme change keeps card order  | Pass |
| suggested layout applies on request  | Pass |
| cancel keeps theme  | Pass |
| no script errors  | Pass |

## 4. Signed release on Android emulators in airplane mode (`test/device/run.py`)

Each run installs the signed release on a clean emulator that is already in airplane mode and drives it with taps and typing. The first row runs 8 on-device tests of the Android code: Keystore keys, encrypted receipt files, **English receipt OCR** (reads SHWAPNO, 15/12/2026 and 630.00), **Bengali OCR** (reads মোট), blurry image handled, **PDF with Bengali text** over several pages, encrypted backup with wrong-password refusal, and a reminder that shows once even when the job runs twice and hides details on the lock screen.

### Android 8.0 (API 26), x86_64 emulator: 20 of 20 passed
| Check | Result | Note |
| --- | --- | --- |
| Android parts: keys, receipt encryption, English and Bengali text reading, PDF, backup, reminders | Pass |  |
| Airplane mode is on before installing | Pass |  |
| Signed release installs on a clean device | Pass |  |
| Installed app does not hold the internet permission | Pass |  |
| First launch and setup work offline | Pass |  |
| Screenshots are blocked by default | Pass |  |
| Salary of 50,000 is recorded with the keypad | Pass |  |
| Expense typed as 17,000 + 500 is saved as 17,500, once, after a double tap | Pass |  |
| Records survive force stop, and the app asks for the PIN | Pass |  |
| Wrong PIN is refused | Pass |  |
| Update to a newer version keeps every record | Pass |  |
| Receipt is read offline, corrected and saved once | Pass |  |
| Force stop after saving the receipt keeps it | Pass |  |
| Database file on disk is encrypted | Pass |  |
| Lock after leaving the app | Pass |  |
| Home screen fills real cards for the six featured themes | Pass |  |
| Bengali interface | Pass |  |
| All main tools open without a crash | Pass |  |
| No crash in the system log | Pass |  |
| Log contains no amounts, names or PIN | Pass |  |

### Android 14 (API 34), x86_64 emulator: 20 of 20 passed
| Check | Result | Note |
| --- | --- | --- |
| Android parts: keys, receipt encryption, English and Bengali text reading, PDF, backup, reminders | Pass |  |
| Airplane mode is on before installing | Pass |  |
| Signed release installs on a clean device | Pass |  |
| Installed app does not hold the internet permission | Pass |  |
| First launch and setup work offline | Pass |  |
| Screenshots are blocked by default | Pass |  |
| Salary of 50,000 is recorded with the keypad | Pass |  |
| Expense typed as 17,000 + 500 is saved as 17,500, once, after a double tap | Pass |  |
| Records survive force stop, and the app asks for the PIN | Pass |  |
| Wrong PIN is refused | Pass |  |
| Update to a newer version keeps every record | Pass |  |
| Receipt is read offline, corrected and saved once | Pass |  |
| Force stop after saving the receipt keeps it | Pass |  |
| Database file on disk is encrypted | Pass |  |
| Lock after leaving the app | Pass |  |
| Home screen fills real cards for the six featured themes | Pass |  |
| Bengali interface | Pass |  |
| All main tools open without a crash | Pass |  |
| No crash in the system log | Pass |  |
| Log contains no amounts, names or PIN | Pass |  |

Permissions held by the installed app on Android 14: android.permission.POST_NOTIFICATIONS android.permission.RECEIVE_BOOT_COMPLETED android.permission.USE_BIOMETRIC android.permission.USE_FINGERPRINT android.permission.WAKE_LOCK

## 5. Performance (100,000 transactions, Node 22 on a 2-core cloud machine)

| Operation | Time |
| --- | --- |
| Saving 100,000 transactions | 64 µs each |
| wallet balances | 11.4 ms |
| month totals | 0.1 ms |
| month categories | 0.3 ms |
| all-time categories | 30.5 ms |
| all-time buckets | 16.1 ms |
| list first page | 0.5 ms |
| list page at 50,000 | 60.8 ms |
| text search | 7.7 ms |
| top merchants (month) | 1.2 ms |
| top merchants (all) | 321.6 ms |
| budget status | 0.3 ms |
| net worth | 45.5 ms |
| net worth trend | 15.9 ms |
| insights | 71.6 ms |
| health | 19.3 ms |
| notifications | 0.4 ms |
| save one expense | 1.0 ms |

Screens load data in pages of 60 rows. Phone timings will differ; frame rate on a real phone was **not measured**.

## Release gates (section 27)

| Gate | Status |
| --- | --- |
| Clean install of the signed release in airplane mode, first launch, profile, save, force stop, reopen | Pass on API 26 and 34 |
| English receipt scan, amount corrected, saved once, survives force stop | Pass on API 26 and 34 |
| No model, font, login or activation download | Pass (all assets in the APK; airplane mode on throughout) |
| No INTERNET permission in the merged release manifest | Pass |
| Private records excluded from Android cloud backup and device transfer | Done in the manifest (`allowBackup=false`, data extraction rules exclude everything). Not tested with an actual Google backup. |
| Declined camera, blurry image, unsupported text, manual entry | Pass (screen test and on-device OCR test) |
| Uncertain OCR never auto-saved | Pass (nothing is saved before the person presses Save) |
| Bengali interface independent of Bengali OCR | Pass |
| Double taps, interrupted transfers, refunds, partial repayments, transfer fees, delete and restore, month end, leap years, time zones | Pass (logic tests; double tap also on device) |
| Scheduled job after restart does not duplicate a payment | Pass (logic test and on-device reminder test). A full device reboot was **not** tested. |
| Denied notifications leave the in-app list working | Pass (screen test) |
| Insights show their calculation and stay quiet without history | Pass |
| Encrypted backup restored on a different installation, wrong password and damaged files refused before changing data | Pass in logic and screen tests and the backup format tests. Restoring on a second physical phone was **not** tested. |
| Upgrade keeps records | Pass on API 26 and 34 (versionCode 1 to 2). Migration rollback: pass (logic test). |
| Lock timeout, wrong PIN wait, profile isolation, hidden widget amounts, app-switcher privacy | Pass (device and screen tests). Fingerprint unlock **not tested**: emulators had no enrolled fingerprint. |
| Sensitive data not in logs | Pass (log checked on both emulators) |
| Unencrypted export warning, Bengali PDF glyphs, spreadsheet-safe UTF-8 CSV | Pass |
| Screenshots of the featured themes | Pass (PocketDay-Pro-Preview.png, from the Android 14 run) |
| Signing key kept out of the source | Pass (stored as GitHub secrets; `.gitignore` blocks key files) |

## Not tested

- A real physical phone. All device results are from emulators.
- Fingerprint or face unlock with a real sensor.
- Home screen widgets placed on a launcher (the widget code is built in, but no one added a widget during testing).
- A full device reboot with a reminder pending.
- Frame rate (60 FPS) and battery use on a low-end phone.
- Camera capture of a real paper receipt; OCR was tested with generated receipt images.
