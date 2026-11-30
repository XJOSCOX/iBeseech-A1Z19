# P3 Foundation Integration Testing

P3-T024 validated revision `9835defe07c2e72dcd5132d24b43b67bd3fcf25b` on 2026-11-29. D143 authorizes this work. D142 closed the Founder Center group before registration. No tracked application source, dependency pin, legal draft, migration, provider configuration or accepted UI changed during validation. [Integration matrix](P3_FOUNDATION_INTEGRATION_MATRIX.md) · [Task record](Tasks/Completed/P3-T024.md).

## Repository and engineering boundary

The root npm workspace contains the NestJS/Fastify API, private Founder Center, centralized configuration package and Prisma database package. The Kotlin Android module uses its independent Gradle toolchain. The repository has one authoritative `package-lock.json` and five private npm manifests with exact pins. The source inventory shows one implementation per application surface. Founder Center build-time controls and Android Development packaging remain separated from server credentials. D129, D132, D137, D138 and D140 remain controlling.

A clean copy was extracted with `git archive HEAD` from the revision above. It excludes the Git metadata and private workspace files. All Node regressions and Founder tests used that clean copy. The tracked-path and source checks covered build outputs, local configuration, common credential patterns, workspaces, and exact pins across 434 tracked text files. Documentation checking found no missing paths or anchors among 2,857 local links in 202 Markdown files. At evidence collection, the register had 25 completed tasks and one active task awaiting review.

## Executed commands

| Surface | Commands and outcome |
|---|---|
| npm installation | `npm ci --ignore-scripts --no-audit --no-fund --fetch-retries=1 --fetch-timeout=20000` returned Windows EPERM, code −4048, in the occupied working directory. The same command in the archived revision exited 0 and installed 363 packages. `npm install --ignore-scripts --prefer-offline --no-audit --no-fund` restored the working-directory dependencies with exit 0 and cleanup warnings for locked native files. The lockfile stayed unchanged. |
| Workspace and backend | `npm run lint`, `npm run typecheck`, `npm run build:api` and `npm test` exited 0. The three suites ran 20 configuration, 8 database and 38 API tests. Total 66 passed, with zero failures or skips. |
| Dependency audit | `npm audit --json --fetch-retries=1 --fetch-timeout=20000` exited 0 and reported zero vulnerabilities in the 426-package audit inventory. This result is a point-in-time registry report. |
| Founder Center | `npm run build --workspace @ibeseech/founder`, `npm run typecheck --workspace @ibeseech/founder` and `npm test --workspace @ibeseech/founder` exited 0. Two unit cases passed. The dev/start wrapper ran both modes on 3200. `npm run test:browser --workspace @ibeseech/founder` exited 0 with four passes and zero failures or skips. |
| Android build | From `apps/android`: `gradlew.bat :app:assembleDevelopmentDebug :app:testDevelopmentDebugUnitTest :app:lintDevelopmentDebug :app:assembleDevelopmentDebugAndroidTest ktlintCheck --rerun-tasks --console=plain --offline` exited 0. All 88 tasks ran. All 62 JVM cases passed with zero failures or skips. Lint reported zero errors and 15 existing SDK and dependency advisories. |
| Android instrumentation | `adb -s emulator-5554 shell am instrument -w -r com.ibeseech.app.dev.test/androidx.test.runner.AndroidJUnitRunner` returned **OK (20 tests)** on API 36. The separate mixed build ran the existing Login policy and disabled-method case once and returned **OK (1 test)**. This is 20 unique cases and 21 total case executions. There were no failures or skips. |
| Android variant and APK checks | Gradle task inspection and the default build restoration exited 0. SDK 36 build tools `apksigner verify`, `aapt dump badging` and `aapt dump xmltree` verified the signed APK, manifest and data extraction resource. Read-only Python checks compared source files, APK ZIP entries, DEX markers, locale XML and policy index hashes. |

The backend fixtures cover process and file configuration separation, invalid inputs, startup and shutdown, role restrictions, session pool handling, readiness isolation, request IDs, standardized failures, structured redacted logs, request deadlines and pending work cleanup. Connection-failure and timeout paths were exercised with local fixtures.

## Database and local API

The bounded Node validation probe loaded only the approved runtime URL from private local configuration and used the client CA with certificate and hostname verification enabled. No values from the configuration were emitted. The probe used the existing compiled API startup and TypeScript runtime connector and ran catalog SELECTs inside a read-only transaction with a local statement deadline. Database results were limited to the dedicated schema, named application roles and catalog flags.

The process authenticated as the scoped runtime role. The `ibeseech` schema exists and belongs to the migration role. Runtime has USAGE and lacks CREATE. Both roles have login enabled, distinct identities, no elevated attributes and no parent role memberships. The current role limits are 4 runtime and 2 migration connections. There were zero application relations of the checked table, view or sequence kinds and no `_prisma_migrations` relation. The probe did not authenticate as the migration or bootstrap user and performed no DDL, writes or provider data queries. Migration credentials remain outside the running API and Android artifact. Provider-internal TLS and RISK-025 remain open.

Port 3100 was occupied by an existing loopback listener. Using process-only configuration, the validated API opened on `127.0.0.1:3101` with that listener left untouched. Local GETs returned 200 with `alive` for health and liveness, 200 with `ready` for readiness, and 404 with `RESOURCE_NOT_FOUND` and matching request IDs for the unmapped root. Calling the existing shutdown hook changed readiness to 503. The application closed the pool once and released its listener. Existing isolated process tests cover repeated signal handling.

## Hosted Development edge

A Node HTTPS probe made one anonymous GET to each path at the [canonical Development API](https://api-dev.ibeseech.com), with a 55-second per-request deadline, a 2 KiB response limit, standard certificate and hostname verification, and no redirects or retries.

| Endpoint | HTTP and JSON status | Response request ID |
|---|---|---|
| `/health` | 200, `alive` | `7788592e-5be0-4569-836b-2697da69409b` |
| `/health/live` | 200, `alive` | `6d2ffb17-667b-47a4-a406-3e1850c76a14` |
| `/health/ready` | 200, `ready` | `5e0c2aa2-8c44-45a7-938e-9a7b5b4e06ab` |

All three used TLS 1.3, returned exact one-key JSON schemas, supplied distinct server UUIDs, and sent JSON content type, `Cache-Control: no-store` and `X-Robots-Tag: noindex, nofollow`. A synthetic Origin and request ID elicited neither CORS permission nor cookie, and the responses did not reuse the supplied request ID. There was no hosted load or keepalive traffic.

The code and runbook retain the hosted-listener guard, runtime-only database configuration and exact approved-SHA deployment check. Auto-Deploy Off, the deployed revision approval and the provider secret layout are previously recorded owner and deployment evidence. The public checks did not inspect current Dashboard settings, migration-secret absence on the provider, or provider-internal TLS. [Existing Render safeguards](RENDER_DEVELOPMENT_SETUP.md) · [Historical hosted evidence](HOSTED_BACKEND_DEPLOYMENT.md).

## Android Development

The emulator was already at Login before the signed same-version replacement via `adb install -r`. After a force-stop and fresh launch it again opened Login. This newly verifies installed-data persistence through replacement. The previous task records the earlier in-place update between builds. The JVM fixture verifies that draft changes do not reset Welcome completion. Instrumentation verified Welcome gating, all policy links and reusable viewer, screen recreation, fallback and Dark rendering, explicit dashboard, reset, responsive layout, toolbar accessibility and all five navigation destinations. Saved state and isolated-stack checks cover route restoration. **Physical-phone validation of this APK is pending.**

The default build presented the “Continue with…” labels and disabled optional providers. The temporary Gradle build with `-Pibeseech.preview.auth.facebook=hidden -Pibeseech.preview.auth.google=disabled -Pibeseech.preview.auth.phone=hidden` verified individual visibility through the existing emulator case. The default APK and test APK were restored. The Email and six-digit code screens and account recovery are UI previews. Review of the entry routes and network surface found no authentication request, credential transmission or session creation. The approved D129 temporary Development password plan remains in force.

The health client uses the compiled canonical Development HTTPS origin. The isolated MockWebServer suite covers validated envelopes, offline and timeout results, cancellation, retry restrictions, bounds, safe metadata and origin safeguards. Source and DEX inspection found no fallback host, packaged test transport, automatic background poller or credential patterns. The three authorized hosted checks were made outside the Android client. Fresh end-to-end Android application requests to the hosted API were not added to that request budget.

Locale checks compared all 131 translatable keys across eight interfaces, including positional placeholders and policy annotations. The APK contains the three font licenses. The three legal drafts matched their authoritative Markdown bytes and indexed SHA-256 hashes. The internal implementation guide was absent. The only active app variant was `developmentDebug` with application ID `com.ibeseech.app.dev` and API 29/36/36. Permissions were INTERNET, ACCESS_NETWORK_STATE and the AndroidX signature receiver guard. Manifest protection retained disabled backup, disabled cleartext and the cloud and device-transfer exclusion rules. The launcher is exported as expected. The AndroidX profile installer receiver requires `android.permission.DUMP`; other observed components were nonexported. Local and Production app variants were not enabled. Old ignored APKs are not evidence of active variants.

## Founder Center

After the occupied 3200 port was released, both existing startup modes responded on `127.0.0.1:3200` only. Overview returned 200 and an invalid route returned 404. CSP, frame denial, MIME protection, no-referrer, opener isolation and camera denial passed. Eval remained a Development-only exception. The existing launcher disables framework telemetry. Headless Chrome covered all ten nav links, sidebar persistence, keyboard drawer and Escape, reduced motion, Light/Dark/System persistence, component behavior, and placeholder-only Legal and Configuration pages. The tested navigation saw no third-party requests. Source review confirmed static placeholders, disconnected API and database, and absence of administrative sessions. Validation servers were stopped and 3200 was released.

## Defects, limitations and readiness

No product defect was reproduced. Low-severity validation issues were an in-place dependency file lock and two occupied test ports. Isolation resolved the install, the owner freed 3200, and the local API used free loopback port 3101. The first 3100 listen failed after the runtime identity step. A diagnostic-only runtime probe also failed with an incomplete local input set and passed after all existing required fields were supplied. These retries did not modify application source or coerce runtime configuration.

The owner accepted the evidence and closed P3-T024 under D144. The security review requires separate task authorization. Provider Dashboard confirmation, privileged migration-role checks, internal TLS, fresh physical-phone evidence and implementation of actual authentication, policy acceptance and privileged management remain outside this validation. Preserve the two authorized testers, twelve Disabled markets, all 56 outstanding decisions, AUD-001–003 and RISK-025.
