# D384 durable full startup local candidate

D092 accepted the D383 design at `dc4e0ee49c414ea49efee89ca7bc0f1754932ffc`. The owner authorized migration 65 and the full startup candidate for local implementation. This record and its source commit are submitted for independent review. RT.4 remains In Progress.

## Implementation and authority

- Migration `20261210000200_durable_discovery_startup` has SHA-256 `c55c11fc4286dc5f58ac3cc734fdca67bae07798c5eb3df3cbe43cd341e874ac`. It adds a forced-RLS receipt owned by the authenticated session. A database-enforced transaction boundary prevents a pending claim from committing. The first traversal, impression, query budget, first-photo grant and finalized receipt commit together. Finalization derives its disposition and references from protected rows. Duplicate or stale attempts recover or fail closed. They cannot create another traversal or renew the original lease.
- The API serves `POST /auth/startup/v2` through the existing FoundationAdapter. It returns authenticated context, accepted location, capabilities, effective saved preferences, the first eligible Discovery projection and first-photo grant. It measures the complete serialized envelope against 16,384 bytes before allowing commit. The photo still requires a separate live content redemption. Existing startup session verification and the final response fence remain in force. There are no new configuration values, database deadline increases or additional pool connections.
- Android records the pending ordinal and operation in an encrypted, session-owned atomic journal before dispatch. Process recreation, token rotation and lost responses preserve the intent. A permission change may request a status-only abandonment. A confirmed unsupported endpoint can use context-first or legacy startup. An ambiguous response preserves the pending intent and suppresses an automatic second billable first page.
- Android uses the effective filters and page size encoded in the first traversal, keeps the existing navigation and session protections and gives first visible content priority. Authorized upcoming photos continue to use the bounded preparation path when a candidate is already available. The one-profile bootstrap does not start an extra paid page solely to prefetch a second photograph. Original lease deadlines, independent photo redemption and offline expiry remain governed by D342.

## Recovery and compatibility evidence

The following command ran the real Nest/FoundationAdapter and disposable PostgreSQL 17.12 with PostGIS 3.3. It installed the migrations in sequence through 64, fingerprinted that baseline, applied 65 using the test migration owner and checked protected state and the catalog after upgrade. The worker harness used committed Build 19 artifacts for compatibility. Collectors and worker sources are tracked alongside this report.

```powershell
node docs/audits/P8_2_R1_1/collect-schema-and-plans.mjs .tmp/d384-startup-atomic --startup-release
```

| Case | Observed result |
| --- | --- |
| HTTP response lost after commit | One committed receipt, one traversal, one impression, one grant and two ordinary budget units for page plus grant. Retrying recovered the same original lease without changing those counts. |
| Concurrent first attempts, duplicate recovery and process restart | Two independent processes and pools converged on the same receipt. A newly started worker recovered it. Conflicting operations and changed intent could not redeliver the protected result. |
| Incomplete, duplicate or rolled-back finalization | The deferred guard rejected a committed pending claim. The runtime role could not directly update receipts. Duplicate finalization failed, and rolling back provisional work left no accounting changes. |
| Rotation, revocation and recipient boundaries | The superseded credential was rejected. The rotated credential could recover its live session's receipt. A revoked session could not recover the result. Wrong-account redemption returned 404. A newly blocked member's projection and photo grant were withheld and content redemption failed closed. |
| Expiry, cleanup and continuation | Expired photo grant was withheld without replacement or charge. Bounded pruning preserved the ordinal floor, and abandonment could not resurrect an earlier attempt. The original cursor continued with the same page size and returned a distinct eligible profile. |
| Legacy upgrade compatibility | Exact Build 19 completed session restore, accepted location, Discover, grant and JPEG delivery on the upgraded disposable schema. Catalog checks found no unpinned protected search path, publicly executable protected definer, invalid index or unvalidated constraint. Protected baseline fingerprints matched. |

The endpoint bounds the final serialized response within the database transaction. The release fixture verified provisional SQL rollback and the earlier D382 prototype exercised oversize behavior. A post-change oversized HTTP fixture for the complete serving path remains unverified.

## Matched measurements

The final isolated HTTP fixture used one sample per path per condition, with the same synthetic session conditions, authorized first profile and test JPEG. The body byte totals cover the respective complete sequences. Delay was injected before each HTTP exchange to model network turn cost. The fixture did not measure hosted transit time or physical-device startup.

| Condition | Startup path | HTTP requests | Through first photo | Response body bytes |
| --- | --- | ---: | ---: | ---: |
| Loopback | Legacy | 6 | 168.4 ms | 10,150 |
| Loopback | Context-first | 4 | 166.6 ms | 10,244 |
| Loopback | Full | 2 | 152.1 ms | 10,396 |
| 120 ms injected per exchange | Legacy | 6 | 943.8 ms | 10,152 |
| 120 ms injected per exchange | Context-first | 4 | 695.6 ms | 10,244 |
| 120 ms injected per exchange | Full | 2 | 424.3 ms | 10,396 |

All six attempts succeeded. A fresh repeat with the same instrumentation again passed all six. Loopback measured 148.3 ms legacy, 143.6 ms context-first and 135.2 ms full. With 120 ms injected per exchange it measured 909.3, 652.3 and 385.4 ms respectively. The repeat recorded 13, 11 and 9 named protected calls, and 34, 26 and 21 total driver statements including transaction commands. Its two full transactions took 82.5 and 70.7 ms, with account-lock bounds of 77.0–81.0 and 65.6–69.2 ms. These samples establish request counts and sensitivity to the injected delay. They do not establish a first-attempt success rate or meaningful latency percentiles. Whole-harness CPU and RSS varied with fixture activity, and these samples do not establish a CPU or memory improvement.

In the earlier version with separate SQL finalization, one full transaction took 272.5 ms. Its estimated account-lock interval was 239.2–262.0 ms, around the existing 250 ms lock-wait boundary. Moving database-derived finalization into the same protected call as page and grant eliminated one database round trip under the lock. The final two healthy full transactions took 91.7 and 92.1 ms, with estimated account-lock intervals of 85.4–90.0 and 85.9–90.2 ms. These bounds span the completion or start of the protected claim through commit. The earlier slow sample's contributing activity was not fully attributed.

In the concurrent race the primary first attempt took 156.8 ms over HTTP with an 81.4–86.5 ms lock interval. The other worker took 246.6 ms over HTTP. Concurrent recovery took 113.6 ms over HTTP on the primary with a 69.4–72.2 ms lock interval, and 265.7 ms over HTTP on the other worker. Those remote HTTP durations include phases outside the account lock. The instrumented primary peaked at one checked-out and one queued connection for the matched fixture. Each independent worker retained its existing pool cap. The samples do not establish sustained peak-load or hosted tail behavior.

## Android and regression evidence

- The disposable account-admission fixture reported 28 configuration, 32 database and 164 backend tests passing, including a backup and restore of 10,000 synthetic accounts. It preceded the final one-call SQL change. After that change, the dedicated migration and real-adapter fixture passed, and 47 focused startup, real-time and retention backend tests passed.
- The Android targeted JVM suite passed 78 tests. ktlint, Android lint and the Development Debug, Benchmark and instrumentation builds completed. Two Compose integration tests passed on the existing API 36 Pixel emulator using synthetic test-only transport. They covered context-first first-photo priority and durable startup using the returned page and grant without a second page or grant request. An earlier instrumentation run had a binary mismatch between the installed Debug app and test APK. Matching rebuilds and reinstall resolved the mismatch, with app data retained.
- Two Perfetto cold starts of the optimized Development Benchmark app measured first frames at 543.4 and 462.7 ms. App CPU through the first frame was 280.8 and 219.9 ms, and main-thread CPU was 141.4 and 62.7 ms. These traces used the approved hosted Build 19 origin and contained no authorized first-photo marker. They do not establish successful legacy fallback or authenticated candidate launch timing. The matched optimized Android comparison, navigation frame and resource comparison, and first-attempt first-photo acceptance remain open. The isolated harness, synthetic Compose tests and emulator first-frame traces are separate evidence.

## Release boundary

Both approved hosted origins reported ready on exact Build 19 `1dea7599da6db4db4595afba0e5608060401e765` in read-only baseline checks. No hosted deploy, migration or policy change was performed. Hosted migration state remains at 63, with 64 and 65 local. Founder verification remains deferred. Independent source review and matched optimized Android release performance evidence remain outstanding. No claim is made that the 1–2 second first-photo objective has been met.
