# D377 Build 22 startup request attribution

D092 accepts the D376 deployment and rollback evidence at `8b25c3af69acc90940ec200ad0d7186d74a22cb4`. Build 22 returned the authenticated context and delivered a protected photograph. Its separate authenticated restore failed. Exact Build 19 also returned privately correlated Discovery 503s after rollback. Neither event establishes an underlying dependency cause. [D376 deployment evidence](HOSTED_BUILD22_DEPLOYMENT.md)

## What the existing trace proves

The retained D376 cold-launch trace used installed Android `1-dev-665a6b85df30` and exact Build 22. The table uses the start of the entry session-restore span as the local monotonic reference. It contains no raw request IDs or profile data.

| Event | Offset from entry restore |
| --- | ---: |
| Context-first HTTP 200 | 1,106.4 ms |
| Entry session-restore span completed | 1,162.4 ms |
| Separate Discovery capabilities HTTP dispatch | 1,502.3 ms |
| First Discovery page dispatched | 2,343.3 ms |
| Second Discovery page dispatched | 2,960.0 ms |
| Separate session-restore HTTP dispatch | 3,122.9 ms |
| Photo grant dispatched | 3,132.8 ms |
| Separate session-restore HTTP 503 | 3,645.6 ms |

Only one entry session-restore span appears in this trace. The later REST restore began 1.96 seconds after it ended and overlapped the second page and photo grant. It was outside the initial startup fallback and outside a separately traced entry resume check. The server event correlated to that request reported 345 ms processing and the public dependency error. Capture was disabled during D376, so there are no internal pool, SQL or storage spans for those requests.

## Source paths and unresolved attribution

- **Entry fallback and lifecycle.** The initial app coroutine selects context-first when location permission exists. Its legacy fallback runs only when the startup API supplies no context. A confirmed context returns directly after credential/version checking. Entry resume, validated network transitions and retries can request another check through the conflated session channel, but those entry checks also use the enclosing `IB session restore` span. The retained trace favors a different caller for the later HTTP request. [Entry restore](../../../apps/android/app/src/development/java/com/ibeseech/app/feature/entry/EntryAuthentication.kt#L326) · [Connectivity observer](../../../apps/android/app/src/development/java/com/ibeseech/app/feature/entry/EntrySessionConnection.kt#L17) · [Session custody](../../../apps/android/app/src/development/java/com/ibeseech/app/feature/entry/EntrySessions.kt#L164)
- **Realtime verification.** Publishing the verified session lets the foreground realtime manager open a socket. Its account reconciliation calls `verifyRealtime`, which uses the same legacy restore API for a protected read. A WebSocket 401 or 4401 also requests the same authority check. These calls can run alongside Discovery and the first-photo grant, and do not emit the entry restore trace span. The existing trace narrows the likely source to the realtime authority path. It does not establish whether account reconciliation or socket rejection triggered this request. Capture should compare admission, subscribed account reconciliation and REST timing. Do not infer a 401 or drop a final fence merely from overlapping requests. [Runtime wiring](../../../apps/android/app/src/development/java/com/ibeseech/app/feature/entry/EntryApplicationRuntime.kt#L34) · [Realtime verification dispatch](../../../apps/android/app/src/development/java/com/ibeseech/app/feature/entry/realtime/RealtimeConnectionManager.kt#L229) · [Realtime verification exit conditions](../../../apps/android/app/src/development/java/com/ibeseech/app/feature/entry/realtime/RealtimeConnectionManager.kt#L516)
- **Capabilities.** Build 22 includes capabilities only when the route is member-eligible, location state was obtained and the optional capabilities read succeeds. Context can still return a valid session when optional fields are absent or the response cap selects the minimal projection. The Android seed requires a matching session, permission, usable and unchanged location, and an ordinary first Discover load. Search, live reconciliation and explicit policy refresh can require their own read. One capabilities GET occurred in the D376 trace, but that trace cannot show whether the context supplied a usable seed. The GET is an additional round trip. Its redundancy remains unconfirmed. Comparison should distinguish nested server capabilities work from an absent, rejected or already-consumed seed. [Backend optional context and final fence](../../../apps/api/src/auth/auth-controller.ts#L446) · [Location seed rules](../../../apps/android/app/src/development/java/com/ibeseech/app/feature/entry/LocationManagement.kt#L340) · [Discover capabilities reuse](../../../apps/android/app/src/development/java/com/ibeseech/app/feature/entry/DiscoveryScreen.kt#L516)
- **Overlapping page work.** The second request starts after the initial page response and while other preparation is active. Android uses the same query route for different intents, including realtime/detail rechecks. The trace alone cannot classify this request or show duplicate impressions. Annotate a steady cold launch and one isolated reconnect, then compare stage order and ordinary session-authorized actions. Preserve D323, D342, query budgets and impression accounting. [Reconciliation path](../../../apps/android/app/src/development/java/com/ibeseech/app/feature/entry/DiscoveryScreen.kt#L627)

## Preparation verification

Both hosted origins reported ready on exact Build 19 on the D377 read-only recheck. Anonymous and malformed WebSocket and protected REST probes were denied as expected. The emulator still reported `1-dev-665a6b85df30`. The existing capture parser accepted the runbook UTC example and build stamp, rejected the expired window and kept capture off with the disabled flag. The Build 22 runtime and all migration artifacts were unchanged. Signed Founder verification remains pending normal owner authentication.

D377 changes the operational gate only. The exact Build 22 source, all 63 migrations and current hosted Build 19 remain the baseline for the next separately authorized diagnostic comparison. [Revised capture runbook](HOSTED_BUILD22_CAPTURE_RUNBOOK.md)
