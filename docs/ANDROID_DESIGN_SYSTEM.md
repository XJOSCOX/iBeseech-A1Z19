# Android Design System

P3-T015 provides a provisional Material 3 design system. The owner’s branding approval remains outstanding. The existing temporary launcher identity is preserved.

| Tokens | Implementation |
|---|---|
| Provisional palette | Light plum `#673A61` on blush `#FFF9F9`. Dark blush `#F0B8E5` on aubergine `#1C161B`. Secondary slate with teal success, ochre warning, red error and blue information. Palette files define semantic foreground, surface, disabled and outline roles. |
| Typography and layout | System typography with semibold headline and title roles. Reusable spacing 8/16/24dp, shape radii 8/16/24dp, 24dp icons, 48dp touch targets, 1dp divider and card elevation. Readable column width capped at 600dp. |
| Motion and icons | Foundation movement duration token is 180ms. Waiting feedback is static text with indeterminate progress semantics. Two repository-authored vector icons convey password visibility and have localized action descriptions. |

`core/designsystem/tokens` owns values and palettes, `theme` installs Material 3 and feedback roles, and `components` contains primary, secondary, text and icon buttons, standard and password fields, card, loading indicator, empty and error states, dialog and divider. Labels supplement semantic colors. Fields use Material focus and error semantics. The scrollable showcase respects system insets, scales text and allows multiline wrapping. Only the Development source set has the showcase and its Compose preview. The Local source set supplies a neutral shell. Use synthetic input during review.

Use the shared `pageFrame` modifier for page headers and content so their start and end edges remain aligned as the available width changes. The frame caps the outer width at 600dp and uses equal gutters from 9.6dp to 21.6dp. The gutter depends on available width, so font size and keyboard changes do not shift the side alignment. Full-bleed backgrounds can extend beyond the frame. Current Development Back controls share the same 52dp minimum toolbar height, direction-aware arrow and localized label. [Android entry layout](ANDROID_ENTRY_EXPERIENCE.md#entry-ui-refresh).

## Adaptive layouts

D268 applies to every Android screen and interaction. Base layout decisions on the available window width and height. Keep content usable on compact phones, large phones and tablets, including portrait and landscape or a resizable window where supported.

- Respect display cutouts, system bars, gesture areas and the on-screen keyboard.
- Honor system text scaling and localized text expansion. Wrap or scroll content when space is limited and keep primary actions reachable with accessible touch targets.
- Preserve readable line lengths and use larger windows for more useful space. Keep photo content framed within the available area.
- For Android UI changes, check representative narrow and wide layouts, short available heights, and enlarged text. Verify that content and controls remain visible and operable, and record the configurations exercised.

## Validation

Both debug APKs and both instrumentation APKs compiled, including the Compose preview. Gradle exited 0 with six JVM cases per variant and ktlint passed. Three new JVM tests per variant cover both palettes’ representative 4.5:1 contrast pairs and the touch target minimum. Two UI tests per variant compiled for password action semantics and disabled loading actions. The owner accepted the physical-phone design and component checks under D131. Automated instrumentation execution remains unverified.

Android Lint reported zero errors and six warnings per variant. Template color resources and the redundant Activity label were removed. No warnings were suppressed.

| Remaining finding | Reason retained |
|---|---|
| `OldTargetApi` | API 36 remains the approved initial target. |
| `GradleDependency`, compile SDK | API 36 remains the approved initial compile SDK. |
| `GradleDependency`, Core KTX | Retain validated 1.18.0. |
| `GradleDependency`, Lifecycle runtime KTX | Retain validated 2.10.0. |
| `GradleDependency`, Compose BOM | Retain validated 2026.02.01. |
| `NewerVersionAvailable`, Kotlin Compose plugin | Retain validated 2.2.10. |
