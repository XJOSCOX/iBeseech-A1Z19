# RT.3 Android real-time foundation

This report records the initial candidate and its measurements. The latest targeted review and corrected candidate are documented separately. [RT3-01–RT3-04 follow-up](REVIEW_FOLLOWUP.md)

D349 closed RT.2 at 7b4be34ce462fc60e52240789801b891929e0dc0 and authorized RT.3. Android candidate ac965ba9cfdc5e3369b7f01f932ec4bc9dfba60b introduces a reusable client with only the foundation account handler enabled. The existing authoritative account REST read establishes the initial synchronization boundary and can verify socket session rejection. No member feature subscribes to Discovery changes in this candidate. The independent review and owner acceptance are pending. [RT.2 closure](../../Tasks/Completed/RT.2.md) · [Protocol](../../RT_1_PROTOCOL.md)

## Runtime and source inventory

| Source | Responsibility |
| --- | --- |
| Android development entry, EntryApplicationRuntime and EntryNavigation | One application-scoped owner. Existing entry session verification provides authority after authentication. Process lifecycle and Android validated default-network callbacks determine socket ownership independently of rendering and navigation. |
| Android development entry, EntrySessions and EntryAuthentication | Publish verified credentials from existing custody, reuse its generation and cancellation controls, use one token rotation owner, and perform the existing read-only session verification. Credential replacement, sign-out and definitive rejection retire the old socket. |
| Android development entry, realtime/RealtimeProtocol.kt | Typed v1 envelopes, size and shape checks, and contract encoding for subscriptions and checkpoints. |
| Android development entry, realtime/RealtimeTransport.kt | Existing OkHttp trust model, approved Development HTTPS origins, Authorization header upgrade at /auth/realtime, no credential URLs, exact subprotocol negotiation, bounded callback queue, and cancellable socket. |
| Android development entry, realtime/RealtimeConnectionManager.kt | Multiplex account and sync scopes, fence connection and handler ownership, bound retry and memory, reconcile REST before acknowledging a new durable boundary, retain the server-acknowledged cursor in memory, and recover missed history. |
| Android app build and version catalog | Development dependency on lifecycle-process at the existing AndroidX lifecycle version. No manifest permission changes or new private environment values. |
| RealtimeConnectionTest, RealtimeLifecycleTest, RealtimeBackendFixtureTest | Deterministic protocol and ownership fixtures, actual Android process lifecycle instrumentation, and optional host-JVM OkHttp integration against the isolated backend. |

The runtime reconnects with the replacement credential from existing custody. It does not independently refresh credentials. Loss of foreground, validated network, or session authority cancels the old transport. Activity recreation reuses the process owner. A genuine process restart starts without a replay cursor and looks up the current REST boundary. The process lifecycle library coalesces brief activity transitions, including recreation. An absent route or unsupported protocol stays on REST for the current session. Exhausted transient retries remain on REST until an ownership edge. Socket handling stays outside navigation, presence, GPS acquisition and location refresh allowances. [Process lifecycle contract](https://developer.android.com/reference/androidx/lifecycle/ProcessLifecycleOwner)

## Client bounds and configuration

The Development client accepts the two existing approved API origins on TLS port 443 and verifies the v1 server subprotocol. A handshake has an eight-second welcome deadline and a feature operation has a ten-second reconciliation or delivery deadline. The connection stops at the earlier credential or session deadline. Reconnects use bounded exponential backoff and jitter with a 250 ms floor, 30 s cap and eight unsuccessful attempts per ownership run. Accepted server retry instructions extend the delay, up to the existing 120 s policy, using monotonic time. The client adds no periodic scheduler, REST polling loop or client-originated heartbeat.

The client checks a 16 KiB message cap before parsing, rejects binary input, limits parsing depth, bounds the inbox at 16 entries, checks the outgoing queue against a 32 KiB ceiling, and retains at most 256 recent delivery IDs and eight retired addresses. A full inbound queue cancels the connection for safe recovery. The 256 KiB inbox UTF-8 payload budget is an estimate from the caps. It does not measure Java string, parser, WebSocket reader or TLS allocations. OkHttp delivers an assembled message before the listener can reject it. The accepted gateway's message cap also protects normal operation. Production origin activation, hostile transport load testing and physical network behavior remain separately gated.

An account stream can acknowledge durable receipts only after valid ordering and successful delivery. Gaps and unknown stream epochs trigger authoritative recovery. Cursors only advance upon a valid server acknowledgement. Pending callbacks cannot acknowledge or mark delivery after session, socket, network or feature ownership changes. The feature implementations in later phases must preserve those fences around any writes to their own state. Revisiting a boundary uses a protected REST read. Neither a transient REST failure nor a definitive loss of session causes a successful sync.complete.

## Isolated Build 18 and measurements

The build used for the backend fixture is 0d09e1aba412ff17be0f28b12fe3ed4cce316297. The accepted migration 60 SHA-256 is 10b8e33f02e6d6673499a6671f384b8ef37023d5ddc9dc7d9eed4a85803f5c4d. The local PostgreSQL 17.12/PostGIS 3.3 fixture upgraded the exact 59-migration prefix to 60. The inherited application probe verified Build 17 and Build 18 readiness, session, location, capabilities and one eligible Discovery result against that schema. It also published and received a synthetic Build 18 signal and observed revocation close the socket. The Android JVM probe used actual OkHttp and protected REST on the loopback fixture to synchronize, receive and acknowledge a committed synthetic event. [Application compatibility](local-application-compatibility.json) · [Candidate sample](android-integration-candidate.json) · [Earlier samples](android-integration.json) and [repeat](android-integration-repeat.json)

Time to eligible socket and completed REST synchronization on the candidate was 1,121.32 ms. Two earlier samples were 1,124.92 ms and 1,133.31 ms. The candidate averaged 4.73 μs per parsed envelope, and earlier samples averaged 4.10–5.28 μs. The candidate heap delta was 51,380,224 bytes across the full parse batch. During 32.65 s of measured idle time the server sent two WebSocket bytes and the client sent six, consistent with one empty server ping and masked pong. No application frames or reconnects were observed in the interval.

The raw Android samples record time from starting the manager through connection establishment and protected REST boundary completion. The parser sample executes 10,000 typed receipt parses and includes the assertion and runtime overhead. Its before/after heap reading is transient JVM heap movement, affected by GC. It is neither retained memory nor Android PSS. Idle bytes are the TCP proxy's application-facing counts, without TLS or IP overhead or startup frames. Each sample observed one connection and zero reconnects under steady conditions. Controlled JVM cases separately exercise restart, network handoff and backoff. This fixture does not establish mobile TLS handshake latency, long-duration retained memory, background battery consumption or production-scale behavior.

## Validation commands

Run the Android offline Gradle checks from `apps/android`.

```text
gradlew.bat --offline :app:assembleDevelopmentDebug :app:assembleDevelopmentDebugAndroidTest :app:verifyDevelopmentDebugPermissions :app:testDevelopmentDebugUnitTest :app:lintDevelopmentDebug ktlintCheck --console=plain
```

Run the isolated application and wire regression with `IBESEECH_RT3_ANDROID_FIXTURE=true`. The opt-in JVM probe uses temporary fixture credentials and loopback. Use a fresh output directory.

```text
node docs/audits/P8_2_R1_1/collect-schema-and-plans.mjs .tmp/rt3-wire-release --rt-upgrade
```

Device checks use the existing targeted SyntheticAuthRunner suites on disposable API 29, 30 and 36 emulator snapshots. Run `adb -s <fixture-serial> shell am instrument -w -r -e class <class-list> com.ibeseech.app.dev.test/com.ibeseech.app.SyntheticAuthRunner`. The results apply to emulator and host-JVM fixtures.

## Regression results and remaining checks

Offline Gradle completed 163 of 164 JVM cases with one expected assumption skip for the opt-in backend fixture. The wire run enabled that fixture and passed separately. The Development and instrumentation builds, lint with zero errors, ktlint, UTF-8 validation and merged-manifest permission check passed. Ten targeted manager tests include concurrent foreground/network ownership, credential replacement and definitive revocation, account switching during late callbacks, malformed and oversized input, ordering gaps and duplicate events, handler replacement, missed and expired replay, REST failure, retry deadlines, REST fallback and stalled credential expiration.

The grouped runs passed 13 cases each on API 29, 30 and 36, with two assumption skips per API and zero failures in the final runs. Five additional invocations passed. The grouped tests cover process lifecycle, navigation, protected media lease expiry and invalidation, authorization handling and Discover/Search/profile UI continuity. The grouped runner skips the opt-in Wi-Fi handoff and two-pass process-restoration methods. Seed and restore passed as separate invocations on API 30 and 36. The API 36 network handoff passed with validated Wi-Fi and cellular available. An earlier opt-in invocation had no active network because the isolated emulator was still in airplane mode. The initial API 36 grouped run hit an AndroidX Compose slot-table teardown crash during a protected-photo test. The impacted class passed separately and the full focused group passed on repeat. The reruns do not establish a general Compose fix. [Instrumentation case outcomes](instrumentation.json)

Physical-device reconnect, OEM behavior, long-duration process memory and battery, deployed TLS/reconnect and integrated Discovery synchronization remain for later acceptance.

## Scope and release boundary

The release candidate is Android-only. Build 18 and migration 60 remain local and unapplied to hosted Development. Hosted Build 17, all 59 applied migrations, US-only market, LIMIT_USER=20, the shared one-minute Free location refresh allowance, current storage and infrastructure were outside the mutation scope. The synthetic Foundation handlers do not implement live Discovery, persistent location behavior or any interactions. RT-LOC, RT.4, RT.5, R3 and P8.3 remain outside this approval. P10 retains the Cloudflare R2 messaging storage evaluation and existing Supabase profile and verification storage is preserved.


The tested Development app SHA-256 is 3cf5321438228ea320ef8dc253f7115074a079bc84829fbb586cbdea0000fa84. The instrumentation build SHA-256 is 43bf315a9d0c6292d415e9ab37915005a415e4878d2e9f987f3ed1aa6ebcbaf6. RT.3 validation used local builds.
