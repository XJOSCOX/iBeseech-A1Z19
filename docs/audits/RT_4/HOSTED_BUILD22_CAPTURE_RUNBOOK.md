# D375 Build 22 dependency capture

D092 accepts the D374 investigation at `76973f5ac3c9bb9a9e6da85f2d9983483b373aa2`. The demonstrated lock, statement, transaction-start and storage failure pathways can map to the same public error. The six historical hosted 503s remain unattributed. Build 22 is a local diagnostic candidate pending independent source review. Hosted Development remains on Build 19 with real-time enabled. [D374 evidence](STARTUP_DEPENDENCY_INVESTIGATION.md)

**Exact candidate for independent review** `53a1abffdc06bc1ad5fd9467eb174e9d1ae6b53c`.

D376 executed the disabled first stage and rolled back to exact Build 19 after an authenticated failure. The capture stage remains gated. [Execution and recovery evidence](HOSTED_BUILD22_DEPLOYMENT.md)

## What the capture measures

| Field or stage | Definition |
| --- | --- |
| Request correlation | Existing server-generated HTTP request ID. Ignore externally supplied IDs. WebSocket admission gets a separate internal server ID. |
| Runtime identity | Existing version payload, including Git revision from the approved Render service metadata. The client build is an assertion, not authentication. The log reports it only if the supplied header exactly matches the operator's pinned, clean Development version name. Other or repeated headers become `unverified`. |
| Authentication and session fence | Password authentication, initial protected session lookup, later session recheck and the separate final startup fence. Nested spans overlap by design. |
| Pool acquisition | Driver checkout latency including new connection initialization when applicable. It excludes time before Prisma invokes the driver. |
| Transaction start | Driver adapter entry through checkout and successful begin or failure. A Prisma deadline can be reported by the originating operation before checkout completes. |
| Protected SQL | Adapter call to result or error for pooled and interactive-transaction commands. Command time can overlap pool acquisition. No query text, parameters or row data enter capture. |
| Context work | Startup location state and capabilities sections. |
| Media authorization | Protected issue and redemption including their existing database authorization. |
| Storage | GetObject response headers, source-ready to first consumed byte and source-ready to source end or error. Response completion separately captures the HTTP side. A transfer interrupted before completion can show an unfinished span. These intervals are not CDN, Android decode or render time. |
| Failure and response | Before `safeAuthError` normalizes exceptions, emit allowlisted SQLSTATE, Prisma and transport codes, or a fixed unknown/timeout/aborted category. Response status, outcome and monotonic time cover handler entry through connection-side response completion. Inbound request reception precedes handler entry. A disconnected or timed-out request can have stages without duration. Late stage results cannot update a completed sample. |

No capture route, response schema change, new authorization dependency, database connection, queue, or schema change is required. Android sends the existing build name on member REST and authorized WebSocket requests, and on protected media API requests. The legacy direct object path omits the new header. Android and WebSocket build identity is diagnostic metadata only.

## Bounds and defaults

Capture defaults to disabled and accepts process configuration only in Development. Enabling requires a whole-second UTC expiry within 15 minutes of startup and an exact clean build stamp. Invalid or expired settings disable capture. Each worker samples only fixed operations, at most eight in flight with 36 stages per sample. The token bucket starts at 12 and refills at one token per two seconds with a total cap of 180 accepted samples per worker. The serialized sample payload is capped at 4 KiB. Expiry and shutdown emit accepted, dropped and truncated-stage counts. Samples are opportunistic under ordinary traffic. Treat absent samples and uncompleted stages as missing observations. No credentials, member/session IDs, places, SQL parameters, paths, object keys, media content, full headers or raw exception text are included.

## Controlled capture after separate authorization

1. Record the exact reviewed Build 22 deployment SHA and clean Android artifact identity. Verify both approved origins are healthy on exact Build 19 `1dea7599da6db4db4595afba0e5608060401e765`, real-time enabled, migration checksums 1–63 equal the approved ledger and Render Auto-Deploy is Off. Verify protected configuration and recent recovery evidence without exporting private values. Preserve D192 and the database deadlines and limits.
2. Prepare the ignored Render profile under D189. For the first authorized deployment use the reviewed SHA and keep all three capture values at their disabled defaults. In Render use **Save only**, then **Manual Deploy → Deploy a specific commit**. Confirm readiness and previous worker retirement. Verify authenticated context-first startup, legacy REST, Discovery, photos and real-time on the usual Development app before authorizing the short capture. Failure here invokes the Build 19 rollback.
3. Obtain explicit owner authorization for the diagnostic window. On the same reviewed revision use the three inputs below, leaving all other variables untouched. Use **Save only**, then redeploy the exact Build 22 revision in the approved window. Confirm readiness, revision and previous worker retirement. If provider build and handoff consume the window, allow capture to remain off. Any new window requires separate authorization. Use `info` logging or its existing more verbose equivalent for the capture. Do not broadly increase hosted log verbosity.

   | Input | Window value |
   | --- | --- |
   | `PERFORMANCE_CAPTURE_ENABLED` | `true` |
   | `PERFORMANCE_CAPTURE_EXPIRES_AT` | Whole-second UTC timestamp validated by the runtime within 15 minutes |
   | `PERFORMANCE_CAPTURE_ANDROID_BUILD` | Exact clean installed Development artifact version, e.g. `1-dev-abcdef012345` |

4. Use the existing designated member sessions and ordinary app actions. Start with valid authenticated launch to visible photo, then ordinary Discover/Search and one natural WebSocket reconnect. Sample healthy comparators and safely occurring failures on both approved origins when possible. Avoid artificial hosted contention, credential harvesting or mutation of unrelated accounts. Use the existing exact server-generated HTTP ID privately to match Android dispatch and response headers to the Render record. Record backend revision, server stage intervals, HTTP duration and completed stage list. Keep no raw provider logs in Git. A public failure timer or neighboring healthy sample cannot establish a dependency cause by itself.
5. Verify automatic expiry, the last capture summary, and REST/RT continuity. Return the three inputs to `false`/blank/blank in the applicable private profile and Render through separately approved operational changes. Keep raw authorized diagnostic records under the existing Development provider retention and access policy. Retain only sanitized aggregate evidence and the private correlation location in the acceptance record. Any further use or rollout is separately gated.

If Build 22 is functionally unhealthy, preserve sanitized evidence, disable capture in the private profile and Render, and follow the existing exact Build 19 rollback including worker retirement and checks on both origins. Keep `REALTIME_ENABLED=true`, limit 24, D192, Auto-Deploy Off, all 63 migrations, US-only market, `LIMIT_USER=20`, saved policies, protected data and storage. Restore the approved private deployment pin under D189. [Build 19 rollback procedure](HOSTED_BUILD21_RUNBOOK.md#exact-build-19-rollback)

No dashboard or provider state changed during D375. RT.4 remains In Progress.
