# Android Foundation Setup

P3-T013 adopts the owner-created Android Studio Empty Activity at `apps/android`. The owner confirmed Gradle sync and a physical-phone launch of the original Hello Android screen. Modified APKs require their own installation and launch evidence.

The project has one Kotlin DSL Gradle build, one `:app` module and the existing version catalog and wrapper. The namespace is `com.ibeseech.app`. MainActivity owns Android lifecycle and edge-to-edge setup. The separate Compose function renders the app name from resources and respects system insets. The generated Material 3 theme is temporary.

The SDK baseline is minimum API 29, compile and target API 36. The Gradle distribution is 9.6.0, AGP is 9.5.3, Kotlin and the Compose compiler plugin are 2.2.10, and the Compose BOM is 2026.02.01. The generated Core KTX 1.19.1 requires compile SDK 37. Core KTX 1.18.0 and Lifecycle 2.10.0 build against API 36, and the BOM resolves Material 3 1.4.0. The checked-in distribution SHA matches Gradle's published 9.6.0 binary checksum. The existing bootstrap JAR matches Gradle's published 9.1.0 checksum and launches the pinned 9.6.0 distribution. [Gradle checksums](https://gradle.org/release-checksums/) · [AGP compatibility](https://developer.android.com/build/releases/agp-9-5-0-release-notes)

Use the existing JetBrains Runtime 21 for Gradle and the existing Android SDK. Android Studio itself reports JBR 25. The build uses the runtime selected by `gradle/gradle-daemon-jvm.properties`. Host-specific SDK paths stay in ignored local configuration. Android Lint and ktlint 1.8.0 cover the foundation. Detekt stays deferred.

The launcher is the only intentionally exported main component. The original foundation requested no permissions. P3-T018 adds INTERNET for the approved Development health calls. P3-T019 adds ACCESS_NETWORK_STATE to distinguish offline failures and restricts the inherited Development tooling activities to internal launches. AndroidX merges an application-scoped signature permission for non-exported receivers. The source manifest disables automatic backup and cleartext, and excludes app data from Android data extraction. Release variants are disabled. Gradle caches, IDE state, signing material, Android artifacts and `local.properties` stay out of Git. [Task evidence](Tasks/Completed/P3-T013.md).

D148 aligns the wrapper JAR with the approved Gradle 9.6.0 distribution and retains build configuration, variants and signing. [Wrapper evidence](P3_FOUNDATION_SECURITY_HARDENING.md#implementation).
