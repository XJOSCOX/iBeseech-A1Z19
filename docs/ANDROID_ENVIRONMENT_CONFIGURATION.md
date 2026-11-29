# Android Environment Configuration

P3-T014 provides two debug variants in the existing `:app` module. The Kotlin namespace remains `com.ibeseech.app`. Build-variant configuration generates the API origin, environment and version metadata. The app reads those values through `core/config/AppConfiguration.kt`.

| Environment | Variant | Application ID | API origin |
|---|---|---|---|
| Local | `localDebug` | `com.ibeseech.app.local` | Explicit `ibeseech.localApiBaseUrl` Gradle property |
| Development | `developmentDebug` | `com.ibeseech.app.dev` | `https://api-dev.ibeseech.com` |
| Staging | Deferred | Reserved | Deferred |
| Production | Deferred | `com.ibeseech.app` reserved | `https://api.ibeseech.com` reserved |

The Development hostname is fixed in the flavor configuration. The Render hostname remains available for manual troubleshooting from outside the app. Variant resources label the builds **iBeseech Local** and **iBeseech Dev**. Both carry version name 1.0 and version code 1. No release build is enabled.

Local accepts an explicit origin and port. HTTP is scoped to the standard Android emulator host address `10.0.2.2`. HTTPS accepts a private IPv4 origin or explicit loopback address with ordinary certificate and hostname trust. URI credentials, query, fragments and extra paths are rejected. Public hosts, including Development and the reserved Production hostname, cannot be supplied as Local configuration. On a physical phone, loopback refers to the phone itself. Use the Development variant for the owner's physical launch check.

The default manifest disables cleartext, and only the Local source set adds a narrow network security exception for `10.0.2.2`. Development uses the platform trust behavior and HTTPS. The app has no Internet permission or HTTP client at this stage. Networking integration remains assigned to P3-T018. Private backend configuration and provider credentials are outside the Android build.

## Build and manual launch

From `apps/android` in PowerShell, with the existing SDK and JBR 21 configured:

```powershell
.\gradlew.bat :app:assembleDevelopmentDebug
.\gradlew.bat "-Pibeseech.localApiBaseUrl=http://10.0.2.2:3100" :app:assembleLocalDebug
```

The Development build does not need a Local property. In Android Studio, open the existing `apps/android` project, sync Gradle using JBR 21, open **Build Variants**, and select `developmentDebug` for `:app`. Select the authorized physical device and run the app. Verify **iBeseech Dev** and **Version 1.0 (1)**. The distinct ID lets the reference installation remain installed. The owner confirmed physical installation and launch under D128. [P3-T014 task record](Tasks/Completed/P3-T014.md)

## Verified APKs — 2026-11-29

| Variant | Path from repository root | Size in bytes | SHA-256 |
|---|---|---:|---|
| `developmentDebug` | `apps/android/app/build/outputs/apk/development/debug/app-development-debug.apk` | 29927655 | `c4e573e35f8238b82942025dfe98f51bb646f2df296ae37577063bb31aa41ea0` |
| `localDebug` | `apps/android/app/build/outputs/apk/local/debug/app-local-debug.apk` | 29928198 | `6d66bb1f8d320ba1937dbfe00fa82d79595207bab76aa469da8b327909681954` |

AAPT and packaged-code inspection confirmed the respective application IDs, labels, version 1.0 (1), min/compile/target SDK 29/36/36, debug behavior and generated origins. The Local cleartext exception appears only in the Local manifest and resources. Verified APK contents contain their assigned origins and exclude private backend files, recognized credential patterns, the other variant's origin and both reserved and fallback hosts. APKs are local build artifacts excluded from Git.

The Development-only showcase uses centralized display preferences. The API base URL and security policy remain properties of the app variant. Selecting an appearance or locale does not change the environment. [Android localization and manual validation](ANDROID_LOCALIZATION.md#owner-phone-review).
