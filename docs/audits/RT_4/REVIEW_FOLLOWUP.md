# RT.4 D092 follow-up

RT.4 remains In Progress for independent review. The Build 18 backend and Android revision is f375648e64f203d14d1a59ebfa9265f56fe78fc1. Migration 62 SHA-256 is eb8d24bfa66a18b2c869dacd34809c917a21f2008ba7783ce01e4b6d06671921. [Revised 62-migration checksum inventory](MIGRATIONS_REVIEW.sha256). This record supplements the [original RT.4 evidence](REPORT.md) and preserves its measured results and failures.

## RT4-01 Continuous measurement

The previous automatic approval review rejected the suggested credential propagation into a joined Android fixture. No rejected method was run or adapted. The existing isolated backend fixture can exercise real PostgreSQL, WSS and REST, and Android tests can exercise Compose with synthetic responses. They do not provide a continuous authoritative commit-to-render sample. End-to-end p50, p95, p99 and maximum therefore remain unmeasured, with zero joined samples. Do not combine the two timings.

D352 moved this open measurement to the actual hosted Development backend and the normal Android Development app. After separate deployment and activation authorization, measure onboarding, both relocation directions, eligibility removal, reconnect and a bounded burst using designated member accounts. [Hosted acceptance](HOSTED_RELEASE.md#hosted-android-acceptance)

## RT4-02 Android deadline investigation

The two original timeout assertions reproduced on the pre-RT.4 source as recorded in the original report. The lease and foreground session expiry paths were scheduling real-clock deadlines in Compose effects. The follow-up puts the waits on the coroutine scheduler outside the Compose frame scheduler and checks the actual expiration before acting. Media lifecycle observer registration and removal now share the composition lifecycle. The existing assertions, lease durations, foreground checks and custody rules were retained.

The two targeted API 30 scenarios passed after the correction. The full grouped instrumentation subsequently passed on APIs 29, 30 and 36, with 17 reported cases and two existing assumption skips per level. The new Search test waits through the production fallback interval, removes a denied result without a WebSocket hint and verifies there was no additional first-page read. The final focused Android reruns passed both live Discovery and Search tests on all three API levels, including a transient REST failure followed by successful reconciliation. The held-media D342 scenario and visible-session expiry both passed in the same groups.

## RT4-03 Database and pool

Recipient evaluation previously recomputed eligibility, verification, radius, policy and origin for individual viewer/subject pairs. Migration 62 materializes eligible member facts and each needed viewing or subject origin for a dispatch batch. It uses the same protected eligibility, radius, market, block, assurance and reciprocal preference rules, and coalesces repeated notifications to a recipient within the batch. The secured REST query remains authoritative. Neither the runtime pool nor deadlines changed.

The local database fixture records PostgreSQL execution time and shared buffer hits per scan for 20 subscribed sessions and ten pending changes. The separate pool fixture samples the existing adapter's actual checkout queue and observed borrowing during authorized REST detail reads and gateway reconciliation. Any comparable measurements in this record are local, with a controlled fixture and no claim about Production traffic.

### Measured follow-up samples

| Measurement | Installation | p50 | p95 | p99 | Maximum | Samples |
| --- | --- | ---:| ---:| ---:| ---:| ---:|
| PostgreSQL scan | Clean | 177.28 ms | 205.31 ms | 205.31 ms | 205.31 ms | 3 |
| PostgreSQL scan | 59-to-62 upgrade | 171.45 ms | 176.43 ms | 176.43 ms | 176.43 ms | 3 |
| REST authorized detail | Clean | 94.22 ms | 161.10 ms | 206.39 ms | 206.39 ms | 24 |
| REST authorized detail | 59-to-62 upgrade | 95.30 ms | 166.22 ms | 186.35 ms | 186.35 ms | 24 |
| REST pool checkout | Clean | 2.67 ms | 42.86 ms | 50.30 ms | 50.30 ms | 48 |
| REST pool checkout | 59-to-62 upgrade | 1.88 ms | 41.29 ms | 54.51 ms | 54.51 ms | 48 |
| Gateway worker pool checkout | Clean | 0.04 ms | 9.62 ms | 9.62 ms | 9.62 ms | 3 |
| Gateway worker pool checkout | 59-to-62 upgrade | 0.05 ms | 9.11 ms | 9.11 ms | 9.11 ms | 3 |
| Continuous commit-to-Compose | — | — | — | — | — | 0 |

Both scan fixtures drained 10 → 6 → 2 → 0. The original comparable median was 925.48 ms. The revised clean and upgrade medians are 81% lower. Median shared buffer hits fell from 22,636 to 10,855 clean and 10,851 upgraded. Both pool fixtures observed overlapping REST and gateway work, a high-water mark of two borrowed connections and two waiting requests. All 24 detail requests per run succeeded. PostgreSQL container CPU was 1.144 seconds clean and 1.176 seconds upgraded over approximately 2.8 seconds per run, including background activity. Node user and system CPU together were 0.047 and 0.109 seconds respectively. These counters do not attribute CPU to an individual query.

The real local block change produced a 144-byte generic WebSocket frame in both runs. The time from the fixture SQL command returning through the authoritative REST response was 2.526 seconds clean and 2.480 seconds upgraded. This measures the backend and excludes Android rendering.

## RT4-04 Long-open content

Protected foreground Discovery detail continues bounded verification every 30 seconds, including offline and missed-hint periods. Search adds a foreground, single-lane fallback for up to four results per interval, capped at the Development page size. It updates or removes already displayed rows and does not fetch a hidden first page, renew a session, spend a location refresh allowance or record new impressions. Confirmed loss invalidates the existing protected photo scope. D342 still governs lease expiry without connectivity. No exposure history retention was extended.

## RT4-05 Selected location and Search

A freshly authorized REST scope records its selected location slot on the current socket generation. A different generation cannot inherit it. The local gateway uses that protected slot with the viewer's real entitlement and active market, and resolves the subject's effective origin independently. The private signal remains generic. Search filters stay on the authorized REST query. A generic hint can arrive when a narrower Search filter excludes the person, and signal timing remains a potential correlation surface. The three-member fixture checks ordinary recipient suppression, a paid explicit scope, the distinct default scope, and an excluding Search filter. The location fixture also verifies the ordered Home, Current and remote origin combinations.

## RT4-06 Concurrency and recovery

The former unlocked count did not enforce a hard admission bound during concurrent inserts. The replacement uses 128 unique private slots per environment, nonblocking slot claims, and a single generic recovery marker. Worker token checks keep a later committed write pending. A separate database process holding dirty admission must leave the pending job intact, and another scan can deliver it afterward. A long interruption in deadline scanning now produces an authorized generic recovery marker instead of silently dropping earlier transitions. Idle cleanup rechecks active leases before deleting work.

The Android live path retries one transient REST failure per processed signal, while retaining the server retry deadline for an exhausted query budget. The existing gateway and Android suites exercise duplicate and missing events, reconnect, cursor fallback and revocation. Separate database processes test worker-lock contention and admission. That first run covered separate database workers. The additional isolated gateway-process results are recorded below.

## Historical isolated authentication and independent gateway verification

The retired isolated owner fixture used the pinned GoTrue image, normal Build 18 password sign-in, signed environment claims, existing database role boundaries, real application sessions and an instrumented Android entry with certificate-scoped loopback HTTPS and WSS. It ran in local Docker with disposable synthetic identities. D352 discontinued the owner workflow before owner sign-in and moved final acceptance to hosted Development. The original fixture is reproducible from evidence commit `285ddf4e8d61185eb6686c680699659cafbe7dee`. [Hosted release and acceptance](HOSTED_RELEASE.md)

The clean-install command `node docs/audits/P8_2_R1_1/collect-schema-and-plans.mjs .tmp/rt4-owner-check7 --rt-owner-auth-check` passed on PostgreSQL 17.12 and PostGIS 3.3. Build 18 reported readiness. The check signed into the pinned GoTrue provider through the existing Build 18 password endpoint, loaded the authenticated session, and queried Discovery over loopback TLS. The second node ran the same backend in a separate process.

| RT4-06 targeted fixture | Observed result |
| --- | --- |
| Independent WSS subscribers and ordinary arrival | Both process-owned subscriptions became live. Committed onboarding completion emitted a generic hint to the eligible viewer. The paused comparison subscriber received no arrival hint. Authoritative REST returned the newly eligible profile. The hint contained only the protocol version, kind, type, stream and epoch. |
| Concurrent policy writes and worker loss | Separate PostgreSQL sessions committed Discovery and Location Management policy changes while the scan lock was held. Both writes converged on one pending generic marker. The forced exit of the second process closed its socket. The surviving process delivered the pending marker after the lock cleared, and REST still returned the eligible result. |
| Lease expiry and reconnect | The stopped process's lease expired. The comparison session subscribed through the surviving process. Its authoritative Discovery query remained ineligible. |
| Selected-slot entitlement deadline | The Gold viewer's explicit nearby slot showed the member before expiry while the default origin was out of range. After entitlement expiry and without a new write, the subscriber received a recovery hint. REST rejected the explicit slot and the default query returned no profiles. |

The earlier saturation and interrupted-scan regressions establish the bounded queue and missed-deadline recovery separately. This run used three synthetic accounts and two gateway processes on one local host. Policy race writes used isolated PostgreSQL sessions, so this case does not retest the signed Founder publication UI. It exercises pending work across the exit of a gateway with a live socket. It does not simulate a host or database outage. The historical Android owner fixture compiled. It produced zero owner sessions and zero continuous commit-to-Compose samples. The 1–3 second target remains unverified.

Repository lint passed using `npm run lint -- --ignore-pattern apps/founder/test/.p61-migration32-verify.local.mjs`, excluding the owner's existing untracked Founder fixture. Android `ktlintCheck`, `lintDevelopmentDebug`, manifest permission validation and the Development Debug app and instrumentation assemblies passed. A Git comparison to the pinned runtime found no differences in any migration artifact, and migration 62's on-disk SHA-256 matched the recorded value.

## Review and release boundary

The coordinated candidate remains Backend Version 1, Build 18 with the revised unapplied migration 62. Both local clean installation and exact 59-to-62 upgrade passed, with unchanged protected baseline rows during migration. Exact Build 17 continued to serve readiness, authenticated session, saved Current location and Discovery against the upgraded schema. The 116 passing API tests and 177 passing Android JVM tests each retained one fixture-gated skip. Backend type checks and lint, Android formatting, merged-manifest validation, lint and Development Debug builds passed. Migrations 1–61 remain byte-for-byte identical. Migration 61 still requires the approved location-writer pause and drain before hosted execution. The hosted baseline remains Build 17 with 59 applied migrations, existing accounts, US-only activation, LIMIT_USER=20, existing location allowances and Supabase Storage. No deployment, hosted migration, infrastructure provisioning or subsequent phase is part of this follow-up.

## RT4-07 Hosted WebSocket admission

D356 records D092 confirmation of the Build 18 hosted failure and acceptance of its disabled-mode rollback. [Build 19 implementation, tests and rollout](HOSTED_ADMISSION.md)
