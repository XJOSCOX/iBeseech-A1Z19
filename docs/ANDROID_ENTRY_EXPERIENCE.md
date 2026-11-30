# Android Entry Experience

D137 inserts P3-T021A before the Founder Center foundation. D138 makes Welcome a one-time installation-level introduction. The entry graph, policy viewer and existing dashboard remain in the Development source set and the same Android application module. The Development app ID, debug signing, canonical HTTPS origin and disabled backup controls are retained.

| State or action | Development behavior |
|---|---|
| First launch or completion cleared | Welcome opens with the age notice, language selector, all three drafts and two unchecked controls. Terms agreement and Privacy acknowledgment plus three verified policies enable Continue. Cookies are informational. |
| Continue | Writes only the app-private `development_welcome_completed` Boolean in the existing Preferences DataStore. Login replaces Welcome. |
| Fresh launch after completion | Opens Login. Activity or Android saved-task recreation can restore the current preview route. No route creates a session. |
| Read policy | Welcome and Login open the shared viewer by typed policy ID. Back returns to the previous route with its in-progress selections intact. |
| Open Development preview | A separate action in Login settings opens the existing dashboard at Discover. Tabs retain their individual stacks. Native Back at the Discover root returns to Login. |
| Development tools reset | Removes only the welcome Boolean and clears the entry stack to Welcome. Language and appearance preferences remain independently persisted. |
| Ordinary draft updates | Draft versions and byte integrity are tracked in packaging. Updates do not replay Welcome or create a legal consent record. |
| App update or restart | Completion remains installed app data. Uninstall or clearing app data removes the store. The protected backup and extraction configuration remains unchanged. |

Login displays the localized notice, “By continuing, you agree to our Terms of Service and acknowledge our Privacy Policy and Cookie Policy.” The three policy names are inline links in the Login notice and open the shared viewer. Welcome keeps its own full-width, tappable policy rows, each with a trailing chevron. This acknowledgment does not grant general processing permission or optional cookie consent. [Legal integration](LEGAL_DOCUMENT_INTEGRATION.md).

The method buttons use “Continue with…” for email, Facebook, Google and phone number, so the same wording covers future registration and sign-in. Only Email opens a flow. Its separate page explains email verification, shows a single email field, and enables the bottom Next button for a valid address format. Next opens the six-digit code page. Both steps use a pinned, direction-aware Back arrow with a localized accessibility label. The toolbar uses the shared Kotlin icon-button component, theme and spacing tokens. Both steps also support Android Back. Facebook, Google and phone are disabled by default and can be hidden independently in a Development build. The separate **Need help?** action opens a placeholder for account recovery and code help. Input is temporary and the preview sends no codes, verifies no credentials and creates no sessions. [Google brand icon](https://developers.google.com/static/identity/images/g-logo.png) · [Facebook site icon](https://www.facebook.com/favicon.ico).

## Entry UI refresh

The Development Welcome and Login screens take layout cues from Ayinou. They use a 24dp cross-grid tinted with the existing iBeseech primary color, centered DM Serif Text headings, Nunito body and control text, compact form spacing and a persistent top toolbar. The language dropdown keeps all eight locales and the appearance control uses the existing Light, Dark and System preference. The entry toolbar has a 52dp minimum height and uses 48dp touch targets. The app name sits at the start, and the outlined language badge and appearance button sit at the end. The entry body adapts to the available width and caps the shared frame on wider screens. Extra space around the sign-in heading shrinks when content needs room, and the body scrolls beneath the pinned toolbar. Narrow screens, short viewports, and enlarged text use compact spacing. The headline uses semibold Cormorant Garamond Italic, with balanced line wrapping for the headline and introduction. Fields and primary actions retain 4dp corners. The legal reader uses matching typography on a solid reading surface. The Login heading reads “Your next chapter starts here.” Its introduction reads “New connections. Meaningful moments. Endless possibilities.” The fonts are bundled with their SIL Open Font License notices. [DM Serif Text](https://github.com/google/fonts/tree/main/ofl/dmseriftext) · [Nunito](https://github.com/google/fonts/tree/main/ofl/nunito) · [Cormorant Garamond](https://github.com/google/fonts/tree/main/ofl/cormorantgaramond).

The shared Kotlin page frame gives the header, form, footer, policy content and dashboard the same responsive left and right margins. The app name, language badge and appearance icon are vertically centered, and the Back arrow uses the same starting edge and header height. The language badge and appearance icon are about 14dp apart. Press, hover and focus feedback stays within the visible shape of the language, appearance and Back controls. Each retains its 48dp touch target. The policy reader scrolls behind the Android status bar. A translucent surface keeps the native icons readable while the Back arrow stays below the system inset. With no manual display preference, the app follows the phone’s light or dark theme and uses its first supported preferred language, with English as the fallback. The language and appearance controls can override either setting independently. [Localization](ANDROID_LOCALIZATION.md) · [Appearance](ANDROID_THEME_MANAGEMENT.md).

## Unavailable method display

These controls describe the existing Android build. D172 supersedes them for T004 functional authentication and requires removing redundant preview presentation inputs during that separately authorized task.

Each Android Development build accepts `disabled` to show an inactive button or `hidden` to omit it. All three default to `disabled`. An explicit Gradle property takes precedence over its matching process environment variable. Invalid values fail the build.

| Method | Gradle property | Process environment variable |
|---|---|---|
| Facebook | `ibeseech.preview.auth.facebook` | `IBESEECH_PREVIEW_AUTH_FACEBOOK` |
| Google | `ibeseech.preview.auth.google` | `IBESEECH_PREVIEW_AUTH_GOOGLE` |
| Phone number | `ibeseech.preview.auth.phone` | `IBESEECH_PREVIEW_AUTH_PHONE` |

From `apps/android`, run `.\gradlew.bat :app:assembleDevelopmentDebug "-Pibeseech.preview.auth.facebook=hidden"` to hide just Facebook, then install the resulting APK. These settings control Development UI display only. Provider and server availability require separate P4 authorization.

## Future P4 routing

Apply the [T003A Android handoff](P4_CONFIGURABLE_REGISTRATION_AND_DURABLE_SESSIONS.md#android-handoff). Use safe effective booleans to show implemented and authorized methods only. Missing or unverified configuration hides the functional actions. Use explicit sign-in or registration choice within common email continuation to prevent membership disclosure.

When the introduction is incomplete, open Welcome. Once completed, open Login if there is no valid session. Show a neutral loading state while restoring a session. A valid eligible session can route to the appropriate authenticated destination after onboarding, phone confirmation, verification, account restrictions and other access checks. If refresh fails after expiry or the user signs out, route to Login and preserve the installation welcome flag. Mandatory policy changes may require a dedicated agreement screen backed by enforceable server records. D157 sequences restricted Development password, then separately authorized Google, with verified email OTP deferred to a mandatory pre-Production milestone. Production remains passwordless.

Continue with email will enter the approved email/password flow during initial Development. The same entry will support the future verified OTP flow. Preserve the existing code preview without sending OTP requests. Keep Continue with Google, Continue with Facebook and Continue with phone number, the Welcome and legal viewer, approved styling and branding, launcher icons, splash screen, appearance preferences and all eight interface languages. Facebook and phone remain preview-only for P4. The implemented server availability flags remain off by default. The proposed `AUTH_PASSWORD_SIGNIN_AVAILABLE` and `AUTH_OTP_SIGNIN_AVAILABLE` controls require separate P4 authorization and server and provider enforcement. The preview has no dependency on live environment flags. [Owner decisions](OUTSTANDING_DECISION_REGISTER.md) · [Configuration](ENVIRONMENT_CONFIGURATION_SPECIFICATION.md).

## Validation on 2026-11-29

| Check | Result |
|---|---|
| Android build and JVM | `gradlew.bat :app:assembleDevelopmentDebug :app:testDevelopmentDebugUnitTest :app:lintDevelopmentDebug :app:assembleDevelopmentDebugAndroidTest ktlintCheck --console=plain` exited 0. 62 JVM tests passed, including all 56 prior cases plus six legal parser, integrity and preference cases. Compose previews and both APKs compiled. |
| Instrumentation | On the authorized API 36 emulator, both APK updates exited 0. `adb shell am instrument -w -r com.ibeseech.app.dev.test/androidx.test.runner.AndroidJUnitRunner` returned exit 0. 17 cases passed, with zero failures or skips. All 12 prior cases were retained and five were added. |
| Launch and update | An SDK-driven check observed Welcome, completed the two controls, opened the dashboard preview, and confirmed a fresh app launch reopened Login. An in-place update from the preceding P3-T021A build to the final APK preserved completion and opened Login. The Development reset then restored Welcome on the emulator without clearing app data. |
| Legal packaging | `:app:generateDevelopmentPolicyAssets` and `:app:checkDevelopmentDebugAarMetadata` exited 0. APK ZIP inspection matched all three source hashes and the index. The internal guide was absent. |
| Localization and Lint | 123 resource keys across eight locales, with key and placeholder parity. The qualifier-specific policy documents are English only. Lint returned zero errors and the same 15 target, SDK and dependency advisories. A new enum preservation finding was corrected with a route keep annotation. ktlint passed. |
| Backend, security and repository | `npm.cmd test` exited 0 with 66 passing regressions. Signature, merged manifest, HTTPS origin, variant tasks, credential-pattern and source-to-APK checks passed. No authentication client, session keys, consent backend or new permissions were added. |

## Development APK and owner review

The APK is `apps/android/app/build/outputs/apk/development/debug/app-development-debug.apk`.

| Size in bytes | SHA-256 |
|---:|---|
| 35201719 | `921681f93f11fa30d1d5cc2c74026400c20f67ac198bfe307af785fdcf193704` |

1. Open the existing `apps/android` project in Android Studio, sync with JBR 21, select `developmentDebug` and run it to update **iBeseech Dev** in place.
2. On Welcome, open each policy. Check headings and paragraphs, scroll the Cookie Policy table horizontally, and return without scrolling to the end. Verify an English draft is labeled when using a different app language.
3. Confirm Continue is disabled with zero or one selection. Select both controls and verify Login opens. Tap the three policy names inside the notice. Confirm the other three login methods are disabled, choose email, enter a sample address and tap Next. Check the six-digit field, Back button and the **Need help?** placeholder. Check the left and right margins.
4. Use the language code and appearance icon in the top toolbar. From Login settings, choose **Open Development preview**. Verify all five tabs, Back, and the existing tools and connectivity controls. Verify appearance and language stay independent. Try the viewer in Light and Dark.
5. Fully close and relaunch. Verify Login opens. From the dashboard, open Development tools and choose **Reset welcome preview**. Verify Welcome returns with both controls unchecked and with your previous appearance and language choices retained.

ChatGPT completed the repository documentation review and the owner recorded visual review and explicit acceptance under D139. Qualified legal and linguistic review and final branding remain pending. P4 owns actual authentication, eligibility, enforceable acceptance and policy renewal.

The UI refresh rebuilt the Development and instrumentation APKs, passed all 62 JVM tests, and passed all 18 instrumentation tests on the authorized API 36 emulator, including the new toolbar test. Lint reported zero errors and 15 version advisories. ktlint and packaged policy byte comparisons passed.

## Planned method presentation

Retain the existing Android `IBESEECH_PREVIEW_AUTH_FACEBOOK`, `IBESEECH_PREVIEW_AUTH_GOOGLE` and `IBESEECH_PREVIEW_AUTH_PHONE` controls and their hidden and disabled options. Plan independent presentation for every method, including email, with enabled and visible, disabled and visible, or hidden states. A future server-controlled presentation response can permit ordinary presentation changes without an Android rebuild. A presentation override cannot enable an unavailable or unauthorized method. Provider and backend enforcement remain mandatory for visible, disabled and hidden methods. [Intended environment states](ENVIRONMENT_CONFIGURATION_SPECIFICATION.md#d157--intended-development-authentication-states).
