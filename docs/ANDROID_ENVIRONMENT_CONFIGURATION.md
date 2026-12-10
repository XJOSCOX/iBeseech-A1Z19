# Android Environment Configuration

D132 establishes exactly two Android application environments. The namespace is `com.ibeseech.app`. The existing `:app` module and default Development debug signing are retained. App identity, version and fixed API origin are projected through `core/config/AppConfiguration.kt`.

| Environment | Build | Application label | Application ID | HTTPS API origin |
|---|---|---|---|---|
| Development | `developmentDebug` enabled | iBeseech Dev | `com.ibeseech.app.dev` | `https://api-dev.ibeseech.com` |
| Production | Future `productionRelease`, disabled | iBeseech | `com.ibeseech.app` | `https://api.ibeseech.com` reserved |

Development may show diagnostics and the showcase. Any authorized future Production build must exclude both. Android has no Local or Staging variant. Emulators use Development, while automated networking tests use isolated fixtures. Backend environment definitions, local backend work and future isolated backend release checks remain in force. The application has no cleartext exception or automatic fallback to the Render hostname. Private configuration and credentials stay server-side.

## Build and manual launch

From `apps/android` using JBR 21 and the existing SDK, run `.\gradlew.bat :app:assembleDevelopmentDebug`. In Android Studio sync the existing project, select `developmentDebug` for `:app` and run it on the authorized phone. The app ID and debug signing path remain compatible with the owner's existing Development installation. Appearance and locale are app data independent of the API environment.

Development APKs include their Git revision in Android **Settings → Apps → iBeseech Dev → App info** and the existing in-app version text. The version name uses `1-dev-<git-revision>`, with `-modified` if the APK was built with local Android or bundled legal-source changes. An archive without Git metadata uses `1-dev-unknown`. This identifies the installed Android artifact independently of the hosted backend build. The Android version code, app ID, signing and API origin stay the same.

## Historical P3-T014 validation

D132 supersedes the Local variant described in the [accepted P3-T014 record](Tasks/Completed/P3-T014.md). The original two APKs and Local cleartext exception were valid evidence for that task. Both variant-specific executions from later tasks remain historical evidence. The shared tests were retained and now run once against Development.

## D132 validation

The Development APK, JVM suite, instrumentation APK, Android Lint and ktlint completed with Gradle exit 0. All 13 unique shared JVM cases ran once and passed. No Local-only test method was removed. The identity test dropped its Local branch and the environment tests now reject retired and unavailable variants. The historical 26 executions counted the same 13 cases on two variants. Lint returned zero errors and eight advisories.

The Gradle task list exposed only Development debug for application assembly. APK inspection confirmed the Development label and ID, API 29/36/36, disabled cleartext and absence of a Local network security exception. Instrumentation compiled and was not run.

D134 confirms the owner updated the existing Development installation and verified the fixed-origin connectivity showcase on the physical phone. See [T019 final acceptance](Tasks/Completed/P3-T019.md#final-acceptance).
