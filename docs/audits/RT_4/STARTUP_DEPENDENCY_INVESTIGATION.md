# D374 Startup dependency investigation

D092 accepts the Build 21 rollback and recovery evidence at `895ec2741fae94cb1e20e077b332dae595a40376`. Build 21 functional acceptance failed. Exact hosted Build 19 remains active with real-time enabled. No new release was prepared. [Build 21 rollout and recovery](HOSTED_BUILD21_DEPLOYMENT.md)

## Findings

**The public 503 code is ambiguous by design.** In exact Build 19 and Build 21, the auth controller sends dependency exceptions through `safeAuthError`. It preserves an existing application error and handles recognized provider cases, while other exceptions become `DEPENDENCY_UNAVAILABLE`. This happens before the generic HTTP normalizer can distinguish PostgreSQL timeouts. Separately, the logger deliberately labels protected request routes `unclassified`. Those choices preserve client error privacy and prevent historical attribution from HTTP status, method or elapsed time alone. [Auth error mapping](../../../apps/api/src/auth/member-session-service.ts) · [Request logging](../../../apps/api/src/common/logging/backend-logger.ts)

| Hosted UTC on December 10 | Method | Server processing | What can be concluded |
| --- | --- | ---: | --- |
| 22:41:13.821 | POST | 711 ms | Dependency error, isolated cause unresolved |
| 22:41:21.886 | POST | 266 ms | Lock-timeout signature plausible |
| 22:41:22.301 | POST | 266 ms | Lock-timeout signature plausible |
| 22:41:22.731 | GET | 269 ms | Cannot be the POST-only startup endpoint |
| 22:41:28.790 | POST | 4,029 ms | Statement-timeout signature plausible |
| 22:41:40.959 | POST | 4,052 ms | Statement-timeout signature plausible |

All six were HTTP 503 with `DEPENDENCY_UNAVAILABLE`, and none included a stage or internal database category. The Build 21 worker established its database connection at 22:40:57.434 UTC and started listening at 22:40:57.536 UTC. Successful requests were interspersed with the failures. The visible lifecycle window showed no additional restart or process failure. Neither the phone's exact installed build nor its request ID was captured. Timing similarity does not prove that these responses came from that phone, the same account, or the same endpoint. The active Build 19 UI had previously shown similar Discovery and photo failures. The local experiment below identifies mechanisms common to both builds.

### Hosted resource and data checks

- Render Free lists 0.15 CPU and 512 MB. The authorized Metrics view did not provide incident-resolution CPU, memory, throttling or request-pressure measurements. Hourly outbound bandwidth cannot resolve this window. Capacity limits are known. Saturation, CPU throttling, network jitter and warmup contributions are unmeasured.
- A read-only Supabase/PostgreSQL probe showed database-wide cumulative counters, 14 connections at observation and zero recorded deadlocks since the visible statistics reset. That is a later aggregate, not the incident's peak pool activity. An ordinary lock timeout need not register as a deadlock. The migration role could not see runtime query text in `pg_stat_statements`, and the runtime statistics read was denied with `42501`. No authorized incident-window PostgreSQL server or pooler log record with a SQLSTATE was available. No new grants, statistics reset or hosted query replay were performed.
- Both approved API origins still reported exact Build 19, readiness, authentication availability and the expected anonymous denials. All 63 migration checksums matched with no pending, failed or rolled-back migrations. Roles, deadlines, US-only activation, capacity and location policy matched the baseline. The protected fingerprint rerun detected the previously confirmed Current location acceptance and a staff credentials fingerprint change. Read-only aggregates found one staff MFA counter in the subsequent owner sign-in window and four authentication audit entries. That is consistent with normal MFA, which advances replay state. No account, session, media or policy writes were made by this investigation.

### Exact runtime comparison

The database migration trees are identical. From Build 19 `1dea7599da6db4db4595afba0e5608060401e765` to Build 21 `12905af3744cf34cde6fd71576c35c1e4184ea60`, runtime code changes are limited to the auth controller, session authority, FoundationAdapter, HTTP error handling and version identity. Build 21 adds the context-first POST, a response-lifecycle deadline and stage fences. Initial context composes existing session routing, location, optional capabilities and final session verification. It does not run Discovery page selection or storage. Both builds retain the same location, page, grant, redemption, gateway, driver pool, schema and deadline code. The context route can change request cadence and which steps contend together. A shared-path fault does not establish that Build 21 created it.

## Disposable reproduction

The new diagnostic fixture runs exact compiled API source for both revisions against PostgreSQL 17.12 with PostGIS 3.3 and all 63 migrations. It uses the real Nest application, FoundationAdapter, protected role, Prisma adapter, two-connection pool, application session fences, gateway and SQL. Deadline settings are the hosted database values (4,000/4,750/250/2,000 ms), the existing 5,000 ms physical pool checkout deadline and the 7,000 ms HTTP handler deadline. It uses direct loopback ingress and pre-seeded synthetic sessions. Only object storage is substituted with a fixed synthetic byte stream. The normal protected page, media issue, live redemption and response stream run end to end over HTTP. This measures server-side completion through the first authorized portrait bytes. It excludes Android drawing, public internet, Supabase storage, hosted D192 ingress, regional resource pressure and provider sign-in.

The six-member fixture includes eligible and dashboard-ready routes. Three waves of three overlapping context/legacy restore, location, Discovery and media flows run with a real subscribed WebSocket and fixture-owned updates that schedule gateway work. Both builds completed **9 of 9** concurrent flows. Each had two connections in use at peak. The fixture observed one or two queued acquisitions and no unforced errors. This is a small diagnostic cohort with a fixed build order, not a capacity or launch-time comparison.

| Build | Solo through portrait bytes | Concurrent median / range | Checkout median / maximum | Outer page plan time / shared hits |
| --- | ---: | ---: | ---: | ---: |
| 19 | 262.1 ms | 215.8 / 188.9–249.4 ms | 2.5 / 34.0 ms | 109.839 ms / 7,757 |
| 21 | 221.4 ms | 200.1 / 167.8–264.9 ms | 2.5 / 27.6 ms | 112.218 ms / 7,761 |

The page plan's nested candidate limit used `accounts_pkey` and `location_city_geography`; nested location work also used `location_city_reference_pkey` on one sample. The top-level plan read zero disk blocks in both samples. Nested plans are warm and measured after the request cohort under disposable SQL. They do not establish a hosted missing-index or cache conclusion. [Sanitized samples and plan summaries](STARTUP_DEPENDENCY_MEASUREMENTS.json)

| Controlled diagnostic | Internal evidence | HTTP outcome |
| --- | --- | --- |
| Held the exact synthetic account's protected session advisory lock during page and location calls | `read_sessions` returned PostgreSQL `55P03`; Prisma `P2010` | Both GET and POST returned the same 503 on Build 19 at 257.6 ms and Build 21 at 255.3 ms |
| Held that lock during Build 21 context startup | The initial protected session read returned `55P03` / `P2010` | Same 503 at 254.7 ms |
| Substituted a deliberately slow PostgreSQL statement for one local live-page SQL call | PostgreSQL statement deadline returned `57014` | Same 503 at 4,006.1 ms |
| Held both local app pool leases during a live page call | Prisma interactive transaction start returned `P2028` before its SQL or a completed checkout | Same 503 at 2,015.1 ms; location recovered after release |

The short and long injected signatures explain how the two hosted timing groups can occur in the current architecture. The 2-second local transaction-start result matches none of the six durations closely, so pool exhaustion alone has weaker support. A preceding pool wait can still compound a query deadline, and the 711 ms case remains unclassified. The local statement substitute proves classification and deadline behavior. It does not demonstrate that the normal hosted Discovery query actually exceeded its deadline. Session routing reads and WebSocket admission both use the same per-account lock. A real holder, affected HTTP operation, and source of the four-second hosted delays remain unproven.

## Build 19 recovery launch

This is one signed-in Pixel 10 Pro XL emulator process-cold sample. Initial display was **1,104.4 ms**, projection TTFD **6,516.6 ms**, and the first authorized photo draw **8,002.5 ms**. Correlation paired six request IDs from the local Perfetto capture with the authorized Render log rows without persisting identifiers in the evidence. The location GET is a timestamp-only candidate and is marked separately.

| Stage | Android measured interval | Render processing | Attribution |
| --- | ---: | ---: | --- |
| Unsupported startup probe | 613.3 ms dispatch + 427.6 ms before headers | 1 ms | Request ID matched. The probe cost was largely outside measured server processing. |
| Legacy restore | 143.0 ms before headers | 48 ms | Request ID matched. |
| Saved location | 857.6 ms before headers | 634 ms candidate GET | Timestamp and method align. The capture lacks a location request ID for this launch. |
| Discovery capabilities | 198.3 ms before headers | 107 ms | Request ID matched. |
| Discovery page | 1,428.7 ms before headers | 1,337 ms | Request ID matched. JSON decoding took 4.0 ms. |
| Protected photo grant | 391.7 ms authorization span | 291 ms | Request ID matched. |
| Protected photo download | 1,059.3 ms download span | 853 ms | Request ID matched. Server time includes the content route and stream. Storage vs renewal/authorization vs delivery cannot be separated. |
| Decode and draw | 4.4 ms decode; first draw at 8,002.5 ms | — | Local trace. |

The confirmed page and portrait server durations total 2.19 seconds on this launch, before counting the other dependencies. Thus the 1–2 second objective was not achievable on this particular launch even if the unrelated client waits were removed. This does not establish that the existing infrastructure cannot meet the objective after reductions to confirmed work. The isolated healthy path and unchanged plans leave room for targeted improvements. Paid capacity, more connections or longer deadlines are not justified by this evidence.

## Prioritized follow-up for independent review

1. **Recover internal attribution without changing public responses.** The proposed diagnostic contract is a short Development-only capture, with owner authorization before any hosted change. Use the existing server-generated request ID. Capture an allowlisted stage name, backend revision, Android Development build stamp and monotonic elapsed time. Separate pool checkout/connection initialization, transaction start, SQL execution by predefined routine name, location/capability calls, grant/redeem, storage first byte and stream completion. Derive the internal error category before `safeAuthError` collapses it. Allowlist SQLSTATE/Prisma categories and preserve the same public error codes. Do not log SQL, bound parameters, account/session IDs, coordinates, object keys, URLs, payloads, tokens or raw exception text. Use a server-side bounded token bucket, fixed event size and expiry, count dropped samples, and sample a small matched success cohort alongside failures. Keep request IDs private. The disposable fixture implements the stage/pool/SQL correlation and emits only sanitized aggregates. No hosted logging or runtime changes were introduced.
2. **Check lock ownership and statement hotspots under the same authorized case.** Inspect bounded concurrent same-account REST and gateway operations first. Capture the waiter and holder as controlled operation classes rather than identities. Investigate shorter transaction ownership or eliminating a duplicate authority read only after proving the final session fence and fail-closed semantics remain intact. For confirmed statement waits, collect nested Discovery/location plans with exact shape, cardinality, buffer data and effective policy. Rerun reciprocal, expiry and D192 authorization checks. Keep existing lock, statement and capacity settings.
3. **Optimize confirmed end-to-end costs separately.** Evaluate an authorized supported-capability signal to avoid the legacy unsupported probe when appropriate, and prioritize the measured Discovery and protected-photo dependencies. Profile provider storage first-byte vs streaming before changing the media path. Retain independent live media redemption, permission handling and legacy fallback. Render's 0.15 CPU and 512 MB are ceilings, not evidence that they were hit. A constrained local comparison and authorized production-equivalent measurements are prerequisites for concluding an infrastructure change is needed.

## Reproduction and boundary

Use git archives of the two pinned revisions to extract `apps/api` and `tsconfig.base.json` below `.tmp/d374-runtime/build19` and `.tmp/d374-runtime/build21`. From the repository root use the installed TypeScript compiler to compile each extracted `apps/api/tsconfig.json`. The shared configuration and database implementation are unchanged between those Git trees. Run `node docs/audits/P8_2_R1_1/collect-schema-and-plans.mjs .tmp/d374-check --startup-dependencies`. The collector uses an existing local PostgreSQL image, binds its disposable listener to IPv4 loopback and removes the container. The synthetic session and storage fixture is neither an Android acceptance tool nor a provider login bypass.

The validation rerun used a valid synthetic JPEG. Each build again completed nine of nine concurrent startup-to-portrait flows, and the Build 21 fixture recovered after the controlled failures. A simulated storage connection reset returned the same public 503 in 28.3 ms after successful session and media redemption SQL. This verifies the diagnostic boundary for a storage failure and supplies no evidence of a hosted storage reset. The targeted startup, authentication deadline and resource-protection API suites passed all 27 tests.

D092 accepted D374 at `76973f5ac3c9bb9a9e6da85f2d9983483b373aa2` under D375. The underlying hosted cause remains unconfirmed. [D375 capture evidence](PERFORMANCE_CAPTURE_EVIDENCE.md) No release candidate, deployment, migration, deadline increase, hosted policy change or new infrastructure was prepared. RT.4 remains In Progress.
