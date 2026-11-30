# P4 Final Acceptance Evidence

P4 is Completed under D196. ChatGPT independently reviewed this package and the T010 and T011 records at 9e3048c09c87fa3d1fd2028f022ff65845f1dab1 and accepted them within the revised restricted Development scope. The owner individually accepted T010 and T011 and granted final P4 acceptance on 2026-11-30. Eleven in-scope tasks are Completed. T008 and T009 remain deferred and unregistered. D194 limits phase acceptance to functional email/password authentication for the two authorized Development accounts. D195 authorized T010 regression before this T011 package. The review baseline preserves D156 provider independence, D186 configuration-driven enforcement and D189 environment profile synchronization.

## Task inventory

| Task | Disposition |
| --- | --- |
| [P4-T001](Tasks/Completed/P4-T001.md) | Provider feasibility and trust boundaries. Completed under D158. |
| [P4-T002](Tasks/Completed/P4-T002.md) | Account, identity and admission foundation. Completed under D165. |
| [P4-T003](Tasks/Completed/P4-T003.md) | Restricted password backend and secure sessions. Completed under D169. |
| [P4-T003A](Tasks/Completed/P4-T003A.md) | Configurable registration and authentication foundation. Completed under D174. |
| [P4-T004](Tasks/Completed/P4-T004.md) | Native Android authentication and session integration. Completed under D176. |
| [P4-T004A](Tasks/Completed/P4-T004A.md) | Legal policy discovery and authenticated routing. Completed under D179. |
| [P4-T005](Tasks/Completed/P4-T005.md) | Authorized Development database migration. Completed under D181. |
| [P4-T006](Tasks/Completed/P4-T006.md) | Exact hosted disabled release. Completed under D184. |
| [P4-T007](Tasks/Completed/P4-T007.md) | Development registration, password sign-in, capacity and session lifecycle. Completed and accepted under D193. |
| P4-T008 and P4-T009 | Google integration, activation and testing deferred and unregistered until the core dating application is substantially developed. The original prerequisites and task IDs remain available. [Preserved requirements](P4_PROPOSED_TASK_INVENTORY.md#p4-t008--google-identity-integration-in-isolation) |
| [P4-T010](Tasks/Completed/P4-T010.md) | Local regression evidence committed at `3f50f023eb76b60f7552770e185d1b33b7ed9347`. Completed under D196. |
| [P4-T011](Tasks/Completed/P4-T011.md) | This phase acceptance package. Completed under D196. |

Nine of eleven in-scope P4 tasks are Completed. Two await review and acceptance. Email OTP, Facebook and phone authentication remain deferred. No future phase number is assigned. Verified email OTP, approved delivery and password retirement remain mandatory before Production launch. [Revised roadmap](P4_IMPLEMENTATION_PLAN.md) · [Activation gates](P4_ACTIVATION_GATES.md)

## Exact technical baseline

| Surface | Baseline and provenance |
| --- | --- |
| Hosted API | Owner-confirmed Render Development revision `c3ccea1637f8c7f49af286c33fd72e1c55a823a9`. The canonical API is `https://api-dev.ibeseech.com` and the fallback is `https://ibeseech-api-dev.onrender.com`. Auto-Deploy remains off under the approved operating procedure. The documented runtime is restricted Development with admission and password enabled and an effective cap of two. |
| Backend and configuration source | T010 tested `dd91c4a412d13f502dd6411fdc713fca03652a99`. Its API tree `4bfd0cc5be7aa07fcb3ff8defc88822b5e6d3953` matches the deployed candidate. Node.js 24.22.3, npm 11.19.1, TypeScript 6.0.3, NestJS 11.2.12, Fastify 5.12.8 and Prisma Client 7.10.1. Configuration and database source are unchanged from the deployed candidate. |
| Development database and provider | Existing Supabase Development PostgreSQL on the approved project, isolated role scopes and forced RLS. The three authorized P4 migrations and checksums remain in the [migration record](P4_T005_HOSTED_MIGRATION_EVIDENCE.md). iBeseech owns application identity, authorization, capacity, legal receipts and encrypted session custody. Supabase provides verified password credentials under the accepted Development controls. |
| Android source | T010 tested Android tree `473b5b81bb37bf0b050c0253a09a325cb9ffa179` at `dd91c4a412d13f502dd6411fdc713fca03652a99`, including the owner-confirmed visual changes through `7001a730215a3c98ac9f92edf28d51e1afc05ab4`. The variant is `developmentDebug`, package `com.ibeseech.app.dev`, version 1 build 1, minimum API 29 and compile/target API 36. Local verification used JBR 21.0.10, Gradle 9.6.0, AGP 9.5.3, the tracked Kotlin plugin pin 2.2.10 and Compose BOM 2026.02.01. The owner builds their APK in Android Studio. The owner-built APK for the latest layout has no independently recorded installed hash. |

The later Android-only follow-up at 561856da2eacb909c0b1d7d593015339a7eed5b3 added the keyboard submit action, app-only password saving, and the restored dotted verified-session background. Its separate 75-test JVM result and lint result of zero errors and 24 warnings do not replace the reviewed baseline. Physical-device verification of that follow-up remains pending. [Follow-up evidence](Tasks/Completed/P4-T010.md#android-sign-in-follow-up)

## Local and hosted results

- T010 passed 126 local backend tests and 75 Android JVM tests with zero failures or skips. PostgreSQL 17.12 clean apply, upgrade, backup and restore passed. Root ESLint, formatting and Android Lint passed. Private profiles and tracked templates matched their applicable schemas. The 56 Local fields and 54 Render fields were checked with no network calls or credential output. [Exact commands and limitations](Tasks/Completed/P4-T010.md#results-on-2026-11-30)
- Android navigation and availability were reviewed on the current source. The owner confirmed the current form styling and capacity behavior on a physical Android device. Five earlier emulator cases cover the capacity candidate. Final regression used the current Android JVM and lint tasks with the owner retaining APK assembly and installation.
- Hosted evidence confirms two admitted accounts, two provider associations, six current English legal receipts, correct-password sign-in, incorrect-password denial and restoration across close, reopen and force-stop. Both accounts rotated a session. Current-device sign-out revoked the prior session. The account-wide sign-out revoked two sessions on the target account while preserving the other account's session.
- The live runtime returned capacity denial for a rolled-back reservation check at the two-account limit. Existing-account sign-in succeeded at that limit. Both hostnames returned readiness and the expected signup precheck capacity response. Existing-account sign-in with registration explicitly closed, stale-credential replay denial and the longer session lifetime limits are supported by local tests. [Hosted evidence](P4_T007_DEVELOPMENT_AUTH_ACTIVATION.md#hosted-sign-out-on-all-devices)

## Follow-ups and remaining Production requirements

| Item | Disposition |
| --- | --- |
| Configurable authentication deadlines | In the next relevant backend implementation, move the fixed timeout values into bounded typed configuration, preserve cancellation and fail-closed reconciliation, and validate all applicable profiles and templates under D189. Current registration provisioning and its initial password grant each have a five-second deadline. Normal provider I/O keeps the 1.2-second deadline. Fold deployment into the next applicable approved release. |
| Android authentication errors | Use distinct safe localized messages for invalid credentials, expired sessions and connection failures. Keep unknown addresses and incorrect passwords indistinguishable. |
| Android static warnings | Android Lint reported 21 warnings and zero errors. ktlint reported four pre-existing formatting findings in two files unchanged since the capacity candidate. Functional regression passed. |
| Accepted Development provider residuals | Preserve the limited visibility into internal recovery and email-change state, untested older-session reauthentication and the automatic identity-linking dependency. D191 accepts these only for the restricted Development scope. Keep both provider hooks and disabled methods in force. [Residual evidence](P4_T007_OPERATIONAL_INGRESS_DIAGNOSTICS.md) |
| Production and other release gates | Verify trusted ingress attribution, spoof resistance and both network paths under D192, provider-edge and topology-appropriate rate limits, provider-internal TLS and broader operational readiness. Independently verify the required provider and legal flows, Google ownership and linking if authorized, and OTP delivery with retirement of password authentication before Production. Preserve RISK-025, AUD-001–003, open security findings, all outstanding decisions and twelve Disabled markets. [Activation gates](P4_ACTIVATION_GATES.md) · [Security findings](P3_SECURITY_FINDINGS_REGISTER.md) |

## P5 authorization handoff

D197 authorized the P5 roadmap proposal after verified P4 closure. [P5 implementation proposal](P5_IMPLEMENTATION_PLAN.md) D198 approved the roadmap and D201 subsequently authorized T001. Later tasks and hosted changes require applicable separate authorization. Carry forward the provider-independent iBeseech account and session boundary. Follow the five approved platform roles: Founder, Administrator, Moderator, Reviewer and Member. Keep functional packages, granular permissions, membership entitlements, verification status and account status distinct. Preserve Founder-only permanent bans, the Administrator 90-day limit and the explicitly delegated Moderator seven-day limit. Ordinary Member accounts remain outside staff access.

Begin with a server-side authorization and audit plan for the separate Founder Center. Preserve staff identity separation, MFA and recent authentication, direct authorization checks, least privilege, delegation expiry, conflict checks, independent appeals, and tamper-resistant audit records. Keep privileged mutations and hosted staff access gated under AUD-001 and the Founder Center security requirements. Review read-only registration capacity views under D098 before any separately approved operational controls. [Administration](ADMINISTRATION_SPECIFICATION.md) · [Functional access](FUNCTIONAL_ACCESS_SPECIFICATION.md) · [Permission catalog](PERMISSION_CATALOG.md) · [P5 roadmap](DEVELOPMENT_ROADMAP.md)

## Final disposition

The owner accepted the restricted Development scope and the documented evidence and limitations. The deployment and both accounts remain in place. P5 planning began after the closure push.
