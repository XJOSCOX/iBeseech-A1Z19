# D381 session observation and Android startup

D092 accepts the D380 runtime correction at `85ef790f5c3c02df0fc6b1379562b380965b0083`. The two observed D378 PostgreSQL 55P03 failures remain confirmed. Causes of the other historical 503s remain unconfirmed. [D380 evidence](SESSION_LOCK_RELIABILITY.md)

## Session authorization and migration 64

`20261210000100_session_access_observation` adds one SECURITY DEFINER routine. Migration SHA-256 is `77edfee3ad6118ffb1c91c04f794070e34c1c56a7189f8f0a9cac624f23c3054`. It accepts a session UUID, approved environment and at most four unique versioned access digests. The backend derives those digests with the configured active and previous keys. Raw tokens and provider credentials do not enter the routine. It reads a single session row by primary key and returns only current owner, matching digest and an observation outcome. The dedicated migrator owns the function with a pinned search path. Only the member runtime role gains execution. Existing table grants and forced RLS remain in place. [Migration](../../../database/migrations/20261210000100_session_access_observation/migration.sql)

Only WebSocket preflight uses this observation. It replaces the redundant preliminary account lock while keeping the same Read Committed Prisma transaction, member pool, acquisition and operation deadlines. Access expiry, wrong scope and stale digests fail closed. Idle, absolute or reservation expiry is sent through the existing locked recheck so that a lazy revocation still occurs if appropriate. The atomic gateway admission independently locks and rechecks the current session, matching digest, account restriction status, routing, expiry and existing connection allowances. Sign-in, rotation, sign-out, final REST startup verification, and protected Location, Discovery and media checks retain their original locking paths. No client contract changed. [Preflight service](../../../apps/api/src/auth/member-session-service.ts) · [Gateway](../../../apps/api/src/realtime/gateway.ts)

The exact 63-to-64 disposable upgrade checked all prior migration bytes against D380, compared protected fingerprints, and found the observation routine to be the sole schema change. Catalog assertions checked ownership, pinned path and runtime-only grants. The fixture exercised wrong digests, malformed arrays, wrong environment, revoked and expired sessions, expiry fallback selection, account restrictions and stale observation after credential rotation. A same-account second-device fixture rejects cross-session digests and admits the unaffected device after rotating the first. Actual TCP WebSocket admission confirmed an active lease; protected REST and native gateway admission retained fail-closed lock outcomes under deliberately held locks. The SQL fixture tests rotation and restriction after observation at the database boundary. The simultaneous same-account lane overlaps native admission with startup, restore, Location, Discovery and media. It does not isolate every cross-instance rotation timing. [Fixture](startup-dependencies.mjs)

## Baseline and candidate measurements

The paired adapter uses the exact D380 source as baseline, the local candidate and exact Build 19 as a rollback control, all against identical upgraded schema and disposable PostgreSQL 17.12/PostGIS 3.3. It uses synthetic member data, a synthetic JPEG source behind real grant/redemption SQL, and the existing member pool capped at two connections in this fixture. Build 19 completed legacy restore, Location, Discovery, protected media and native WebSocket checks against migration 64. The context-first URL returned the expected HTTP 404 and the legacy fallback succeeded.

In the first successful paired run, all nine concurrent first attempts per runtime reached the JPEG. Concurrent median was 202.6 ms for D380 and 194.9 ms for the candidate, with ranges of 150.6–243.0 and 167.5–224.7 ms. Same-account socket time was 30.9 → 30.4 ms. The preliminary socket lookup changed from one locked `read_sessions` transaction to one lock-free observation transaction and the number of HTTP requests was unchanged. A held lock still caused gateway admission to return the existing temporary failure in about 257 ms. Variance and local scheduling make these times unsuitable as a hosted speedup forecast.

The explicit held-lock pair measured 253.9 ms and SQLSTATE 55P03 for the D380 preliminary read and 2.9 ms for the successful candidate observation. Candidate atomic admission still waited about 258 ms and failed closed while the lock remained held. The corresponding normal concurrent medians were 199.8 and 195.8 ms. The candidate removes a preliminary lock attempt, while protection at the required atomic boundary remains. A repeat with the second-device fixture measured 254.0 → 2.9 ms for the preflight, 188.0 → 194.5 ms for the concurrent median, and 256.2 → 255.8 ms for the blocked atomic admission. All nine first attempts in each runtime again reached the JPEG. The normal latency comparisons have mixed results.

### Media SQL evaluation

Local outer execution of grant and redemption was approximately 25–32 ms each in the paired run. The source and nested plans confirm that `discovery_media_asset` runs the full single-target projection, then checks the authorized media list and fetches the selected media. A target-only path could avoid the display label, highlights, lifestyle JSON, and serialization of the entire image list. It must still execute reciprocal and verification eligibility, entitlement, policy, selected-origin geography, privacy and blocks; preserve disclosure synchronization and query-budget effects; and independently select the exact media and attempt at both issue and redemption. D342 and every lease check remain unchanged.

The current source retains the full projection. The paired observations do not establish parity for a narrower branch across policy publication and rollback, selected origins, races, and visibility changes. Variation in identical media SQL across the three runtimes is not evidence of a media speedup. [Production projection source](../../../database/migrations/20261205000300_live_discovery/migration.sql#L438) · [Exact media selection](../../../database/migrations/20261202000500_reciprocal_discovery/migration.sql#L372)

## Android startup

`restoreUsing` previously decrypted stored credentials in one custody operation and immediately repeated the read in `current` before the first HTTP dispatch. The candidate validates the already-loaded immutable record under custody. Expired access still uses the existing rotation mutex and rereads the latest credentials before rotation. The final read after the response, owner cancellation and replacement-account fencing remain. A focused Android regression observes one read before dispatch and one afterward. [Session custody](../../../apps/android/app/src/development/java/com/ibeseech/app/feature/entry/EntrySessions.kt) · [Regression](../../../apps/android/app/src/test/java/com/ibeseech/app/EntryAuthTest.kt)

Two baseline and two candidate force-stop cold starts used the R8 profileable Development variant, the same signed-in Pixel 10 Pro XL emulator, exact hosted Build 19 and the existing Perfetto query. The ordinary Development Debug APK was restored without clearing data. Server and Android clocks were not combined.

| Perfetto interval, ms | Baseline launches | Candidate launches |
| --- | ---: | ---: |
| Launch to first displayed frame | 473.2, 290.3 | 518.2, 543.5 |
| Launch to first HTTP dispatch | 656.1, 374.2 | 715.9, 682.8 |
| Restore coroutine start to first HTTP dispatch | 40.2, 22.6 | 17.6, 17.0 |
| First dispatch to request headers | 615.9, 554.9 | 574.3, 541.4 |
| Capabilities body end to first page dispatch | 446.8, 173.3 | 378.9, 518.3 |
| Launch to first authorized portrait draw | 5,310.2, 4,037.2 | 4,438.6, 5,063.0 |
| Traced startup, restore, Location, capabilities, page and grant requests through draw | 7, 8 | 6, 8 |

The HTTP counts exclude photo content transfer and WebSocket frames. All four launches drew authorized portraits. One baseline launch showed a transient first-page error and automatic retry. Additional page and session requests also appear without an attributed retry in other launches. These small sequential emulator cohorts did not reproduce the earlier 2,017 ms before dispatch. They show that the custody interval shrank, while launch-to-frame and launch-to-photo did not reliably improve. No first-frame or first-photo speedup is claimed. [Perfetto query](../UXP_STARTUP_TRACE.sql)

On Build 19 the startup probe returns 404 before the app restores the legacy session, so the traces do not measure deployed context-first startup. After legacy restore, the Location and capabilities requests continue to provide mandatory route and policy inputs. Capabilities setup runs before filters and page dispatch, and the portrait grant follows authoritative page application. Current traces measure those intervals but cannot fully separate dispatcher scheduling, Keystore custody, Compose work or concurrent real-time reconciliation. No change was made to eligibility, readiness gating, refresh allowances or portrait deadlines to shorten those gaps.

## Regression and reproduction evidence

- Run `npm run build:api`. Compile the pinned D380 and Build 19 source archives with the matching workspace dependencies into `.tmp/d381-runtime/d380/apps/api/dist` and `.tmp/d374-runtime/build19/apps/api/dist`. Run `node docs/audits/P8_2_R1_1/collect-schema-and-plans.mjs .tmp/d381-observation-review --session-observation` for the isolated upgrade, authority tests and FoundationAdapter comparisons.
- The disposable account-admission fixture passed 28 configuration tests, 32 database tests and 164 backend tests with no failures or skips. Its backup/restore test preserved a synthetic 10,000-account census and tested forced RLS.
- The Android Debug and optimized Benchmark assemblies passed, along with 73 targeted JVM tests, Android lint and Kotlin formatting. The Perfetto cohort used these builds and the already authorized emulator session. Permission, real-time and cancellation checks draw on the focused JVM suite. No new physical-device or hosted candidate authorization test is claimed.
- Both hosted origins remained ready on exact Build 19 `1dea7599da6db4db4595afba0e5608060401e765` and rejected unauthenticated WebSocket admission. The prior hosted database ledger evidence remains authoritative. [D378 hosted evidence](BUILD22_DIAGNOSTIC_EXECUTION.md)

## Release boundary

D092 accepted D381 at `99b9524c70be5a9b722ad33cff13ff9cbf82a2ad`. Migration 64 and the Android custody correction are accepted for continued local validation under D382. Hosted execution remains gated. [D382 trial](FULL_BOOTSTRAP_TRIAL.md)

Hosted Build 19 and the 63 applied migrations remain in service. Migration 64 and the backend and Android corrections remain local candidates for independent review. No deployment, hosted write, infrastructure or deadline change occurred. Founder verification remains deferred and RT.4 remains In Progress. Raw Perfetto traces and synthetic execution output remain private.
