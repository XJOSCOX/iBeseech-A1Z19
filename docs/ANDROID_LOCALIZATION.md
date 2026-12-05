# Android Localization

The foundation supports English (`en`), French (`fr`), Haitian Creole (`ht`), Spanish (`es`), Portuguese (`pt`), German (`de`), Italian (`it`) and Dutch (`nl`). Development offers Follow device language and eight explicit selections labeled with native language names. The first supported device locale is selected in device mode and retains its region. English is the fallback when no device language is supported. Explicit choices keep a matching device regional locale when available and fall back to the chosen language tag otherwise. Qualified linguistic review is pending for all translations.

All currently implemented app copy and accessibility descriptions use Android resources. The default `values` directory is English. Seven `values-<language>` directories mirror the same keys and formatting placeholders. Six shared strings live in `src/main/res` and 33 showcase strings live in `src/development/res`. The app name and variant labels are invariant. The version line retains the positional string and integer arguments. Use Android plurals for quantity copy. Development uses these resources for member distances and credential retry guidance.

`core/localization` resolves the effective locale and provides a localized Android resources and configuration scope to Compose. Switching language updates visible text without recreating the Activity or resetting Compose state. The app-private `foundation_display` DataStore stores the `language` and `appearance` keys independently. The application supports this path from API 29. No platform-level locale preference is written. Language splitting is disabled in the Android bundle configuration so variants with language selection can always resolve their packaged resources. Only debug APKs are enabled. [Appearance persistence](ANDROID_THEME_MANAGEMENT.md).

## Backend errors

P3-T019 consumes the existing backend `code` and `messageKey` contract. Select a localized Android resource with an explicit mapping from known stable codes and verify the expected message key. Use locally approved typed formatting arguments where the contract allows them. Use a generic resource for absent or unknown combinations. Raw server messages and untranslated keys are unsuitable for display. Preserve safe request correlation identifiers for diagnostics. [Backend error envelope](BACKEND_ERROR_HANDLING.md) · [Implemented Android error handling](ANDROID_ERROR_HANDLING.md).

## Resource validation

Android builds validate all source value XML with a strict UTF-8 decoder and reject replacement characters, C1 controls and known mojibake. Development debug supports en-XA and ar-XB for expansion and RTL testing. The localization regression compares packaged Discovery strings, and the R2.3-C resource audit records the AAPT2 comparison across all eight languages. [Localization acceptance evidence](audits/P8_2_R2_1/R2_3_C.md)

## Local evidence on 2026-11-29

Historical T017 evidence before D132 retired Local Android. From `apps/android`, the build used JBR 21 and exited 0. Current commands are in the [environment guide](ANDROID_ENVIRONMENT_CONFIGURATION.md#build-and-manual-launch).

```powershell
.\gradlew.bat "-Pibeseech.localApiBaseUrl=http://10.0.2.2:3100" :app:assembleDevelopmentDebug :app:testDevelopmentDebugUnitTest :app:lintDevelopmentDebug :app:assembleDevelopmentDebugAndroidTest :app:assembleLocalDebug :app:testLocalDebugUnitTest :app:lintLocalDebug :app:assembleLocalDebugAndroidTest ktlintCheck --console=plain
```

| Check | Result |
|---|---|
| Kotlin, debug builds and previews | Both application APKs built. Both Development preview definitions compiled, including a 320dp, 140% scale Haitian Creole dark preview. Visual preview rendering remains pending. |
| JVM | 13 per variant, 26 total, zero failures. Each variant ran 3 prior foundation, 3 design system, 3 appearance and 4 localization cases. The locale tests exercised ordered device preferences, fallback, all explicit choices and disk-backed recreation with independent preferences. |
| Instrumentation | Four cases compiled per variant. Device execution was not performed. |
| Static resource checks | Parsed XML key and positional placeholder parity for all eight languages, with 6 shared and 33 Development-only strings. Confirmed the compiled APK resource tables include Haitian Creole and the other supported configurations. |
| Lint and ktlint | ktlint exited 0. Android Lint reported zero errors and eight warnings per variant. The remaining target API and dependency advisories are listed in the [design system](ANDROID_DESIGN_SYSTEM.md#validation) and [theme guide](ANDROID_THEME_MANAGEMENT.md#validation). |
| Dependency and variant boundaries | Development also assembled without the Local property. `:app:dependencyInsight --configuration developmentDebugRuntimeClasspath --dependency androidx.datastore:datastore-preferences` confirmed 1.2.1, exit 0. Lifecycle Runtime Compose remains pinned at 2.10.0. |
| APK and manifest checks | `aapt dump badging`, `aapt dump xmltree`, resource table and packaged DEX inspection verified both identities, SDK 29/36/36, Development-only showcase resources and code, variant-specific API origins, disabled backups and cleartext defaults, and the Local-only emulator exception. Neither app requested Internet access. |
| Backend | `npm.cmd test` exited 0. 20 configuration, 8 database and 38 API cases passed. |
| Documentation and repository | Internal links and anchors, sequential unique decision IDs, task-group status, 56 open decisions, 12 disabled markets, staged sensitive-data patterns and Git ignore checks passed. |

The first localization build exposed a missing picker and then a renamed preference flow. Both were corrected before the final runs. The showcase resources were moved to the Development source set after Lint identified them as unused in Local. The app packages its language resources together instead of suppressing Lint.

| Variant | APK relative to repository root | Bytes | SHA-256 |
|---|---|---:|---|
| `developmentDebug` | `apps/android/app/build/outputs/apk/development/debug/app-development-debug.apk` | 32397978 | `be308aec19598b88660d23bb8534187c33628985497162f5d76c15033378b779` |
| `localDebug` | `apps/android/app/build/outputs/apk/local/debug/app-local-debug.apk` | 32707969 | `1153c2d0cd22f0062f16b87f59e840d1867c17e328e565dfa875c90e0174d553` |

## Owner phone review

1. Open the existing `apps/android` Android Studio project. Confirm **Gradle JDK** is JBR 21, then choose **File → Sync Project with Gradle Files**.
2. In **Build Variants**, choose `developmentDebug` for `:app`. Select your authorized phone in the device picker and click **Run**. Launch **iBeseech Dev**.
3. Scroll through the showcase. Inspect typography, feedback colors, field focus and errors, password visibility, buttons, dialog, and loading and empty states. Use fictional sample text. Try a larger system font size.
4. Choose Light and Dark in **Appearance**. Choose System and change the phone’s appearance. Confirm the app and system-bar icons follow it.
5. Select each of the eight languages and check the labels, dialog and text wrapping. Try Follow device language. With a supported device locale, check that the app follows it. With no supported device locale in the device’s language list, check English fallback.
6. Choose Dark and Haitian Creole, fully close the app and reopen it. Confirm both remain selected. Change one setting and verify the other persists. Restore your preferred settings.

The owner confirmed phone installation, visual review and on-device persistence passed and accepted the work under D131. Automated instrumentation execution remains unverified. Native API connectivity remains outside this group.
