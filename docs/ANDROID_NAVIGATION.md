# Android Navigation

D135 authorizes a Development-only preview of the D046 order. The existing single Android module pins Navigation Compose 2.9.8 in the version catalog and uses the existing Kotlin serialization 2.2.10 compiler plugin. The Compose dependency is scoped to Development. The Android AAR metadata check passed on the approved API 29/36/36 baseline. Navigation 2.10.2 appears as an optional version advisory. [Navigation release notes](https://developer.android.com/jetpack/androidx/releases/navigation).

| Order | Tab graph | Start destination |
|---:|---|---|
| 1 | DiscoverTab | DiscoverHome |
| 2 | LikesTab | LikesHome |
| 3 | EventsTab | EventsHome |
| 4 | ChatsTab | ChatsHome |
| 5 | ProfileTab | ProfileHome |

`src/development/java/com/ibeseech/app/navigation/` owns serialized routes and IDs, tab metadata, switching rules and the Material 3 shell. `feature/preview/` renders non-interactive placeholders with provisional icons, localized titles, descriptions and availability notices. The Material 3 bar exposes selected state, uses standard touch targets, and switches to scrollable labels at narrow widths or larger font scales. The existing app shell supplies system insets and display preferences. All five icon assets and all 13 new text keys are Development-specific. Eight-language key and placeholder parity passed. Translations remain provisional.

## Authenticated member navigation

D362 approves the floating, icon-only bottom bar for the existing Development member shell. The visible order remains Discover, Events, Likes, Chat and Profile. Each tab keeps its localized accessibility name and selected state. Search highlights Discover. The floating app bar uses a nearly solid themed surface at 98% opacity over the screen content, above the system navigation inset. Content scrolls beneath it and has enough trailing space to bring the last item above the bar. Entry routing and tab availability continue to follow the existing authorization and location gates.

The authenticated tab shell extends content behind Android's navigation controls. Three-button mode draws a subtle theme gradient behind Back, Home and Recents for contrast while retaining the visible content beneath. Gesture navigation retains its transparent system background. The floating app bar stays within the system insets. Screens outside the tab shell retain their existing inset and system contrast behavior.

Local validation used `gradlew.bat :app:assembleDevelopmentDebug :app:assembleDevelopmentDebugAndroidTest :app:testDevelopmentDebugUnitTest :app:lintDevelopmentDebug :app:verifyDevelopmentDebugPermissions ktlintCheck --console=plain`. All tasks succeeded. JVM results were 181 passed and one existing skip. The four `NavigationStateTest` instrumentation cases passed on the existing Pixel 10 Pro API 36 emulator. The member bar test verified the destinations, localized accessibility names in English, icon-only presentation, light and dark colors, and press feedback.

The native location permission case initially failed on the reused emulator. After resetting the test app location grants and request flags, the case passed and confirmed that the bar stays hidden at the location gate until permission is granted. Physical-device and TalkBack review remain open.

The follow-up translucent overlay passed the same Gradle checks and five navigation instrumentation cases on the Pixel 10 Pro API 36 emulator. The new case verified that changing content behind the tray changes its visible pixels and that the final item can scroll above the overlay. The 94% opacity adjustment passed the same five cases and Gradle checks.

The final adjustment passed the same Gradle checks and six navigation instrumentation cases in each mode on the Pixel 10 Pro API 36 emulator. The test harness explicitly selected and checked the three-button and gesture overlays. The new lifecycle case verified that leaving the member shell releases its edge-to-edge request. Physical OEM appearance and TalkBack remain for device review.

## Back and restoration

Discover is the graph's start. Each tab has its own typed child graph. Selecting a different tab saves the current stack up to the root start, restores the target stack and uses single-top. Reselecting the active tab preserves the current child and does not add or pop entries. A selection for an unavailable graph is ignored. No arbitrary route string or public deep link reaches this graph.

Back pops any nested destination first. Back at a non-Discover tab root returns to Discover, and Back at the Discover root delegates to Android. Jetpack Navigation's saveable controller restores the selected route and saved graph state on Activity recreation and supported Android saved-instance-state restoration. A fresh dashboard preview opens Discover. D138 routes fresh app launches to Welcome or Login. P3-T021 exercised Activity recreation and process-loss route restoration on an authorized emulator. Physical-phone review remains pending.

**Development tools** is a separate action above the tabs. Its typed route opens the existing design showcase with appearance, language and API diagnostics. Tabs are hidden while tools are open. Android Back and the shared toolbar Back arrow both pop the tools route and reveal the previous tab. The dashboard and Tools use the same responsive page margins as the entry screens. The tools ViewModel is scoped to that entry. Popping the route clears it and cancels an unfinished request. Existing DataStore preferences remain app-scoped across tabs and tool visits.

## Future member access

Legal acceptance and authentication will precede phone confirmation, onboarding and verification as applicable. An eligible authenticated account may enter the member graph. Unknown session or eligibility state, restricted accounts and failed checks keep the member graph unavailable. Privileged and member operations must continue to enforce backend authorization. A future Production graph requires separately authorized implementation and fails closed until these checks exist. D129 and D132 remain in force.

## P3-T020 validation

`gradlew.bat :app:checkDevelopmentDebugAarMetadata --console=plain` exited 0. `gradlew.bat :app:assembleDevelopmentDebug :app:testDevelopmentDebugUnitTest :app:lintDevelopmentDebug :app:assembleDevelopmentDebugAndroidTest ktlintCheck --console=plain` exited 0. All 56 unique JVM cases passed, including 53 existing cases and three navigation metadata cases. Both APKs and the Compose preview definitions compiled. Resource checks passed for 101 keys per language.

Eleven instrumentation cases compiled, including six new navigation cases for tab selection, Back, tools and Activity recreation, saved state, theme and locale interaction, and isolated nested-stack restoration with an unavailable destination. Those cases and the added lifecycle case later passed in the [P3-T021 emulator run](ANDROID_DEVICE_INTEGRATION_TESTING.md#execution-evidence-on-2026-11-29). Lint reported zero errors and 15 advisories. The 14 prior findings remain plus the optional Navigation Compose version notice. A Compose modifier-order finding was corrected before the final run. No suppressions were added.

P3-T021A wraps the member preview in a separate typed entry graph. [Entry and Back behavior](ANDROID_ENTRY_EXPERIENCE.md).
