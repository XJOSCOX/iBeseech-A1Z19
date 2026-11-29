# Android Theme Management

System is the default. The theme follows the device configuration in System mode and honors explicit Light or Dark. One centralized Material 3 palette and typography apply across the app and system-bar icon appearance follows the same selection. The app uses edge-to-edge layout with Scaffold and keyboard insets. Dynamic colors are disabled. [Android design system](ANDROID_DESIGN_SYSTEM.md).

Preferences DataStore 1.2.1 persists the non-sensitive `appearance` value in the app-private `foundation_display` store. Lifecycle Runtime Compose 2.10.0 observes the data only while the UI lifecycle is active. The first Compose screen waits for the async initial read, avoiding a switch from a guessed Compose palette. The system launch window still appears before the Compose content. Missing or invalid values and I/O read failures select System. A corrupt file is replaced with empty preferences. A failed write keeps the last observed selection and displays a retry message in the app. The preview selector exists only in Development. [DataStore guidance](https://developer.android.com/topic/libraries/architecture/datastore).

## Validation

Both debug variants built with Gradle exit 0, with nine JVM cases per variant and no failures. Three new JVM cases per variant cover System following the device parameter, explicit overrides, missing and invalid values, and disk-backed storage recreation. Both instrumentation APKs and the showcase preview compiled. ktlint passed. Both pinned additions resolved for API 29. Android Lint reported zero errors and eight warnings per variant. On top of the six earlier warnings, Lint reported version advisories for DataStore 1.2.1 and Lifecycle Runtime Compose 2.10.0. The tested pins remain in place.

On-device system-bar contrast, appearance restoration after the app process closes, live device configuration changes and owner acceptance are pending.
