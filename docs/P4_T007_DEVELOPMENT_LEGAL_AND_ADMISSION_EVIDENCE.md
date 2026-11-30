# P4-T007 — Development Legal and Admission Evidence

D188 records the owner's 2026-11-30 approval of the exact English v0.1 documents for restricted Development testing, their hosted references and policy pointers, the disabled Development admission bootstrap and the corresponding Android build. Qualified legal and linguistic review and Production publication approvals remain applicable. Registration requires approved documents in the selected language. No fallback is approved.

## Approved bytes

| Policy key and language | Version | Receipt kind | SHA-256 verified against source bytes |
|---|---|---|---|
| `terms-of-service/en` | `0.1` | `ACCEPTANCE` | `b496321c5e28640c3e46d8a3b90289c0a7fae395b5996ce1d4032db2020df547` |
| `privacy-policy/en` | `0.1` | `ACKNOWLEDGMENT` | `fc32bb2a4f162a51e9b317982268f6e69724df20b254bebc9c0e660ab36517d7` |
| `cookie-policy/en` | `0.1` | `ACKNOWLEDGMENT` | `ce76ae6911041c5a0e3e5b03ce4c504717e44e233ce7d60d9e69f6ae0f4ad194` |

The authoritative files were left byte-identical. Terms acceptance, Privacy acknowledgment and Cookie acknowledgment remain distinct from optional consent. [Source documents](LEGAL_DOCUMENT_INTEGRATION.md)

## Hosted preflight

The dedicated migration and runtime roles connected separately to the pinned Development project through the Oregon session pooler with certificate and hostname verification. PostgreSQL reported 17.12. All eleven application tables were empty, owned by `ibeseech_migrator` and protected by forced RLS. The catalog confirmed dedicated role boundaries, no protected application table grants to the provider API roles and presence of the separate Development token hook. The read-only Prisma status check completed with exit 0 and zero pending migrations.

| Existing migration | Matched hosted and tracked SHA-256 |
|---|---|
| `20261129000100_account_admission_foundation` | `65c005e80b697ccc4ffbb6df4b3a01a46a615226b4a0c2370d6290741e2d78e1` |
| `20261129000200_configurable_registration_sessions` | `4ed4aef67b166f28a67ecdd95cb36feb0ec142d2c12e33d537436b28977f524e` |
| `20261130000100_legal_discovery_routing` | `7ac994a6588a2bea742a8b2e9797d44b65940fd85bf9db0805404d23309d1e5f` |

## Verified recovery backup

The private 78,115-byte PostgreSQL custom archive was saved outside Git at `%LOCALAPPDATA%/iBeseech/Backups/P4-T007-legal-admission/application.dump`. Its saved timestamp was 2026-11-30 14:03:25.425 UTC and its SHA-256 was `b7c7a19ae53578f9608c622416fffbb0091ae3b2dceb7182d7151b022e9560d0`. The owner and system access rules were verified. The backup used the dedicated migration operator with libpq `verify-full` and `--enable-row-security`. It includes the `ibeseech` schema and Prisma migration history and excludes provider schemas, hook objects and role credentials.

Restoration in disposable PostgreSQL verified the full application inventory and migration history. Catalog parity checks normalized equivalent owner-only ACL representations and the ordinal gap from the previously dropped tester slot column, while preserving logical field order, ownership, RLS, grants and schema definitions. The exact authorized seed and admission transaction was rehearsed locally. The runtime role saw zero legal discovery rows while disabled, all three English references when enabled only inside the disposable transaction, no French references, and a denied policy update. The disposable transaction rolled back and its container was removed.

The first read-only preflight hit a permission denial while resolving a function name in the private hook schema. Catalog-only verification succeeded without changing privileges. The first dump attempt exited before creating an archive. The retry honored forced RLS. The saved archive was reused for the restore checks.

## Hosted initialization

One serializable transaction locked the application tables and rechecked the approved schema, privileges, provider and hook fingerprints, migration history and zero-row baseline. The dedicated migration operator inserted exactly three immutable references, their three matching English pointers and one disabled admission singleton. All invariants passed before commit. A separate read-only postflight confirmed the committed state. The schema, grants, forced RLS, provider catalog and hook fingerprint matched the preflight. No new migration ran.

| Current English pointer | Reference UUID |
|---|---|
| `terms-of-service/en` | `a9336092-db70-4a28-82c8-cec448fe5b78` |
| `privacy-policy/en` | `d07a216c-f3f7-43be-9593-8de5d68770c5` |
| `cookie-policy/en` | `f35990a3-88d3-4a11-8c71-e7ba117c3913` |

The singleton has `id=true`, `environment=development`, `operational_maximum=10000`, `enabled=false` and `password_enabled=false`. Its required policy keys match the three approved pointers. With the preserved `LIMIT_USER=2`, the future effective capacity is two after authorized activation.

| Application tables | Final rows |
|---|---:|
| `legal_policy_references` | 3 |
| `required_legal_policies` | 3 |
| `admission_policy` | 1 |
| `accounts`, `account_restrictions`, `provider_identities`, `registration_attempts`, `admission_operations`, `legal_receipts`, `account_sessions`, `auth_security_events` | 0 each |

The restricted runtime login could execute the approved legal discovery function. Hosted discovery returned zero rows because admission and password flags remain disabled. A protected policy update attempt with a zero-row predicate was denied with SQLSTATE `42501` and the surrounding test transaction was rolled back. Positive metadata retrieval was proven in the disposable restore. No hosted capability was enabled to test discovery.

## Approved Development APK

The Android source matched candidate `4f8dafb46c22070e318ab11c59c8dc9045ff4c43`. The offline Gradle build ran `:app:testDevelopmentDebugUnitTest :app:assembleDevelopmentDebug --rerun-tasks --console=plain` with the three approved `ibeseechDevelopmentPolicyDigests` values in Terms, Privacy and Cookie order. All 74 JVM tests passed with zero failures or skips. Existing Kotlin and signing-tool warnings did not affect the results.

The produced `apps/android/app/build/outputs/apk/development/debug/app-development-debug.apk` is 35,210,132 bytes with SHA-256 `ce1827c8ca3b8d7daef20bb74566dccf2198f2a03353a49acc0cd6462d211d0e`. Android SDK Build Tools 36.0.0 verified its single-signer APK Signature Scheme v2 signature. Manifest inspection confirmed `com.ibeseech.app.dev`, version 1 build 1, minimum API 29, compile and target API 36, disabled backups and cleartext, and configured protected data extraction. APK inspection confirmed the canonical Development API origin and exact packaged bytes and approved index entries for all three policies.

The existing design, eight interface languages, automatic availability, secure credential custody and disabled Production variant were preserved by using the pinned source and Development build configuration. The build was not installed or distributed. No physical-phone test or real registration ran.

## Remaining gates

Render settings and deployment remain untouched. Hosted JWT and protected-data verification, trusted ingress attribution, controlled exact deployment with authentication and registration disabled, and subsequent authorization and physical-phone testing remain pending. The existing private `v1` keys and `LIMIT_USER=2` remain in place. [Render inventory](P4_T007_SUPABASE_EXECUTION_PLAN.md#render-environment-inventory) · [Managed verification procedure](P4_T007_SUPABASE_EXECUTION_PLAN.md#remaining-managed-verification-procedure)


## Default Development packaging follow-up

A Development build installed on the physical phone contained the three English policies marked as drafts. The welcome screen could use those documents, while registration correctly withheld the Create an account action because the assets lacked approved status. Read-only application counts were zero and both admission switches were enabled.

The default Development build now marks the three exact D188-approved English document digests as approved. A document with different bytes remains draft. The optional stricter policy-digest build argument accepts only the D188 tuple and still checks the actual document bytes. Welcome completion remains installation-level, and the registration receipt continues to require the server’s current verified policy references and the user's affirmative signup action.
