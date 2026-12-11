# D382 startup round trips and Android scheduling

D092 accepts D381 evidence at `99b9524c70be5a9b722ad33cff13ff9cbf82a2ad`. Migration 64 and the Android custody correction are accepted for continued local validation. The 64th migration is unapplied in hosted Development. D382 authorizes an isolated full-metadata prototype and measured improvements to Android preparation. [D381 evidence](SESSION_OBSERVATION_STARTUP.md)

## Cold connection and saved preferences

The returning-member traces used the optimized Development variant, the same owner-authorized Pixel 10 Pro XL emulator session and exact hosted Build 19. Two baseline and two candidate cold starts used privacy-safe Perfetto markers. The connection marks identify fixed stages only. They carry no address, hostname, request body, credential, member identifier or media data. Recording requires an active trace.

| Connection interval | Observations |
| --- | --- |
| Enqueue to application interceptor | 0.3–3.2 ms |
| DNS for new connections | 1.4, 63.1, 2.6 ms |
| TCP connect until TLS starts | 22.4, 20.9, 23.9 ms |
| TLS | 510.4, 650.0, 508.5 ms |
| Connection acquisition after connect callback | 0.3, 2.8, 1.0 ms |
| New connection total through first request headers | 537.4, 764.5, 541.7 ms |
| Reused connection through request headers | 0.6 ms in one observed startup request |

The expensive interval was inside OkHttp's TLS callbacks. That interval includes peer handshake and local security work. These traces do not separate the peer, network and local validation costs within TLS. No dispatcher queue bottleneck was observed for these requests. Android process and client construction precede the measured enqueue interval. Existing HTTPS origin checks, TLS validation, redirects, deadlines and retries were preserved. The existing pool already makes successfully reused connections cheap. The evidence supports removing round trips more directly than introducing a preconnect request. [Trace implementation](../../../apps/android/app/src/development/java/com/ibeseech/app/feature/entry/EntryAuthApi.kt)

The saved Dating Preferences request occupied 441 and 187 ms of the two baseline capabilities-to-page intervals. Its saved age range is an actual filter input, so removing the wait without preserving that value would change membership shown. Cold Discover now starts a bounded, authorized read while capabilities load under the existing session owner. The read cannot replay a pending write. The first page still applies the latest available saved age only when enabled and allowed by the returned policy and tier, and an explicit age filter still takes precedence. If capabilities do not allow the default, preparation is canceled. A cold load with unknown policy can therefore begin one read that it later abandons. Search, pagination, live reconciliation and existing seeded startup retain their previous scheduling. [Discovery coordination](../../../apps/android/app/src/development/java/com/ibeseech/app/feature/entry/DiscoveryScreen.kt) · [Preference editor](../../../apps/android/app/src/development/java/com/ibeseech/app/feature/entry/DatingPreferences.kt)

| Perfetto milestone, ms | Baseline cold launches | Candidate cold launches |
| --- | ---: | ---: |
| First displayed frame | 445.4, 412.1 | 898.0, 541.3 |
| Capabilities body end to first page dispatch | 484.6, 282.9 | 18.7, 74.9 |
| First Discovery projection frame | 9,472.4, 3,068.6 | 5,476.3, 2,831.1 |
| First authorized portrait draw | 11,171.3, 3,961.8 | 6,969.4, 4,215.2 |
| Traced startup, restore, Location, capabilities, preferences, page and grant dispatches through portrait draw | 9, 7 | 8, 9 |

All four sessions reached the first authorized portrait. Some traces include a second restore, page or grant. The counts exclude WebSocket messages and protected photo content transfer. Request success status and first-attempt reliability are not established by the frame timings. The preference read overlapped capability loading in both candidate traces. The candidate shortened the specific scheduling gap, while two sequential emulator runs per variant are insufficient to establish an end-to-end startup or frame improvement. Build 19 uses the legacy fallback after the unsupported context probe. No full metadata route was available on the hosted app. [Perfetto query](../UXP_STARTUP_TRACE.sql)

## Isolated full metadata prototype

The prototype is registered only by the disposable FoundationAdapter test fixture on loopback. It does not add an API or Android production route. The regular context handler runs first with its original budgets, legal/permission routing and final authority check. The trial uses a fresh preliminary observation, then a single bounded database transaction for the initial eligible page and first-photo grant. Each protected routine authorizes against its own live conditions. The normal content GET independently redeems the lease using the unchanged API, storage stream and D342 expiry. The prototype never sends photo bytes inside metadata.

A one-profile window uses the existing page routine, ranking, snapshot and cursor. Continuation takes the same window, effective filters, selected scope and policy revision. When there is no explicit age and the current capabilities permit it, the trial resolves the saved preference through the protected preference routine. The page's revision must still match capabilities before the transaction commits. The 16 KiB serialized JSON cap is checked inside the transaction, and an oversize response rolls back the page, quota, impression and lease changes. Context-only outcomes also obey the cap. Replay of the same operation is rejected before a second paid query. The disposable server has a bounded lifetime attempt table and rejects further attempts at capacity. A hosted design still needs a reviewed durable decision for commit ambiguity, retry across workers/restarts and response-loss recovery. A future Android integration must prove lease deadline accounting, scope ownership, and the complete authorization and cancellation matrix before release. [Prototype and tests](full-bootstrap-prototype.mjs)

The first completed A/B run used the actual adapter, PostgreSQL 17.12/PostGIS 3.3, unchanged deadlines, locally rehearsed migration 64 and synthetic profiles and JPEG bytes. Both paths used one-profile windows and the same explicit age filter. Timings start at first request dispatch and stop at fully received authorized JPEG, including real protected database work and local HTTP. The extra-delay cohort adds 120 ms before each exchange in the client harness. It is a controlled sensitivity check, with no emulation of TLS, loss, radio scheduling or geographic routing.

| Cohort | Context first | Full metadata |
| --- | ---: | ---: |
| Loopback through first JPEG | 298.7, 179.6 ms | 168.2, 155.2 ms |
| Loopback with 120 ms per exchange from launch of the flow | 795.7, 695.1 ms | 425.2, 434.8 ms |
| HTTP exchanges including redemption | 4 | 2 |
| Main metadata body | 8,825 bytes | 10,059 bytes |
| Total response body bytes through JPEG | 10,242 | 10,327 |
| Member pool checkouts on measured path | 11 | 9 |
| Protected SQL calls on measured path | 11 | 10 |
| First-attempt fixture successes | 4/4 | 4/4 |

The two-connection member pool peaked at two during the entire test with one queued checkout. Shared process CPU and RSS readings varied with scheduling and garbage collection and do not establish a resource saving. These small samples indicate a materially shorter path when network round trips are costly. They cannot establish Android launch-to-draw, hosted first-attempt reliability or a representative capacity gain. The final repeated run measured 220.9 and 149.9 ms for context and 154.1 and 147.5 ms for full on loopback. In the injected-delay cohort it measured 646.9 and 648.5 ms versus 401.8 and 388.0 ms. All eight startup sequences in that run completed on the first attempt. The final fixture saved an age range through the normal authorized preference route, applied it through the protected bootstrap read, resumed the same-size cursor, rejected a changed window and cross-account lease redemption, and preserved budget, impressions and leases on oversize or duplicate intent.

## REST observation and protected media

The REST trial substituted observation only for the first owner lookup of the real, authenticated photo-grant route in the disposable fixture. The grant routine retained its independent live check and account lock. Two pairs per mode entered an exact owner lock held for approximately 100 ms. All four requests in each mode succeeded. With the original read, total samples were 142.2–225.4 ms and the lock-bearing owner lookup was 103.8–110.6 ms. With observation, totals were 131.7–163.9 ms and preflight was 1.0–1.5 ms. Each pair still had two waiters on the same account lock. The remaining wait moved to the downstream live grant SQL. The repeat measured 134.9–187.2 ms with locked preflight and 131.0–166.5 ms with observation. The tested result supports continued evaluation of bounded preflight reuse but does not demonstrate reduced contention at the required authorization boundary. No ordinary REST authorization mode was changed.

The prototype checks the projected first photo against the exact media ID in the grant. It preserves live selected-scope authorization at grant and at redemption. This does not prove equivalence of narrower SQL across policy, geography, blocks, relationship/privacy changes or replacement attempts. Both paths keep the accepted projection and independent live protected delivery. No media SQL or migration was changed.

## Reproduction and verification

Build the local API with `npm run build:api`, then run `node docs/audits/P8_2_R1_1/collect-schema-and-plans.mjs .tmp/d382-full --full-bootstrap`. The harness binds loopback and uses a disposable database with the exact 63-to-64 local rehearsal. Initial test attempts exposed a fixture response-lifecycle assumption and the real restore budget. The final paired cohorts respect the existing deadline and request budget. Android `developmentDebug` and optimized `developmentBenchmark` assembly, Android lint, Kotlin formatting and 77 targeted JVM tests passed. The disposable regression fixture passed 28 configuration, 32 database and 164 backend tests, plus synthetic backup restoration. Scoped fixture lint and formatting passed. Retain the raw traces and local fixture output outside version control.

## Release boundary

D092 accepted the D382 Android correction and isolated bootstrap evidence at `33b8a2b9707500ed585f1d5c3c521ecd2c1f91a9`. D383 submits the durable startup receipt design for review before protected SQL implementation. [D383 design](DURABLE_STARTUP_RECEIPT_DESIGN.md)

The exact two-request prototype remains isolated. The Android scheduling candidate and diagnostic markers are for review. Both hosted origins remained ready on exact Build 19 with real-time enabled. All 63 applied migrations and local migration 64 remain unchanged. Founder verification is deferred. RT.4 remains In Progress. [Hosted baseline custody](BUILD22_DIAGNOSTIC_EXECUTION.md)
