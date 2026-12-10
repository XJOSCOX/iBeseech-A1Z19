# RT.4 D361 hosted timing and lifecycle follow-up

D092 partially accepts evidence at d32f857e164cb86fd5cd1693aa4623e825913bfb. The first owner run removed and returned the profile automatically in an estimated 5–10 seconds. The earlier repeat reported removal in about 2–3 seconds. These remain owner-observed results. [Prior evidence](HOSTED_ACCEPTANCE_FOLLOWUP.md)

## Hosted measurement

The owner installed normal Android Studio Development debug builds on the two designated phones and confirmed that Pause left Discover with no matching profiles and Resume restored the profile. The first cycle yielded Android timing markers. The read-only database sampler for that cycle was unavailable because automatic approval review timed out. The retry captured a separate cycle with both PostgreSQL and phone timing. The owner explicitly confirmed the empty view after Pause and profile reappearance after Resume. Build 19 remained unchanged.

The Development debug opt-in records fixed stage names and local monotonic run numbers. It emits no member, session, stream, request, token, photo, location, filter, payload or result identifiers. Start/finish on the Android REST path includes local dispatch and response handling. A Compose draw marker is app draw execution, not display-panel presentation. Run one reversible change at a time, with the viewer kept on Discover. The database sampler used aggregate revisions and clocks without retaining member rows. D192 authentication and D323/D342 protections remain in force.

Database capture is inferred from the original queue due time minus 250 ms. Commit is bracketed by capture and the first read that observes the committed revision. Both use one database clock. Separately, ADB midpoint calibration on the viewing phone had a 72 ms minimum round trip. PostgreSQL probes around the cycle took about 62–63 ms. The best midpoint estimates put the phone clock about 38 ms ahead of PostgreSQL. The table uses an approximately ±80 ms cross-clock margin, including observed offset variation, rather than presenting exact synchronized clocks. Neither bound includes physical panel scan-out. PostgreSQL commit timestamps remain disabled.

| Hosted interval | Pause during foreground/reconnect work | Resume with an active subscription |
| --- | --- | --- |
| Commit to dirty eligibility record | 1.11–1.56 s to mark creation | 0.28–0.40 s to mark creation |
| Dirty mark to viewer wire receipt, including eligibility delay and gateway scan | Approximately 1.08 s | Approximately 1.10 s |
| Wire receipt to live recheck entry | 293 ms | 261 ms |
| Live entry to REST start | 2 ms | 373 ms |
| REST start to decoded response | 400 ms | 708 ms |
| Apply to Compose draw | 89 ms | 173 ms |
| Candidate app-draw interval from commit | Earlier foreground-led draw approximately 2.23–2.84 s. Socket-led follow-up draw approximately 2.89–3.50 s | Approximately 2.81–3.09 s |

Pause's subscriber count briefly fell to zero and returned before dispatch. Before the commit, Android had queued a foreground signal and started an authoritative request. That request ran about 3.74 seconds and drew after the commit. A validated Sync invalidation also arrived, but its separate reconciliation drew later. The first observed post-commit projection in this repeat was therefore applied by foreground-triggered reconciliation. The device markers contain no projection identity and cannot prove which exact displayed frame the owner observed. The earlier D359 Pause with no observed dirty mark remains unattributed. This repeat can't retroactively label that earlier event.

Resume had one isolated, owner-confirmed appearance with a correlated commit bracket, dirty revision, received frame and app draw. No clean p50, p95, p99 or maximum can be inferred from one healthy sample. The Pause sample belongs to the foreground/reconnect cohort. Incomplete earlier cycles and the Android trace that recorded a retry without a paired database commit are separate. No Render cold start was identified in the paired samples. Server dirty-mark to wire currently includes scheduling, authorization scan and network, without an independent server send timestamp. REST wall time includes the network and server service time. The healthy 1–3 second target remains open.

The SQL capture, gateway and dirty-marker scheduling contribute to the measured windows. The client added its expected 250 ms coalescing and had additional readiness or capabilities work before the Resume query. Search's sequential rechecks can add wall time when a populated Search has many candidates. This run used Discover and did not exercise that path. The trace also records a separate retry path, which cannot be assigned to these paired saves. No fixed delay, load limit, database deadline, REST budget or host tier was changed based on these samples.

The aggregate last successful physical location refresh receipt stayed unchanged through the captured cycle. The aggregate exposure count rose by one following Resume. This does not isolate the impression to a specific pair or prove exactly-once accounting. The owner confirmed the screen transitioned from empty back to the profile. Filter, scroll and traversal parity still require scoped evidence.

## Remaining hosted checks and candidate corrections

The owner physically verified that D342 hides the photo behind the existing unavailable state after expiry offline. After reconnecting, the owner had to tap Reload. This establishes a recovery gap on the tested build. The current observer can discard a network change while Android's system controls cover the app, or ignore it while the previous request is still settling. The local candidate checks on foreground return and queues one recovery wake-up during an in-flight delivery. It requires fresh authorization and delivery before showing the photograph again. On the corrected normal Development build, the owner repeated the physical check with one photo. The owner reported that the photo disappeared before the 70-second offline interval ended and returned automatically about 2–5 seconds after reconnecting. The observation verifies both offline hiding and recovery on that run. It does not establish the exact time from lease expiry to hiding or a recovery latency distribution.

The original grouped lifecycle failure remains recorded. In the diagnostic rerun the grouped case failed before its first assertion with foreground true, two opens and one cancel, then passed by itself. The fixture installed its observer while the preceding activity could still contribute the process foreground state before the delayed stop. The fixture correction waits for the process to reach background before counting its own first open, retaining all existing open and cancel assertions. It does not change Android process or application behavior.

Both public hosted origins were ready on exact Build 19 and rejected missing or invalid upgrade credentials. Read-only Prisma status matched all 63 applied migration checksums. The capture observed active authorized subscriptions on the normal primary origin. Hosted authenticated secondary-origin admission, controlled rotation/revocation/supersession, per-account concurrency limits, unrelated-recipient suppression, and a mutation while the viewer is disconnected remain outstanding. Normal Android uses the primary origin. The local shared-ingress and protected replay fixtures from the prior checkpoint are separate evidence. Hosted fault injection for dropped GETs, privacy save replay, stale session deliveries and media removal also remains outstanding. The successful privacy saves in this run did not force a transport retry.

## Local validation

- Android Gradle tasks `:app:assembleDevelopmentDebug :app:assembleDevelopmentDebugAndroidTest :app:testDevelopmentDebugUnitTest :app:lintDevelopmentDebug :app:verifyDevelopmentDebugPermissions ktlintCheck` completed successfully. The JVM suite ran 182 tests with 181 passes, one existing skip and zero failures.
- The existing Pixel 10 Pro API 36 fixture passed both class orders after the lifecycle test correction (6/6 in each order). The final `adb shell am instrument` run of `DiscoveryMediaLeaseTest,RealtimeLifecycleTest` with the photo recovery candidate passed 6/6 in 30.942 seconds. The updated photo test restores connectivity while the app is stopped and confirms fresh protected delivery on resume. The earlier grouped failure remains documented above.
- The focused backend real-time `node --test` suite passed 24 tests. No backend or database changes were required for this follow-up.

Keep RT.4 In Progress. This candidate and follow-up await independent source review before any further hosted runtime change. The 1–3 second target requires additional healthy samples with enough repetitions for distribution estimates. RT.5, R3, UXP implementation and P8.3 remain gated.
