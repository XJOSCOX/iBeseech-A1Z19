# Build 20 hosted Development deployment

D369 records D092 acceptance of release-readiness evidence at `8c16227abd77f6c2739a99b68123f4a05e4a373f` and the owner's authorization for exact Backend Version 1 Build 20 at `479e1176faa53f53e11775d18f14d7de37cbd443`. Build 20 was deployed and rolled back after authenticated startup failed. RT.4 remains In Progress. [Approved deployment and rollback runbook](HOSTED_BUILD20_RUNBOOK.md)

## Deployment and integrity

- Both approved origins reported exact Build 19 and readiness before the cutover on December 10, 2026 at 22:02:36 UTC. Public availability and anonymous access rejection matched the baseline.
- Render showed Auto-Deploy Off on the existing Oregon service. The Build 19 pin, real-time enabled, connection limit 24 and the shared D192 mode matched the approved configuration. Trusted ingress and proxy CIDR fields were empty.
- Synchronized only `APPROVED_DEPLOY_SHA` in the ignored private Render profile under D189. Used **Save only** in Render and then manually deployed the exact commit. Render reported deployment `dep-dcdi4njncjis738718h0` live. Both origins first reported the exact Build 20 revision and HTTP 200 readiness at 22:08:17 UTC.
- A TLS-verified, read-only database comparison matched the 63 applied checksums against both pinned Git trees. There were no pending, failed or rolled-back migrations. All 47 stable protected fingerprints matched the encrypted preflight snapshot. No migration or data repair ran.
- Role isolation and limits matched. Migration 63 retained the dedicated owner, pinned search path, member-only execution and the forced-RLS private lease table. The statement, client query, lock and idle transaction deadlines retained 4000, 4750, 250 and 2000 ms. The existing binding key commitment, connection settings, US-only market, `LIMIT_USER=20`, and the shared one-minute Free location refresh remained in force.

## Verification

| Check | Result and evidence |
| --- | --- |
| Public origin and access boundary | Both origins returned exact Build 20 and readiness. Email authentication and registration availability were enabled. Anonymous startup, session restore, Discovery and protected photo authorization returned 401. Native upgrades with missing and invalid bearer credentials returned 401. |
| Existing authorized Android flows | The designated physical launch reached the session screen with an HTTP service-unavailable error before Discover. The new context path failed its hosted acceptance. The post-launch checks were not completed on Build 20. |
| Real-time | The existing gateway was enabled on both origins. An authenticated upgrade or subscription requires a designated session. A two-account propagation check stays in the RT.4 campaign. |
| Signed Founder reads | Not run on Build 20 before rollback. |
| Android build | `gradlew.bat :app:assembleDevelopmentDebug` passed, including merged permission and UTF-8 resource checks. The normal Development APK was built. |
| Emulator timing | Three cold launches on the Pixel 10 Pro XL emulator produced TTID of 1,033.5, 1,164.3 and 1,027.9 ms. These runs reached public authentication availability without restoring a session. No first-photo marker was observed. They are excluded from authenticated startup timing. |
| Physical startup and responsiveness | One failed owner-reported launch. No completed first-photo timing, first-attempt success rate or navigation comparison can be reported. The timed series was paused. |

## Physical observation method

Run normal `developmentDebug` on the designated physical Android device. Sign in normally and leave Discover selected with an eligible profile available. Record three process-cold launches by using Android **Force stop**, keeping app data and the saved session, and then tapping the launcher icon. Measure from the visible tap to the first complete authorized card with its photo. Mark any retry, empty result, photo failure or lack of completion. Use the stable connection for all three trials and check Discover, Search and the return to Discover once. A repeated launch is unnecessary after a run is captured with usable evidence.

Compare with the prior owner video estimates of approximately 4 seconds for the cleanest Build 19 launch and 8–9 seconds for launches with profile or photo failures. Those samples begin at the visible launch animation and do not prove process state or matched conditions. Report the Build 20 sample count, first-attempt outcome and observed range separately. The 1–2-second target remains open until measured. [Build 19 video comparison](../UXP_STARTUP_OPTIMIZATION.md#startup-profile-and-first-photo-error-recovery)

The healthy returning-member sequence is one authenticated startup context, then the initial Discovery page, protected grant and protected photo content. Compare actual request order and response codes before the first-photo draw. Distinguish intentional socket reconciliation after the first draw and legacy fallback from redundant startup calls. Correlation IDs belong in private captures. No profile content, credentials or raw request IDs belong in Git. [Private request correlation](../UXP_STARTUP_BUILD20.md)



## Hosted failure and recovery

At 4:11 p.m. CT (22:11 UTC), the owner reported “This service is temporarily unavailable” on the session screen. Render logged six HTTP 503 `SERVICE_UNAVAILABLE` responses for POST requests between 22:11:25 and 22:11:52 UTC, spanning 337–741 ms of application processing. The log deliberately masks protected route names. The report and the redacted time window establish the failure, but without the mobile response correlation ID, the server log cannot uniquely identify each device request. No photo or Discovery latency conclusion follows from this blocked startup.

The exact Build 19 pin was restored using **Save only** in Render, and the private profile was synchronized. Render's specific-commit picker displayed only ten newer commits. The previous real-time-enabled deployment `dep-dcabjovlk1mc739mpap0` matched the exact approved Build 19 and its rollback confirmation showed no configuration changes. Used that artifact to recover. Render marked recovery deployment `dep-dcdi8ddbedkc7398dd30` successful. Both origins reported exact Build 19 and ready at 22:15:45 UTC. They passed again at 22:21:53 and 22:21:56 UTC, after the runbook's conservative six-minute retirement window. Direct termination of the Build 20 worker was not exposed in the available provider evidence. Real-time stayed enabled with limit 24, D192 stayed enabled, and Auto-Deploy was left Off. After rollback, the 63 checksums and all 47 protected fingerprints matched again. No schema, policy or member data repair was performed. After recovery had been submitted, the owner directed the remaining work toward diagnosing the failure in the test-only environment.

## Reproduction and local correction

The release-readiness loopback fixture used bare Fastify with its handler timeout disabled. Replacing it with the actual production HTTP adapter reproduced HTTP 503 for a normal authenticated startup POST using a synthetic account. The configured Fastify handler timer registers an incoming-message close listener. Node emits this close event after a fully consumed body even while the response remains writable. The adapter aborts the request signal and clears its timer. The startup controller interpreted that signal as a client disconnect and rejected the request before the final owner check. This reproduces the observed failure mode independently of device speed, the database provider and the Render network.

The local correction checks response ownership rather than the incoming body's lifecycle. It keeps the startup deadline on the response using the existing configured HTTP timeout and clears it when the response closes. The handler still owns any in-flight database work and preserves the final current-account, session and access-digest check before exposing metadata. Tests exercise actual HTTP body completion, the existing deadline after body receipt and a genuine client disconnect. The fixture confirms that timeout and disconnect do not allow the final protected database read. No Android source, schema, database deadline, rate limit, protected photo policy or release identity was changed for this local correction.

The focused backend run passed 20 tests. The full API suite initially reported 124 passes, one opt-in skip and one failure when Node fetch rejected an ephemeral harness port as disallowed. The full rerun passed 125 tests with the same opt-in skip and no failures. Targeted ESLint and formatting passed.

This correction requires independent review and separate hosted approval. The original first-photo target, protected photo failure attribution and hosted signed acceptance remain open.
