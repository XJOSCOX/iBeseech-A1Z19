# RT.3 targeted independent review follow-up

D092 requested corrections to Android candidate ac965ba9cfdc5e3369b7f01f932ec4bc9dfba60b and validation commit 56ef262a85c54817867f62efec207496bef2309a. Corrected Android candidate d0b378801a109e3f071be218e321a98f8844d5d5 remains Awaiting Review. The backend wire contract is still the accepted Build 18 revision 0d09e1aba412ff17be0f28b12fe3ed4cce316297. [Initial evidence](REPORT.md) · [RT.1 recovery and lifecycle contract](../../RT_1_ARCHITECTURE.md#android-connection-lifecycle)

| Finding | Disposition |
| --- | --- |
| RT3-01 | Confirmed. The eighth consecutive failure stopped all automatic reconnects for the existing owner. A monotonic session-custodied schedule now reserves one recovery attempt per minute after the initial backoff sequence. The actual interval is the greater of the local schedule and a validated server retry deadline. Background, unvalidated networking and credential expiry suspend or cancel scheduling. Network handoffs cannot claim another reserved slot early. Unsupported capability still parks on REST for the session. |
| RT3-02 | Confirmed. Inline feature awaits delayed ingestion, other scopes, protocol errors and session revalidation. The socket reader now routes parsed messages to ordered, bounded queues, one per subscribed wire scope. Each handler keeps its ten-second deadline. Account receipts and synchronization controls remain ordered even when the synthetic Discovery scope is waiting on REST. A socket rejection can start authoritative session verification while unrelated feature work is pending. RT.3 registers no live Discovery or member interaction handler. |
| RT3-03 | Confirmed. Total attempt duration could reset the failure budget before synchronization. The health clock now starts only once requested subscriptions are synchronized or resumed from a stored server acknowledgement and the connection has received its welcome. A fresh durable boundary needs the protected REST result, sync.complete, and the matching server acknowledgement. A stalled or failed boundary can no longer stand in for 30 seconds of healthy service. |
| RT3-04 | Existing controls verified. Native authentication stays in the upgrade Authorization header, the build requires an approved HTTPS origin, and the client cancels wrong subprotocols and invalid input. Redirect suppression now also sits explicitly on the socket client used by the transport. The outbound check includes the proposed frame before enqueue. A scoped feature work handle checks session, validated network, socket, registration and its active deadline immediately before applying feature results. The manager separately fences cursor, deduplication and ACK changes. |

## Slots and overload recovery

The accepted v1 protocol exposes account and sync. Each active scope has one serial worker and up to eight parsed messages waiting behind it. One additional worker slot per scope lets a replacement start while the old handler is winding down. The two slots per scope are shared across sockets, accounts and foreground ownership changes, so a slow canceled callback cannot accumulate an arbitrary number of workers. Retiring a handler cancels its queue and worker and prevents old results from writing state. Discovery REST reads must suspend during I/O, and future handlers must apply state through the work handle after a suspended read. A handler must avoid synchronous work on the shared serial dispatcher.

The socket input retains its 16-entry buffer and 16 KiB message check. The socket and scope queues have separate bounds. If either queue saturates or a scope has no worker slot, the client closes the attempt and enters the public retry schedule. It retains only a server-acknowledged cursor and uses replay or protected REST to repair missing state. Scope failure does not falsely acknowledge an event. The per-scope queues are in memory and carry parsed v1 envelopes. The existing OkHttp pre-listener message assembly limitation still applies.

## Verification scopes

The Android validation is local. Wire testing uses exact Build 18 and migration 60 against disposable PostgreSQL. Production WSS handshakes, physical-device and long-duration resource measurements remain separately gated. Hosted Backend Build 17 with 59 migrations remains the accepted baseline. The follow-up preserves the initial API 36 Compose slot-table teardown failure and its subsequent passing focused and grouped reruns as recorded in the original candidate. The scope of those reruns is limited to the exercised test cases.


## Focused regression evidence

- RT3-01 drives eight consecutive failures with an injected monotonic clock, then observes the 60-second probe and a longer 120-second server deadline. The original foreground owner recovers, reconciles against REST and acknowledges a subsequent ordered receipt. A canceled in-flight probe keeps its reserved slot.
- RT3-02 holds the synthetic sync reconciliation open while the account scope processes two ordered durable receipts and can begin session verification. A separate fixture saturates eight queued scope slots and verifies that the connection recovers without ACKing queued work or inventing a cursor.
- RT3-03 advances elapsed attempt time during repeated reconciliation failures. Retry growth continues past 30 seconds of total attempt duration. Sending sync.complete without the matching server checkpoint is insufficient. After synchronization and 30 healthy seconds, the next failure uses initial backoff again. A healthy connection also releases its reserved recovery slot on network handoff.
- RT3-04 verifies a real loopback upgrade redirect and header custody, exact subprotocol rejection, canceled inbox saturation, and a clean replacement transport. Separate manager fixtures cover credential expiry during a non-cooperative callback, sign-out and account switching, handler replacement with queued work, stale stream addresses, malformed and oversized input and late callbacks. The existing lifecycle and media tests cover activity recreation, background disconnection, D323 state continuity and D342 leases.

The Android offline Gradle run executed 176 test cases, with 175 passes, one opt-in wire-fixture assumption skip and no failures. Both Development builds, lint with zero errors, ktlint, resource encoding and merged-manifest permission checks passed. The opt-in wire test passed separately with its fixture enabled. The final grouped instrumentation runs passed 13 cases each on API 29, 30 and 36. Two assumptions per group skipped the opt-in network and two-pass process scenarios. API 30 and API 36 restored the synthetic sessions in separate seed and restore invocations. An additional API 36 invocation passed validated Wi-Fi-to-cellular handoff. The final grouped runs had zero failures. [Instrumentation outcomes](review-instrumentation.json)

The synthetic two-receipt burst completed in 5.16 ms while the unrelated sync callback stayed blocked. This host-JVM sample includes the test's 5 ms acknowledgement-observation polling, fixture scheduling, parsing and local ACK enqueue. It does not measure per-event CPU or Android frame latency. The slot and message caps are implementation bounds. Retained Android memory and full-device CPU impact were not measured.

Local commands are the same Gradle and SyntheticAuthRunner checks as the initial report. The final backend fixture used a fresh output directory with IBESEECH_RT3_ANDROID_FIXTURE=true and the existing --rt-upgrade option. [Validation commands](REPORT.md#validation-commands)


## Build 18 and resource measurements

The disposable fixture applied the exact 59-to-60 upgrade using migration SHA-256 10b8e33f02e6d6673499a6671f384b8ef37023d5ddc9dc7d9eed4a85803f5c4d. Builds 17 and 18 passed readiness, protected session, location, capability and Discovery probes against the resulting schema. Build 18 delivered a synthetic committed signal in 1,015.98 ms and closed the revoked session's socket. Android completed the protected REST read and sent sync.complete, then received and acknowledged durable revision 1. [Application compatibility](review-build-compatibility.json) · [Wire sample](review-wire.json)

| Host-JVM observation | Initial candidate sample | Corrected candidate sample |
| --- | ---: | ---: |
| Start through first sync.complete sent | 1,121.32 ms | 1,152.08 ms |
| Mean per parse, 10,000 envelopes | 4.73 μs | 4.83 μs |
| Transient JVM heap delta across parse batch | 51,380,224 B | 51,380,224 B |
| Idle sample | 32.65 s | 32.62 s |
| Idle WebSocket bytes, client/server | 6/2 B | 6/2 B |
| Idle application frames / reconnects | 0 / 0 | 0 / 0 |

The two runs were isolated loopback samples taken at different times. The heap delta reflects allocation and GC in the parser sample. The timing comparison and raw heap measurements cannot establish production latency, device memory use, or the exact cost of the additional parsed queues. The foreground recovery cadence was checked with a controlled clock. Real sustained outage behavior still needs integrated and physical-device acceptance. [Initial comparison sample](android-integration-candidate.json)

The tested Development application SHA-256 is fcc6839e3bff9ee40627b48ab295b29846939c080f17dc63fa21a3693a3d7649. The instrumentation build SHA-256 is 9c507db3d79c5568f48dcf3b13a9ee2e1f7230050a7c8b4704a415b45ffdccb4.
