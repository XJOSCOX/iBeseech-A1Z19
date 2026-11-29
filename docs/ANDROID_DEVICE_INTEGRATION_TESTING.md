# Android Device Integration Testing

P3-T021 validates the D135 Development navigation foundation. P3-T020 passed prerequisite validation at [e0fdc7485282366c1c0f39875082fe09777fd612](https://github.com/XJOSCOX/iBeseech-A1Z19/commit/e0fdc7485282366c1c0f39875082fe09777fd612). Earlier phone acceptance applies to the earlier networking revision.

## Execution evidence on 2026-11-29

| Evidence | Actual result |
|---|---|
| Development and test APK compilation | From `apps/android`, `gradlew.bat :app:assembleDevelopmentDebug :app:testDevelopmentDebugUnitTest :app:lintDevelopmentDebug :app:assembleDevelopmentDebugAndroidTest ktlintCheck --console=plain` exited 0. The APKs and Compose preview definitions compiled. |
| Android JVM | Fresh `gradlew.bat :app:testDevelopmentDebugUnitTest --rerun --console=plain` exited 0. 56 unique cases passed, including all 53 prior cases and three new route-metadata tests. Networking fixtures, error mappings, appearance and locale persistence regressions ran. |
| Device inventory | `adb devices` exited 0. ADB reported one connected emulator and zero physical phones. The owner explicitly authorized this emulator. It reported Android API 36. Device identifiers were omitted. |
| Instrumentation | `adb` installed the Development APK with `install -r` and the test APK with `install -r -t`, both exit 0. `adb shell am instrument -w -r com.ibeseech.app.dev.test/androidx.test.runner.AndroidJUnitRunner` returned exit 0 and `OK (12 tests)`. 12 executed, 12 passed, 0 failed, 0 skipped. No app was uninstalled and no app data was cleared. |
| Native emulator smoke | One **Check connection** action in the installed Development tools completed with Service ready, `GET /health/ready` HTTP 200 and a valid request correlation identifier. No request ID was recorded. |
| Emulator lifecycle | Scoped SDK cold launch reported `Status: ok` and `COLD`. Returning after Home reported `Status: ok` without a classified launch state. After the background iBeseech process was terminated, relaunch restored the Development tools route. The instrumented background/resume, Activity recreation and saved-state cases passed. |
| Android Lint and ktlint | Zero Lint errors and 15 advisories. The original 14 remain and one optional Navigation Compose version notice was added. ktlint passed. The Compose modifier ordering issue found while building T020 was corrected. |
| Dependency and variant checks | `gradlew.bat :app:tasks --all :app:dependencyInsight --configuration developmentDebugRuntimeClasspath --dependency androidx.navigation:navigation-compose --console=plain` exited 0. Navigation Compose 2.9.8 resolved. Only the Development debug application assembly is enabled. |
| Localized resources | XML validation matched the same 101 keys in all eight supported languages, including 13 new navigation entries and all existing placeholders. Packaged locale tables were present. Qualified linguistic verification remains pending. |
| Backend regression | `npm.cmd test` exited 0. 66 tests passed: 20 configuration, 8 database and 38 API. |
| Host-side HTTPS | One read-only GET per approved endpoint on the canonical Development origin. All returned 200, expected statuses (`alive`, `alive`, `ready`) and valid request correlation. The Windows HTTPS client accepted the certificate chain and redirects were disabled. |
| APK and static security | Verified debug signature, app ID `com.ibeseech.app.dev`, SDK 29/36/36, fixed Development HTTPS origin, protected extraction and disabled backups. Source and package inspection found no Local cleartext exception, trust override, fallback origin, public deep link, backend secret pattern or packaged test server. INTERNET and ACCESS_NETWORK_STATE were the only platform permissions requested. The launcher is the only exported Activity. The AndroidX profile installer receiver remains permission-protected. |
| Stability and ownership | Reviewed entry-scoped Dev tools ViewModel, lifecycle-aware collection, cancellation, single-flight probes, bounded manual retries and typed NavHost save/restore. Networking fixture tests exercised cancellation and concurrent calls without using the host. This is scoped evidence, with no performance or memory certification. |
| Git and docs | Internal links and anchors, task statuses, decision IDs, protected governance records, staged credential patterns and ignored APK paths checked locally. |

## Repeatable device checks

| Area | Procedure and expected behavior | Evidence needed for this revision |
|---|---|---|
| Installation and lifecycle | Update the existing iBeseech Dev installation. Cold launch to Discover. Background and resume from another tab and from Development tools. Rotate and test activity recreation. Relaunch after process loss with saved state where supported. | Passed on the emulator for update, cold launch, background/resume, Activity recreation and process-loss route restoration. Physical phone rotation and restart still need owner review. |
| Navigation | Select Discover, Likes, Events, Chats and Profile in order, then switch rapidly and reselect an active tab. Use Android Back at a non-Discover tab root. Open tools and return to the same tab. | Tab selection, Back, tools return and recreation passed on the emulator. Isolated test destinations passed independent nested-stack save/restore. Physical phone review remains pending. |
| Appearance and locale | Test Light, Dark and System, all eight languages, Follow device language, English fallback on an unsupported device locale, and a larger font on a small screen. Reopen the app and confirm the two choices persist independently. | The emulator passed localized error rendering and navigation under Dark mode, Haitian Creole and larger text. Physical phone preferences, device-language fallback and narrow-screen review remain pending. The owner controls the phone settings. |
| Network | On Wi-Fi, run **Check connection** from Development tools and verify the canonical origin, reachability, liveness, readiness and safe request ID. Repeat on mobile data with Wi-Fi off. Disable both, check the localized offline error, restore connectivity and use **Retry**. Leave tools while a check is active and reopen it to verify the previous request is no longer shown. | One native emulator connectivity check passed. Wi-Fi and mobile-data switching, deliberate disconnection and recovery still need physical phone review. Host HTTPS and local failure, cancellation and concurrency fixtures are separate evidence. |
| Security | Inspect the merged manifest, installed app identity and packaged resources. Ensure no public navigation intent or unauthorized environment is available. | APK checks passed on the host. Verify the installed update matches the Development APK. |

## Development APK and owner instructions

APK relative to the repository root: `apps/android/app/build/outputs/apk/development/debug/app-development-debug.apk`.

| Bytes | SHA-256 |
|---:|---|
| 34359688 | `5d1e7a05b3f42f0c443444f20251fc47c0592794bb680228de83712e6789a61e` |

1. In Android Studio open the existing `apps/android` project, confirm JBR 21, and use **File → Sync Project with Gradle Files**.
2. Select `developmentDebug` for `:app` in **Build Variants**. Select your authorized phone and click **Run**. Update the existing **iBeseech Dev** app in place.
3. Verify that Discover opens first. Switch repeatedly through Discover, Likes, Events, Chats and Profile. Reselect a tab and use Android Back from a different tab to return to Discover.
4. From a tab other than Discover, open **Development tools**. Try representative languages and Light, Dark and System. Return and confirm the same tab is selected. Reopen tools and check **API connectivity** on Wi-Fi and mobile data. Try offline and recovery as described in the matrix.
5. Background and resume, rotate, then close and relaunch. Verify the expected navigation behavior, saved preferences and representative localized labels at a larger text size.

For explicit SDK-driven test execution, use a terminal in `apps/android`, allow USB debugging only on the intended phone, and select that device locally. The following commands use the same debug signing configuration and preserve app data.

```powershell
$adb = Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe'
& $adb devices
$target = '<authorized device ID from your local device list>'
& $adb -s $target install -r 'app/build/outputs/apk/development/debug/app-development-debug.apk'
& $adb -s $target install -r -t 'app/build/outputs/apk/androidTest/development/debug/app-development-debug-androidTest.apk'
& $adb -s $target shell am instrument -w -r 'com.ibeseech.app.dev.test/androidx.test.runner.AndroidJUnitRunner'
```

Stop if either install fails. Keep device identifiers out of shared evidence. Record device type and API level, exit code, executed/passed/failed/skipped counts and sanitized failures. The owner accepted the recorded evidence under D136. Physical phone results for this revision, qualified linguistic review and final branding approval remain pending.
