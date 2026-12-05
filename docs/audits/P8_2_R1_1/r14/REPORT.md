# R1.4 integrated backend acceptance and release preflight

**Candidate** — Backend Version 1, Build 17 at `7c85330423a29f6213ffb4c05f755a1eda1cb1e9`. **Hosted baseline** — Backend Version 1, Build 16 at `1f984298b232f8bc892170fc8a02ea49e1ac0b3c`. **Outcome** — Integrated verification and preflight complete locally. Independent review and owner acceptance remain pending. Hosted migration and deployment require separate authority. [Release runbook](RUNBOOK.md)

## Integrated P0–P8.2 coverage

The Build 17 runtime retains protected P0–P5 identity, environment, atomic admission, staff access and audit rules. The exercised P6–P8.2 workflows cover onboarding and profile editing, verification and reciprocal Discovery, presence/privacy/media authorization and location controls. No future paid, biometric, interaction or public Production feature enters this candidate. The 39 R1.1 method, route and handler tuples match current source. The exact-build fixture exercised all 39 operation boundaries. Signed staff and diagnostics remained disabled in the unsigned synthetic HTTP probe. Their separately enabled, synthetic gates were exercised by the signed Founder and ingress regressions. The inventory is a source/operation map. The suites below provide workflow evidence and do not assign an independent success scenario to every payload variant. [Inventory](operation-inventory.json) · [Operation responses and rollback results](release-rehearsal.json)

| Area | Executed evidence |
| --- | --- |
| P0–P5 runtime, email/password, sessions, registration and authorization | Configuration, admission, restricted-password and runtime-authentication suites. Atomic final slot, replay, bound credentials, neutral receipt, sign-in independent of registration, restore, rotation, expiry and revocation. Rehearsal used exact old and new application source with the same DB. |
| P6–P6.1 onboarding, profiles, privacy, preferences and protected media | API and database suites, Android JVM tests and private local storage integration. Versioned questions, legal receipts, revision-aware writes, saved visibility, mixed media validation, upload and preview, denial on tampering, bounded reads, delete and recovery. |
| P7 and P8.1 Discover, Search, cohorts, filters, entitlements, ranking, presence and media | Integrated 56-to-59 replay matched 19 profiles over two pages, 19 impressions, stable keys, all nine ordered location-origin pairs and nine verification pairs. Tested privacy, entitlement, revocation/block containment, stale leases, cursor policy revisions and live media authorization. Real HTTP on the exact binaries returned 10 Discover and 10 Search items in each rehearsal phase. [Replay evidence](discovery-parity.json) |
| P8.2 Location Management, markets and allowances | Integrated database and API suites including device proof, signed policy revision, coarse and optional precision behavior, effective Home/Current/Dating origins, concurrent refresh/session evidence, account-wide allowances, active market eligibility and legacy location routes. Founder exercised draft, preview, publication, rollback and audit. Approved member/policy settings were preserved in the restored hosted snapshot. |
| R1.3-A through R1.3-D interaction | Shutdown and media provider failure recovery passed with the running candidate. Ranking and page parity passed after both retention and credential migrations. Retention sweeps progressed with active readers and retained live rows. Durable credential attempts survived independent processes, restart, mixed session keys and reverting the session key. Binding mismatch and DB failure stopped before provider mutation. [Runtime regression](runtime-regression.json) · [Retention contention](retention-contention.json) |

The exact Build 16 source was compiled from a Git archive using its locked dependencies. The two builds ran locally on synthetic PostgreSQL with a stubbed credential provider. One Build 16 runtime remained open during the 56-to-59 migration rehearsal. Application activation and rollback retained stable member-session and route behavior on the same schema. The signed-principal, storage, location and Android suites supplement that rehearsal. The hosted checks used public availability and protected read-only snapshots. They did not authenticate as or mutate a hosted member. The Android result is a JVM/lint and server-contract verification. Physical-device and full R2 work remain separate.

## Regression results

| Executed check | Result |
| --- | --- |
| `database/tests/run-account-admission-fixture.ps1 -IncludeRestrictedPassword` | 28 configuration, 32 database and 117 API tests. Zero failures or skips. Included protected schema, location, legal, admission, deadline, shutdown and backup/restore checks. |
| `node --test database/tests/run-authorization-fixture.mjs` | 11 passed. Role and environment isolation, delegation, revocation races, immutable audit and restore. |
| `npm test --workspace @ibeseech/founder` and `npm run test:browser --workspace @ibeseech/founder` | 4 contract and 40 browser/integration tests passed. Signed replay, MFA and scoped dispatch, member registration, audit and rollback. |
| `node apps/api/tests/profile-media-storage.fixture.mjs` | Actual local S3-compatible fixture passed signed upload, tamper denial, bounded read, preview and deletion. |
| `gradlew.bat --offline :app:testDevelopmentDebugUnitTest --rerun :app:lintDevelopmentDebug --rerun` | Both tasks executed. 137 JVM tests, zero failures/skips. Android lint passed. |
| Scoped backend ESLint, `npm run typecheck`, JavaScript syntax and formatting, Python parse and document link checks | Passed. |
| `npm audit --omit=dev --json` and `npm audit --json` | Zero npm advisories reported in runtime or full lockfile. Packages were unchanged. |
| Clean 59, exact isolated upgrade, and integrated runtime tests | Schema catalog/grants and all migration checksums passed. Isolated Prisma deployed only 57–59 and reported zero pending migrations. Integrated rollback proved the legacy password limitation. |

[Machine-readable regression results](regressions.json) · [Clean catalog/security comparison](schema-and-authorization.json) · [Verified 59-artifact manifest](migration-manifest.json)

## Integrated performance

Five measured samples per operation in matched 20- and 100-member PostgreSQL 17.12/PostGIS 3.3 fixtures with 2,500 city points and an identical market. Dense and selective cohorts were measured separately. Timings are database execution medians in milliseconds. HTTP controls are separately identified. Variability, shared-buffer counters and nested execution plans are retained. Concurrent local CI-style test workloads and ordered rather than alternated candidate samples can influence absolute timings. There was no hosted load test or timeout increase.

| Operation | Build 16 → Build 17, 20 dense | Build 16 → Build 17, 100 dense |
| --- | ---: | ---: |
| First Discover | 328.03 → 231.37 | 1,263.61 → 707.72 |
| Filtered Search | 354.66 → 223.43 | 1,273.32 → 708.42 |
| First and second pages | 534.04 → 351.97 | 2,466.35 → 1,362.19 |
| Profile detail | 72.45 → 74.19 | 69.40 → 68.19 |
| Media authorization | 76.34 → 78.42 | 69.49 → 70.97 |
| Password account routing | 2.37 → 2.92 | 2.02 → 2.20 |
| Location state | 50.26 → 49.07 | 41.86 → 41.61 |
| Founder location validation | 32.59 → 25.86 | 25.60 → 24.20 |

Dense Discover improved about 29–44% and filtered Search about 37–44%. The selective 100-member fixture measured about 77% improvement in each. First/second-page outputs and authorized counts matched. The largest detail median regression in the selective fixture was 6.49 ms at 100. The largest media median regression across cases was 2.08 ms at 20 dense. Admission was 1.28 → 2.14 ms at 20 dense and 1.30 → 1.31 ms at 100 dense. Password routing measures the DB authorization lookup and excludes WAN provider clocks and the new claim. The latter was tested for distributed enforcement and failure recovery. The 100-member dense Discover samples ranged from 1,242.40–1,280.03 ms on Build 16 and 673.15–759.02 ms on Build 17. Selective Search ranged from 1,113.79–1,192.81 ms and 251.45–280.91 ms respectively. The small controls do not establish a hosted or Production latency guarantee.

In five separate exact-build HTTP requests overlapping maintenance, 20-member Discover medians were 323.91 → 163.14 ms, and all ten calls returned 200. Maintenance time increased from 1.63 to 8.07 ms median as coverage expanded from one to eight SQL calls, including six Discovery categories and credential expiry. The corrected shared-reader contention run completed 36/36 Discovery sweeps and cleared 260 rows per category. The initially reviewed common-lock version skipped 36/36 opportunities. The corrected run observed no request failures or advisory-lock waiters in that fixture. This paired contention comparison isolates migration 58 and has a different control from the Build 16 integrated comparison.

[Per-operation medians, ranges, response counts](performance-summary.json) · [Raw SQL samples and buffer counts](performance.json.gz) · [Nested SQL plans](nested-plans.json.gz) · [HTTP maintenance timing](release-rehearsal.json)

## Hosted preflight and audit disposition

Both API origins reported exact Build 16 before and after the read-only preflight. The 56 applied checksums matched, including migrations 55–56 which are later than the hosted binary. The snapshot showed seven accounts, six completed onboardings, seven profiles, 32 member sessions, and 23 media records. The United States remained the sole authorized market, effective admission capacity remained 20, and the Free shared automatic/manual interval remained one minute. Both authorized private profiles have a valid matching registration-binding key. Values were neither printed nor changed. [Hosted preflight](hosted-preflight.json)

The encrypted app-schema snapshot passed byte-for-byte DPAPI recovery and network-isolated PostgreSQL restoration. Applying exact migrations 57–59 in that restoration preserved all 43 protected fingerprints, published policy and the private saved-location response fingerprint. Its logical archive omits provider schemas and unlogged Current/challenge evidence. Separately, the synthetic Prisma ledger rehearsal advanced exactly 56 → 59 using the dedicated role. It reported zero pending and matched all 59 checksums. The hosted execution ledger stayed at 56.

No unresolved Critical or High finding was identified in the implemented scope by the integrated review and dependency check. This is scoped engineering evidence, with independent review pending. Existing function ownership, search-path and authorization metadata and existing relation grants were preserved. The two new credential tables are forced-RLS and unreadable by both runtime roles. The eight new functions use the accepted search paths and owner. Only the intended three new protected methods are executable by member runtime, and staff runtime retains the separate signed dispatcher. [Findings disposition](FINDINGS.md)

## Reproduction

Run the isolated checks from the repository root with the existing backend, local Docker images and Android SDK. Assemble `pending.sql` by concatenating the Git bytes of the final three manifest entries with one newline separator. For the exact-binary rehearsal, expand the Build 16 Git archive into `.tmp/r14/build16`, install its locked dependencies offline, and run its API build. The paired collector writes plans in plain JSON. The evidence copies above are gzip-compressed.

```powershell
node docs/audits/P8_2_R1_1/collect-schema-and-plans.mjs .tmp/r14/clean --clean-candidate database/migrations/20261204000300_discovery_delivery_performance/migration.sql database/migrations/20261204000400_discovery_operational_retention/migration.sql database/migrations/20261204000500_credential_attempt_budgets/migration.sql
node docs/audits/P8_2_R1_1/collect-schema-and-plans.mjs .tmp/r14/paired --compare-discovery .tmp/r14/pending.sql
node docs/audits/P8_2_R1_1/collect-schema-and-plans.mjs .tmp/r14/replay --verify-replay .tmp/r14/pending.sql
node docs/audits/P8_2_R1_1/collect-schema-and-plans.mjs .tmp/r14/rehearsal-final --integrated-rehearsal .tmp/r14/pending.sql
node docs/audits/P8_2_R1_1/collect-schema-and-plans.mjs .tmp/r14/runtime --runtime-architecture database/migrations/20261204000500_credential_attempt_budgets/migration.sql
node docs/audits/P8_2_R1_1/collect-schema-and-plans.mjs .tmp/r14/contention --retention-contention database/migrations/20261204000400_discovery_operational_retention/migration.sql
```

## Credential cutover rehearsal

The exact Build 16 and Build 17 binaries shared the synthetic upgraded PostgreSQL database. Paused instances denied email continuation, password and registration on both Render hostname inputs while readiness stayed healthy and the mock provider received zero calls. While the flags were off, session status, refresh and Discover returned 404. The same session and member reads recovered on Build 17, the exhausted credential budget still returned 429 before any provider call, and the active counter and root commitment fingerprints matched across pause, rollback and recovery. Repeat using the integrated-rehearsal command above with a fresh output directory. The local fixture uses synthetic data, local HTTP injection and a stubbed provider. Live worker retirement and both-origin cutover checks remain execution gates. [Rehearsal results](credential-cutover-rehearsal.json) · [Operating procedure](RUNBOOK.md)

The refreshed 2026-12-04 17:42:56 CST read-only execution preflight confirmed exact Build 16 and readiness before and after on both origins, all 56 applied and 59 candidate checksums, encryption round trip and network-isolated restoration. Applying only 57–59 as the isolated dedicated migrator preserved all 43 protected fingerprints, saved location projections, member data and policies. The credential claim and forced RLS checks preserved member and staff runtime separation. The private binding root matched across authorized profiles and remained unchanged. US-only market authorization, capacity 20 and the shared one-minute Free refresh still apply. The approved archive remains encrypted in local custody at `.tmp/r14/hosted-20261204234210609/development-56-preflight.dump.dpapi`. This establishes readiness for a separately authorized migration turn. R1.4 remains open. [Refreshed evidence](execution-preflight.json)

## Hosted migration execution

The refreshed backup snapshot was taken at 2026-12-04 17:52:05 CST. Its DPAPI SHA-256 is `b3bd54f6d2ecfcb07f7bcb2c8ba6fcf0be553aaadc9b8d6a4bcb6a0753c6e91b`. Decryption matched the original archive byte for byte. The network-isolated restore and 56-to-59 rehearsal preserved all 43 protected fingerprints. In Development, the TLS-verified dedicated `ibeseech_migrator` ran Prisma at 2026-12-04 17:56:42 CST. Only migrations 57–59 were applied. At 2026-12-04 17:59:14 CST, the 59 ledger checksums matched with zero pending, failed or rolled-back migrations. All 43 live fingerprints matched across execution. Sessions, profiles, media, preferences, audit records and published policies were preserved. The live location response changed during execution. The saved Home, Dating and radius projection matched the restored snapshot when computed freshness was excluded. The preflight comparison between snapshot and execution permitted only live presence heartbeat changes. Member and staff roles remain separated. Both new credential tables enforce forced RLS, prohibit direct runtime reads and retain their protected function ownership and search paths. Existing registration-binding key configuration matched across the authorized private profiles. US-only market authorization, effective capacity 20 and the shared one-minute Free automatic/manual location refresh remained in place.

Both hosted origins passed readiness and reported exact Build 16 with authentication available before and after. Authenticated session, location, Discover and Search compatibility was verified with the exact Build 16 binary against the upgraded schema using isolated synthetic data. Live probes used public read-only endpoints. [Execution evidence](hosted-execution-57-59.json)
