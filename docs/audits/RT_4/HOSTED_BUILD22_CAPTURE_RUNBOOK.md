# Build 22 controlled dependency capture

D092 accepts the D374 investigation at `76973f5ac3c9bb9a9e6da85f2d9983483b373aa2`. The demonstrated lock, statement, transaction-start and storage failure pathways can map to the same public error. The six historical hosted 503s remain unattributed. D092 accepts the D376 deployment and rollback evidence at `8b25c3af69acc90940ec200ad0d7186d74a22cb4`. Build 22 returned an authorized startup context and protected photograph, then a separate authenticated restore returned `DEPENDENCY_UNAVAILABLE`. Exact Build 19 produced correlated Discovery 503s after rollback. Hosted Development remains on Build 19 with real-time enabled. [D374 evidence](STARTUP_DEPENDENCY_INVESTIGATION.md)

**Exact candidate for independent review** `53a1abffdc06bc1ad5fd9467eb174e9d1ae6b53c`.

D377 replaces the disabled-first deployment gate for this diagnostic investigation. A separately authorized redeployment may arm capture at worker startup. Complete functional acceptance is a later RT.4 gate. This runbook grants no deployment or activation authority. [Execution and recovery evidence](HOSTED_BUILD22_DEPLOYMENT.md)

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

## Preflight and explicit execution gate

1. Obtain independent review and explicit owner authorization for one bounded diagnostic deployment of the exact Build 22 SHA and its exact Build 19 recovery. Agree the operator, designated member, authorized time window and recovery ownership before changing the private profile or Render.
2. Verify both approved origins serve exact Build 19 `1dea7599da6db4db4595afba0e5608060401e765` and are ready. Confirm Auto-Deploy Off, no queued deployment, D192, `REALTIME_ENABLED=true`, `REALTIME_CONNECTION_LIMIT=24`, US-only market, `LIMIT_USER=20`, current membership and location policies, private configuration consistency, and the existing 4,000/4,750/250/2,000 ms statement/client query/lock/idle transaction deadlines. Confirm two member pool connections per worker and the existing database role limits. Confirm 63 applied pinned checksums, zero pending, failed or rolled-back migrations, existing recovery material, and a fresh read-only protected fingerprint baseline. Reconcile any observed ordinary member activity using protected aggregate evidence.
3. Verify the designated Android package and clean stamp before launch. The D376 emulator used normal signed-in `developmentDebug`, package `com.ibeseech.app.dev`, version `1-dev-665a6b85df30`. Prefer that exact installed artifact while it remains available and verified. If rebuilding, use a clean approved checkout with the same Android source as Build 22, verify the exact installed version, and pin that new stamp before the owner authorizes the window. Preserve the app data and original signing. Use the existing session and normal owner sign-in if required. For this performance window, signed Founder release acceptance is deferred under D379. Keep the existing Founder authorization controls and preserve signed verification as a separate release acceptance or R3 requirement.

## Arm the capture and start the worker

1. Once the operator and designated app are ready, record **T0** in whole-second UTC immediately before saving. Set **E = T0 + 14 minutes**, expressed as a whole-second UTC timestamp ending in `Z`. For example a T0 of `2026-12-11T00:20:00Z` produces E `2026-12-11T00:34:00Z`. Use the measured current UTC for execution. The fixed absolute expiry includes build and handoff time. The one-minute margin stays within the existing 15-minute worker-side bound.
2. Update the ignored private Render profile and existing service with only these reviewed changes. Use **Save only**, then **Manual Deploy → Deploy a specific commit** at the exact approved SHA. Record the save and deploy UTC times, E, and the deployment receipt without sensitive settings. Use existing `info` logging or the already-approved more verbose setting.

   | Input | Approved window value |
   | --- | --- |
   | `APPROVED_DEPLOY_SHA` | `53a1abffdc06bc1ad5fd9467eb174e9d1ae6b53c` |
   | `PERFORMANCE_CAPTURE_ENABLED` | `true` |
   | `PERFORMANCE_CAPTURE_EXPIRES_AT` | E as computed from T0 |
   | `PERFORMANCE_CAPTURE_ANDROID_BUILD` | Exact verified installed clean Development stamp |

3. Probe readiness and exact revision on both origins. Confirm prior-worker retirement using its termination event or the accepted 360-second handoff cutoff and repeat probes. Verify anonymous and invalid-session HTTP/upgrade denials, configured privacy and protections, and a normal authorized startup or control request. Readiness and acceptance of a valid session remain hard gates. An intermittent diagnostic-endpoint 503 goes through the triage below even if it happens on the first authenticated launch. Use the first ordinarily successful request to confirm Build 22 capture events and the expected build stamp. A valid operation may be unsampled.
4. Allow at least three minutes before E for controlled sampling after handoff. If deployment or handoff leaves less time, record a missed window and use the approved recovery. If E passes, capture expires without further action. Do not move E, retry deployment or extend the authorized window without separate approval.

## Capture and correlate

Run serial actions on the designated account first. Keep a UTC worksheet of action, app state, response class, origin, backend SHA, installed stamp, exact server-generated request ID when available, and any missing data. Mark the launcher tap, first frame, first usable profile, photo draw and the times of intentional foreground or network transitions. Use the app's existing private trace and normal provider logs. Capture one steady-network cold launch, then an ordinary Discovery/Search and location-state read where safe, protected photo grant and redemption, and one ordinary foreground or network reconnect. Avoid GPS triggers, allowance manipulation, unrelated accounts, synthetic lock contention and intentional hosted saturation. A normal app refresh governed by existing policy is recorded as such.

| Investigation | Capture and attribution |
| --- | --- |
| Session restore and startup context | Compare the entry restore enclosing span and its final fence against separate session-restore HTTP dispatch. Record overlapping pool checkout, transaction start, SQL, authority and response spans. Compare a steady launch with one explicitly annotated resume or reconnect. If the app lacks a trigger marker, report caller attribution as unresolved. |
| Discovery and location | Compare context location and capabilities stage presence with separate endpoint calls and page order. Record stage and policy-read outcomes where observable, including missing/invalid seed or explicit refresh, and distinguish initial page from realtime or detail reconciliation. Preserve existing query/impression budgets and accepted location boundaries. |
| Media grant, redemption and delivery | Match the grant and protected content HTTP IDs independently. Compare authorization, SQL checkout/start, storage headers, first byte, stream transfer and response completion. Record a fallback when a cache reuse has no delivery sample. Preserve D342, original lease deadlines and authenticated redemption. |
| WebSocket admission | Record natural connection and subscription outcomes, gateway admission timings, account reconcile and credential verification where observable. Gateway diagnostic IDs are internal and distinct from HTTP IDs. Correlate by bounded timing, exact runtime, installed stamp and the designated action rather than claiming a common ID. Record clock uncertainty and whether the association was direct or temporal. |

For every sampled failure, record stage, offset, elapsed time, exact allowlisted SQLSTATE/Prisma/transport classification and HTTP outcome. An unfinished stage has no end time. A dropped or absent sample cannot support attribution. A 503 or a duration cluster alone cannot identify SQL lock ownership, a pool queue or storage. Retain raw request correlation privately under the existing diagnostic custody. Keep only sanitized timings, counts, code categories and conclusions in Git.

### Decision during capture

| Signal | Required action |
| --- | --- |
| Isolated or intermittent existing-pattern `DEPENDENCY_UNAVAILABLE` with both origins ready, authorization intact, a successful authorized comparator, and resource and data gates intact | Preserve the failed request and a matched successful comparator where possible. Allow one ordinary paced retry or the app's normal recovery. Honor any existing Retry-After and let it consume the window if needed. Continue bounded capture without resetting the window or changing any controls. |
| Persistent failure or broad service unavailability | Recover immediately when readiness is lost on either origin, a worker crashes or restarts unexpectedly, or ordinary authorized traffic repeatedly fails with no successful control in a bounded 60-second triage. After a first known-pattern failure, check both origins and allow at most one paced confirmation attempt or observe the app's normal retry. End triage early for broader failure or any failed safety gate. |
| Security, privacy or integrity failure | Recover immediately on unauthorized HTTP/WS access, cross-session or recipient leakage, loss of authorization enforcement, out-of-policy payloads, credential exposure, protected data discrepancy without a verified ordinary writer, wrong revision or configuration, or migration or role drift. Do not continue protected sampling while evidence is unresolved. |
| Resource or bounds failure | Recover immediately on exceeded connection/role or sampled-event bounds, unintended capture outside the authorized scope, sustained pool exhaustion or capacity errors, or a provider-confirmed resource constraint impairing service. Normal sampler drop counts alone are expected. Record them and reduce observation activity. If safety cannot be verified, stop sampling and recover. Do not increase resources or deadlines. |

## End the window and recover

At E, or sooner on a stop condition, end the investigation. Preserve sanitized evidence without delaying recovery. Verify expiry and the final bounded capture summary when obtainable. Restore `false`/blank/blank and exact Build 19 in the private Render profile under D189 and in the Render **Save only** configuration. Manually deploy exact Build 19. This planned recovery also applies after a successful diagnostic window and is part of the separate deployment authorization. Verify both origins, readiness, worker retirement using the same accepted procedure, legacy session and protected REST behavior, realtime admission, the 63 checksums and protected fingerprints. Report any remaining baseline dependency symptoms. Do not repeat a diagnostic window without fresh authorization. [Exact Build 19 rollback procedure](HOSTED_BUILD21_RUNBOOK.md#exact-build-19-rollback)

This revision does not authorize execution by itself. D378 separately authorizes one diagnostic deployment and exact Build 19 recovery after all preflight gates pass. [Execution record](BUILD22_DIAGNOSTIC_EXECUTION.md)
