# P3 Foundation Security Hardening

D147 inserts P3-T025A before P3-T026. D148 authorizes remediation of SEC-P3-001, SEC-P3-002 and SEC-P3-004. P3-T025 closed under D146 and was verified on main at `f5a07aa40b65f027efcecdb5e27ff28f978eabd4` before P3-T025A began. The assessment and its limitations remain historical evidence. [Task](Tasks/In%20Progress/P3-T025A.md) · [Findings](P3_SECURITY_FINDINGS_REGISTER.md).

D149 subsequently accepted this local work and authorized controlled rollout of the exact candidate. The local evidence and recommendations below record the state at assessment delivery. [Current rollout evidence and gates](P3_HOSTED_SECURITY_ROLLOUT.md).

## Implementation

| Area | Commit | Local change |
|---|---|---|
| HTTP availability | `44537326a6db99a2208615b7df0048438263d05f` | Validated server-owned resource configuration, Node receipt/socket bounds, Fastify handler/body bounds, whole target limit and two bounded process admission pools. [HTTP protection](HTTP_RESOURCE_PROTECTION.md) |
| PostgreSQL deadlines | `fb980f1d788a54b9232bbc723262da51769e53b6` | Verified mandatory physical-session initialization and safe SQLSTATE classification. [Database protection](DATABASE_RESOURCE_PROTECTION.md) |
| Gradle wrapper | `bcaa8caad1a2a4de5d8a200d3cac737b25bc1ed2` | Official 9.6.0 bootstrap JAR. Repo scripts use the supported JAR entry point and passed Windows invocation, so no script changes were needed. |

The official Gradle 9.6.0 tag JAR matched the separately published digest. Previous wrapper SHA-256 `76805e32c009c0cf0dd5d206bddc9fb22ea42e84db904b764f3047de095493f3`. Replacement `497c8c2a7e5031f6aa847f88104aa80a93532ec32ee17bdb8d1d2f67a194a9c7`. The distribution pin `bbaeb2fef8710818cf0e261201dab964c572f92b942812df0c3620d62a529a01` matched the official binary distribution checksum. Gradle reported 9.6.0 and the daemon criteria selected JetBrains Java 21. AGP 9.5.3, Kotlin and Compose compiler 2.2.10, the Android API 29/36/36 baseline, dependencies, app identity and debug signing remained in place. [Gradle verification instructions](https://docs.gradle.org/current/userguide/gradle_wrapper.html#sec:verification) · [Release tag](https://github.com/gradle/gradle/tree/v9.6.0/gradle/wrapper).

## Local validation

| Command or method | Result |
|---|---|
| `npm test` with `IBESEECH_LOCAL_PG_FIXTURE_PORT` pointing to disposable loopback PostgreSQL 17.12 from the existing local image | Final run exited 0. 20 configuration, 12 database and 44 API tests passed, zero failed or skipped. This includes the 66 previous backend cases and 10 new cases. No hosted database was used. The disposable instance was removed after each run. |
| Real PostgreSQL and Prisma fixture | Verified 750 ms statement, 250 ms lock and 2,000 ms idle-in-transaction settings on two simultaneous sessions and a replacement, plus restricted role identity and rights. Observed SQLSTATE 57014 for statement cancellation, 55P03 for lock timeout and 25P03 for idle-session termination. Rollback, session isolation and subsequent queries passed. |
| Backend fixture retries | First two database runs each exited 1 with 11 passes and one test failure. PostgreSQL cancelled correctly, but real Prisma used nested adapter metadata. Updated the safe structured mapping and fixture assertion. A later full run exited 1 when the initial readiness cap caused two existing concurrency cases to return 429. Raised the bounded readiness concurrency to 24 to preserve the normal 20-request coalescing contract. The next run passed tests but root lint exited 1 on four missing Node global declarations in the new tests. Explicit imports and global references resolved them. |
| `npm run build:api`, `npm run lint`, `npm run typecheck` | Build exited 0. The final root lint and backend/database typecheck exited 0. |
| `npm run build --workspace @ibeseech/founder`, workspace unit tests and `node --test test/founder.browser.mjs` | Exits 0. Two unit and four browser cases passed, no failures or skips. The supported launcher was verified on loopback only. The validation process was stopped. |
| `gradlew.bat --version`, `:app:testDevelopmentDebugUnitTest --rerun` | Exits 0. Fresh JVM reports show 62 passes, no failures, errors or skips. |
| Gradle Development and test APK assembly, Android Lint, ktlint and offline runtime dependency report | Successful assemblies, lint and ktlint. Android Lint reported 15 known warnings and zero errors. The offline graph exited 0 with no unresolved dependency marker. |
| Authorized emulator instrumentation | The original emulator lost its package service and Gradle exited 1. Fresh JVM tests passed separately. After restarting that emulator, one service wait expired and another Gradle retry logged a broken pipe during APK installation despite returning 0. No passing instrumentation was credited to either attempt. A disposable AVD used the already installed Android 36 system image. Direct ADB installation of the two Development APKs and `am instrument -w -r` exited 0 with 20 started and 20 passing cases, zero failures or skips. The disposable emulator process was stopped. |
| `apksigner verify`, merged manifest and legal package inspection | Both APK signatures verified. Application uses v2 signing with one signer. The SDK tool emitted a JVM native-access warning. `com.ibeseech.app.dev` retained the Development-only manifest, backup and transfer protections, cleartext denial and scoped exported components. All three English draft documents matched source bytes and index SHA-256 values. The internal guide was absent. The Development APK SHA-256 was `adb8e99cee1b1b51a9ce0ace2dc6c20bcd4c73f6fd21470bd05137a77ce9f111`. |
| `npm audit --json` | Exit 0, 426 dependencies in the audit inventory and zero advisories. |
| Documentation, identifiers, staged data | Validated 2,923 local links and anchors in 211 Markdown files, 148 unique primary decisions, 27 completed tasks, one active task Awaiting Review and 56 open decisions. Prior finding entries were preserved. Source and documentation passed staged credential-pattern and whitespace checks. The private environment, local CA, fixtures and Android outputs are ignored and untracked. |

The final run recorded 164 unique passing regressions across the backend, Android JVM, Android instrumentation and Founder Center suites. The original P3-T025 baseline of 154 cases was preserved.

## Controlled Render rollout plan

Candidate is the exact implementation revision `bcaa8caad1a2a4de5d8a200d3cac737b25bc1ed2`. The currently hosted service remains on its previously deployed revision. No dashboard setting, database role, environment variable or deployment was changed.

1. Obtain independent review and explicit owner deployment authorization. Verify current deployed SHA, Auto-Deploy Off, Free/Oregon, Development runtime, canonical and fallback hostnames, and `/health/ready` via sanitized dashboard evidence. Record the known-good previous SHA and settings before any change. If the platform cannot deploy the reviewed candidate by exact SHA, stop and obtain a new approval for the deployable revision.
2. Keep the same runtime Node/npm pins, restricted Supabase session-pool endpoint and trusted CA. No added variable is required with code defaults. Review any preexisting HTTP overrides against the defined bounds. Keep bootstrap and migration credentials outside Render. No role alteration is required by the local implementation. In an authorized scoped check, confirm the session pooler accepts and preserves the three verified settings for separate and replacement runtime connections. Stop if the identity or deadline checks fail. Provider-internal TLS remains unresolved.
3. In the approved manual deployment window, change `APPROVED_DEPLOY_SHA` only to the authorized candidate and leave Auto-Deploy Off. The Linux build requires exact SHA match, pinned install, Prisma generation and API compilation. Verify sanitized startup and readiness logs. Deployment settings UI can itself trigger a release, so treat changes as part of the authorized rollout.
4. Send at most one bounded HTTPS request to each canonical health path. Expect HTTP 200 with existing schemas, server request IDs, no-store and hosted noindex. Observe existing provider readiness monitoring during the defined rollout window. Confirm there is no unexplained 429 pattern or startup failure from authorized monitoring. Do not perform hosted saturation, blocking or cancellation tests.
5. If startup or monitoring fails, stop progression and restore the recorded known-good deployment via the authorized Render rollback procedure. Restore its previous approved-SHA and any changed non-secret settings as part of that procedure. Verify the same bounded health checks and document failure. No database changes are needed to roll back these session-scoped settings.

## Disposition and progression

SEC-P3-001 and SEC-P3-002 are implemented and locally verified. Keep both findings open until independent review and owner acceptance. Hosted activation also requires the rollout and effective provider controls above. SEC-P3-004 is corrected locally and remains open for independent review and owner acceptance. SEC-P3-003 and SEC-P3-005 through SEC-P3-008 retain their previous gates. RISK-025, provider-internal TLS, AUD-001–003, 56 open decisions, the two approved testers and twelve Disabled markets are unchanged.

P3-T026 may be considered after independent review, explicit owner acceptance of P3-T025A, and a separate task authorization. It must carry forward hosted verification and any accepted limitations. No authentication activation, provider changes, Android Production, real accounts or public registration were authorized by D148.

## Hosted rollout follow-up

Complete owner-supplied Render logs tie the exact D149 candidate `bcaa8caad1a2a4de5d8a200d3cac737b25bc1ed2` to guarded Development startup and service live on port 10000. The three independent health checks passed. The approximately 78-second supplied application log interval showed no unexpected 429 or 503, database initialization failure, readiness failure or unexpected restart. The local tests, hosted preflight, wrapper checks and original limitations above remain historical evidence. Recommend proceeding to final restricted Development acceptance review. [Hosted verification and limitations](P3_HOSTED_SECURITY_ROLLOUT.md#hosted-rollout-verification--2026-11-29-central).
