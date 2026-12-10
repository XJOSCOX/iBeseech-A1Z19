# Android Architecture

D360 makes premium experience and measured performance a permanent standard. Keep native Android and Compose responsive with centralized design tokens, typography, spacing, icons and reusable components. Provide immediate safe local feedback while keeping server confirmation authoritative. Use smooth gesture-driven motion, meaningful microinteractions and accessibility equivalents. Preserve navigation and progress across lifecycle changes, and cancel obsolete work. Bound caches, predictive preparation, networking and retries by session, authorization and resource cost. Preserve D323, D342, production-grade privacy, security and data integrity. Require representative release-build benchmarking before performance claims or infrastructure scaling. [UXP plan](UXP_PERFORMANCE_PLAN.md)

P3-T001 confirms Android Studio Rabbit 2 2026.2.2 Patch 3, platform API 36 and Build Tools 36.0.0, SDK ADB and usable WHPX. D101 approves minimum API 29, initial compile/target API 36 and existing JBR 21 as the preferred Gradle build runtime. Android Lint and ktlint are the approved temporary alternative, subject to successful integration validation. Detekt is deferred until stable compatibility is demonstrated. [Local Development Toolchain](LOCAL_DEVELOPMENT_TOOLCHAIN.md) retains the AGP 9.3.1/Gradle 9.5.0/Kotlin 2.4.21 candidate and pending sync, build and device evidence.

D092 adds [Android coding standards](ANDROID_CODING_STANDARDS.md) and [centralized design tokens](DESIGN_TOKEN_SPECIFICATION.md). The proposed Kotlin and Gradle intersection, including analysis tooling, remains subject to local compatibility evidence.

Native Android first and independently releasable. Preserve Discover, Likes, Events, Chats and Profile. Present legal-first authentication and onboarding before the eligible member destinations. Use separate navigation graphs for sign-in, onboarding, eligible dating and protected account/safety paths. Deep links are untrusted and re-check session, consent and current eligibility. Material 3 components use independent iBeseech design tokens and scalable system fonts. Final identity remains pending.

| Layer | Responsibilities and compatibility |
|---|---|
| App and features | Single app shell with feature boundaries auth/onboarding, discovery/likes, events, chats, profile and safety. MVVM and unidirectional state via immutable StateFlow, Coroutines and lifecycle-aware collection. Hilt dependency graph, Navigation Compose owner routes, provider-independent repositories and deterministic reducers where needed. |
| Networking | Retrofit/OkHttp for typed REST and authenticated WebSockets, environment-bound origin, serialized refresh and observable reconnect. Resume by authorized cursor or snapshot. Limit retry and avoid navigation exposing hidden data. Use FCM as background nudge and WorkManager for deferrable sync. |
| Persistence | Room for bounded versioned display cache, separated per account/environment. DataStore for preferences only. Encrypt local credentials with Android Keystore-backed protection and exclude from backups. Clear or invalidate wiped/revoked account cache. Keep restricted media and verification evidence out of reusable cache. |
| Media and location | Coil for authorized images and CameraX for capture. Short-lived access, clean cached protected attachments on revocation. Foreground location only with approximate and manual fallback. No background tracking permissions. |
| Rendering/locales | Light, dark and system theme. Support scalable text and accessible typography, icon labels, responsive layouts, purposeful motion and reduce-motion behavior, accessible targets, screen readers, keyboard semantics and independent design assets. Eight languages: en, fr, ht, es, pt, de, it and nl. Test expansion, pluralization, time zones and formatting. Final logo, slogan, colors, typography and assets need explicit owner approval. Prepare token, component, layout and accessibility deliverables for review. |

Android 10/API 29 is the approved minimum. AGP 9.5 documentation identifies compatible build tooling and API support. AGP 9.5’s release notes list Gradle 9.6.0 and JDK 17, with API 37 tooling support. Evaluate Kotlin 2.4.21 and its paired Compose plugin first. The published Compose BOM example is 2026.09.00. AndroidX source entries include Room 2.8.5, Navigation 2.10.2, WorkManager 2.12.0 and DataStore 1.3.0. Coil documents 3.6.3, and Firebase release notes include FCM 26.0.2. These are dated references, not a combined tested dependency set. Use stable AndroidX and Compose BOM plus compatible Material 3, Hilt, Coroutines, StateFlow, Navigation Compose, Room, DataStore, Retrofit, OkHttp, Coil, WorkManager, CameraX, location SDK and Firebase BOM. Room code generation and Hilt need agreed compiler/KSP integration and min-SDK checks. Independently check Retrofit/OkHttp TLS on API 29, Coil/Compose artifacts, emulator and physical devices, permission behavior, Room upgrades and library manifests. The reviewed Google Play distribution guidance requires API 36 or higher for general phone new apps/updates from 2026-08-31. Recheck at distribution independently of the approved minimum SDK. No pinned dependency set or binary has been built. [AndroidX release index](https://developer.android.com/jetpack/androidx/versions/stable-channel) · [Compose setup](https://developer.android.com/develop/ui/compose/setup-compose-dependencies-and-compiler) · [Play target policy](https://developer.android.com/google/play/requirements/target-sdk).

## Environment build variants

D132 supersedes the previous Android variant matrix. Backend environments remain independent of the Android app build matrix.

| Variant | Environment and build boundary |
|---|---|
| `developmentDebug` | iBeseech Dev, `com.ibeseech.app.dev`, fixed HTTPS origin `https://api-dev.ibeseech.com`. Allowed for authorized phones and emulators. Showcase and diagnostics stay in the Development source set. |
| Future `productionRelease` | iBeseech, `com.ibeseech.app`, reserved HTTPS origin `https://api.ibeseech.com`. Disabled until separately approved. No Development showcase or diagnostics. |

Automated Android network tests use isolated fixtures. Android has no Local or Staging variant. Local backend work and future isolated backend release testing continue.

Inject the API base URL and any separately authorized WebSocket endpoint through one validated build-variant configuration outside feature code. The Render hostname is an operator troubleshooting fallback. Keep it out of automatic client fallback. Reserve `api.ibeseech.com` for future Production. Reject wrong-environment hosts and insecure remote transports, including unsafe fallback or redirects. Separate test/production OAuth audiences, application data and installation identity where applicable. Do not embed backend secrets or production credentials in development builds. Demonstrate that development builds cannot reach or authorize Production operations. Build the APK only for the reviewed applicable deploy, record build version and matching backend SHA, and provide its location and installation/update instructions in task evidence. [Android build variants](https://developer.android.com/build/build-variants) · [Development infrastructure](INFRASTRUCTURE_ARCHITECTURE.md#restricted-hosted-development).

P3-T013 adopts the existing single-module Android launcher, separates the Activity from the neutral Compose surface, and applies the API 29/36/36 baseline. [Foundation setup](ANDROID_FOUNDATION_SETUP.md).

P3-T014 documented the original two debug variants. D132 removes Local Android and retains the validated configuration boundary for Development. [Implemented variant configuration](ANDROID_ENVIRONMENT_CONFIGURATION.md).

The D130 Android group supplies a provisional Material 3 system, app-local display preferences and eight packaged locales. [Design system](ANDROID_DESIGN_SYSTEM.md) · [Theme management](ANDROID_THEME_MANAGEMENT.md) · [Localization](ANDROID_LOCALIZATION.md).

P3-T018 implements the fixed-origin typed health client and a Development connectivity showcase. [Android networking](ANDROID_NETWORKING.md).

P3-T019 validates backend HTTP error envelopes and uses the Android string catalog for safe errors. [Error handling](ANDROID_ERROR_HANDLING.md).

P3-T020 supplies a Development-only Navigation Compose shell. Verify future session and eligibility gates before any Production member graph can exist. [Android navigation](ANDROID_NAVIGATION.md).

See the [device integration matrix](ANDROID_DEVICE_INTEGRATION_TESTING.md) for emulator results and the remaining physical-phone checks.

D137–D138 add a Development-only typed legal entry graph and installation welcome preference. The P4 authenticated graph and enforceable acceptance remain separate. [Android entry](ANDROID_ENTRY_EXPERIENCE.md).
