# R2.4 integrated Android acceptance report

The Android candidate is 86fec691c38310a32da86ef6445a0cba02066fa2, the exact final D092-accepted R2.3-D source. D343 records its local implementation acceptance and closure at d6e8758d9f7ea36b803596239b8cb46bfc3fdaf0. R2.4 validates the combined client and awaits independent review and actual owner device evidence. The accepted Development backend is Version 1, Build 17 at 7c85330423a29f6213ffb4c05f755a1eda1cb1e9. No Android runtime source, backend behavior, migration, hosted data or Render setting changes are included. [Task](../../Tasks/In%20Progress/P8.2-R2.4.md) · [Hosted identity checks](hosted-identity.json)

## Application inventory and integrated journeys

The updated source inventory records 365 tracked source-set files, 132 Kotlin files, 233 resource/manifest files, 157 composable declarations and 410 lexical action, gesture and navigation markers. The 33 Android client mappings reconcile to 32 distinct Build 17 operations, including the readiness operation used by both clients. Scoped storage exchanges remain separately identified. These mappings are a contract crosswalk. Successful execution of each payload variant requires its specific fixture and applicable owner condition. [Android inventory and route mapping](inventory.json) · [Build 17 operation inventory](../P8_2_R1_1/r14/operation-inventory.json)

| Journey | Integrated evidence and boundary |
| --- | --- |
| Entry and registration | Welcome, legal disclosure, approved policy evidence, availability, neutral closed/capacity outcomes, idempotent receipt and localized password cooldown exercised with synthetic transport. Hosted reads verify both origins, current revision and readiness. Fresh physical sign-in remains open. |
| Authentication and lifecycle | Atomic credential rotation, failed refresh, expiry, warm resume, cold launch, explicit sign-out, restored session, stale response cancellation and cross-account scope exercised. Process-specific cases use distinct seed and restore invocations. |
| Onboarding and profile editing | Required and optional answers, date normalization, section checkpoints, review recovery, restored photo flow, profile and privacy edits and concurrency boundaries exercised. The signed local-backend dynamic onboarding device fixture remains separately gated. |
| Media and processing | Scoped provider entry, temp file ownership, cancellation, crop coordinates, large bitmap preview, synthetic upload status, activity-resume reconciliation and Discovery media authorization exercised. Physical vendors, actual upload round trip and approved video fixture retain device checks. |
| Discover, Search, preferences and membership | Feed, profile detail, tier-specific filters, navigation, scroll and portrait gestures exercised with synthetic projections. Privacy, visibility, location and entitlement responses are server-authoritative. D342 tests cover expiry offline, online redelivery, pending delivery rejection, slot-specific profile loss and cross-slot photo removal. |
| Location and settings | Required permission gates, grant/recovery, Home, Current and Dating, policy-based allowance, persisted travel choices, normalized distance display, permission change cancellation and lifecycle behavior exercised. GPS-provider timing and OEM behavior remain separate. |
| Deferred features | Events, Likes, Chat and gated identity and billing flows preserve their approved preview or server-availability boundaries. Approvals for provider integration, payments, broader markets and public distribution remain with their planned phases. |

## Security and privacy

R2.3-A–D remain integrated under the posted Android candidate. Scoped outcomes and remaining release requirements are recorded separately. [Security and privacy evidence](SECURITY.md) · [Final findings disposition](FINDINGS.md)

## Localization and accessibility

Strict source validation passed for all 164 values XML files. Each of the eight supported locales has 552 translatable definitions with matching numbered argument types, including per-quantity comparison of plural variants. AAPT2 compared 484 packaged values across the locales and found zero replacement glyphs and mojibake matches in 24,176 resource dump lines. The isolated suites exercise translated Discovery, the expanded and RTL pseudolocales, regional birthday normalization, localized retry advice, compact large text, dark and light surfaces and semantics. These checks retain professional translation review and physical TalkBack as separate evidence. [Source comparisons](localization.json) · [Compiled APK resource comparison](compiled-resources.json) · [Owner checklist](DEVICE_CHECKLIST.md)

## Remaining release requirements

Retain pending physical Build 17 sign-in, native OEM permission recovery and one-time scope, actual media provider and GPS behavior, network handoff on physical devices, qualified translation review and TalkBack. P15 retains privacy rights, deletion, provider backup-retention and legacy precise-proof retirement work. P25 retains representative capacity, performance and recovery evidence. P28 retains signed artifact, Play declarations and Production readiness. Build 17 and 59 migrations, the US-only market, LIMIT_USER=20 and shared one-minute Free refresh allowance remain the accepted baseline. Read-only version probes do not independently remeasure account or policy data. R3 and P8.3 remain unopened. [Prior hosted policy evidence](../P8_2_R1_1/r14/hosted-activation-17.json)

## Local regression matrix

The complete JVM suite was forced to execute again with :app:testDevelopmentDebugUnitTest --rerun. All 153 cases passed. The Gradle validation also invoked lint, ktlint, merged-manifest permission validation, strict resource encoding, and both Development build tasks. Lint recorded zero errors, 65 warnings and eight hints. The isolated runner reset the synthetic application before every instrumentation method and used disconnected existing emulators.

| Image | Inventoried methods | Passed | Assumption skips | Failed |
| --- | ---: | ---: | ---: | ---: |
| API 29 | 83 | 79 | 4 | 0 |
| API 30 | 83 | 79 | 4 | 0 |
| API 36.1 | 83 | 80 | 3 | 0 |

The eleven grouped skips retain explicit accounting. They cover SDK-dependent permission controls, the backend-backed onboarding fixture, cold-process tests requiring separate invocations, and the validated-network toggle excluded from the offline group. The same existing API 29 profile passed after its first boot attempt timed out before instrumentation. Separate API 30 cold-member and Keystore custody seed and restore pairs passed in distinct process invocations. An earlier use of the wrong custody argument exercised the default in-process check and is excluded from the cross-process result. With only the Pixel Pro emulator's network enabled, the synthetic session passed a validated Wi-Fi to cellular to Wi-Fi handoff and retained its tab. That test used no hosted member session. The disposable emulator was returned to offline mode afterward. [Per-method outcomes, recovery notes and artifact digests](regression-results.json)

## Performance acceptance evidence

The paired and reverse-order captures include original Android startup, same-process resume, menu rendering, policy scrolling and PSS. Separate controlled measurements cover local sign-out under a blocked read, foreground wakeups and request counts, bounded photo allocation, crop motion and export. The paired report identifies measured gains, adverse samples and conditions that require physical verification. The initial API 30 policy-scroll jank increase reversed on a second pair and did not recur in the focused replay. Compact physical scrolling remains on the owner checklist. [Performance comparison and raw samples](PERFORMANCE.md)
