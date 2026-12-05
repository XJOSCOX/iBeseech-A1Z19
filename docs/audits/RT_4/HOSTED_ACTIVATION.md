# RT.4 hosted activation attempt and disabled-mode recovery

D355 records D092 acceptance of disabled-mode evidence at `a326faae74cd3ab21659c06be1673cc4a6cb5718` and authorizes an activation attempt at the exact Build 18 commit `f375648e64f203d14d1a59ebfa9265f56fe78fc1`. RT.4 remains In Progress. [Decision register](../../DECISION_REGISTER.md) · [Release runbook](HOSTED_RELEASE.md)

## Baseline and activation

Both API origins reported exact Build 18 with readiness and normal authentication before the attempt. The dedicated read-only Prisma check matched all 62 applied checksums and reported zero pending, failed or rolled-back migrations. The approved Development runtime uses D192 shared authentication rate limiting. Its trusted ingress and proxy selectors are blank. Database role connection limits, the member pool and database deadlines retain their existing settings.

The historical custody comparison showed an advanced staff MFA anti-replay step, a Current observation and automatic refresh timestamp, and one Dating mode change with exactly one consecutive choice revision. The comparison used the approved encrypted backup in an isolated container. It compared salted field fingerprints and generated only field names and aggregate checks. Member and staff runtime roles have no direct location-state update privilege. The individual actor for the historical Dating choice was not established. All other baseline fingerprints matched, and the activation treated the current stored choice as authoritative. No existing choice was edited.

Verified Auto-Deploy Off, staged only `REALTIME_ENABLED=true` in the private Render profile and Dashboard using **Save only**, and read back `REALTIME_CONNECTION_LIMIT=24` and the exact SHA. Render activation deployment `dep-dca9ja59el5s738lf190` went live on the existing Free service. US-only authorization, capacity 20, location refresh policy and storage were preserved.

## Confirmed failure

Both approved origins returned HTTP 403 before session authentication for an ordinary native WebSocket upgrade with the approved protocol and for a well-formed invalid bearer. Both returned exact Build 18, passed readiness, and kept ordinary authentication available. Unauthenticated REST session, Discovery query and protected media operations still returned 401. None of the probes established a WebSocket or received an event.

A separate loopback reproduction passed for both hostnames with a valid fixture bearer. The fixture observed zero authentication callbacks and zero connection claims. Run it with `node --test docs/audits/RT_4/hosted-shared-ingress-reproduction.mjs` against the exact compiled candidate. [Reproduction](hosted-shared-ingress-reproduction.mjs)

The protected Development mode deliberately provides a bounded shared REST budget and leaves `AuthenticationOptions.clientAddress` undefined. `RealtimeGateway.address` calls that optional resolver on every hosted upgrade, and `RealtimeGateway.upgrade` rejects the missing address before checking the bearer or contacting the session authority. REST is healthy under the same settings because it explicitly supports the shared budget. The WebSocket rejection therefore affects valid native sessions as well. This conclusion follows from the exact deployed code and the verified configuration, without retrieving a valid member token or trying unapproved forwarding headers. [D192 configuration and scope](../../DECISION_REGISTER.md) · [Authentication provider](../../../apps/api/src/auth/runtime-authentication.ts) · [Gateway](../../../apps/api/src/realtime/gateway.ts)

## Recovery and review boundary

Restored only `REALTIME_ENABLED=false` in the private profile and in Render using **Save only**. Manually selected the same exact Build 18 commit for rollback deployment `dep-dca9l78u01pc73ccsaug`. Auto-Deploy remained Off. Schema rollback, authentication ingress changes and infrastructure provisioning were outside this recovery.

Both origins returned readiness and normal authentication on exact Build 18 after rollback. WebSocket upgrades returned HTTP 404 on both, and anonymous protected REST operations still returned 401. Read-only checks matched all 62 migration checksums and all 42 protected fingerprints against the fresh activation baseline. Four coarse Current records remained, with zero active real-time leases and no sampled backlog. Effective capacity, enabled market, shared Free refresh policy and role connection limits matched. A separate read-only probe found one eligible existing session and confirmed Discovery and Location authorization for it.

Render recorded the disabled deployment live at 5:15:12 p.m. CST. The previous activation worker was last observed serving at 5:15:08 p.m. CST. After the maximum documented overlap and shutdown window ended at 5:21:12 p.m. CST, both origins still reported the exact SHA and returned 404 to WebSocket upgrades. A standalone graceful-shutdown log for the activation worker was unavailable. [Render deployment lifecycle](https://render.com/docs/deploys#zero-downtime-deploys) [Sanitized activation evidence](HOSTED_ACTIVATION.json)

The smallest correction for review is an explicit WebSocket admission mode for the approved shared-budget Development configuration. It needs bounded shared pre-authentication admission, protected checked session and account budgets, the current host/protocol and recipient fences, and identical fail-closed trusted-address enforcement where trusted ingress is required. It requires a new source candidate and separate review before another hosted activation. The current configuration should retain D192 through this checkpoint.

## Coverage and Android checklist

The current local gateway suite passed all 20 cases with `node --test apps/api/tests/realtime.test.mjs`, covering unauthorized bearer and origin, session-generation supersession and revocation, bounded admissions, slow consumers, aborted and stale callbacks, and rollout shutdown. These are local results. The attempted hosted activation could not establish an authenticated subscription. Hosted revocation, supersession, queue-pressure, event-recipient and payload privacy, and GPS/refresh allowance checks remain unverified under an active gateway. An empty observed queue or lease count does not certify those paths.

The normal Android app and existing hosted infrastructure remain the acceptance environment. Run the [owner checklist](HOSTED_ANDROID_CHECKLIST.md) after a corrected activation is independently accepted and authorized. No successful hosted WebSocket-to-Android sample was collected. Commit-to-render sample count is **0**, percentiles are unavailable, and the **1–3 second** target remains open. No programmatic member mutations, credentials, personal data or precise location evidence were used for this activation attempt.
