# RT4-07 Hosted WebSocket Admission Compatibility

RT.4 remains In Progress. D356 records D092 acceptance of the disabled-mode rollback at `a9d614a047d8091243089164a0012436562e2b85` and authorizes a local Build 19 correction. Both hosted origins now serve Backend Version 1 Build 19 at `1dea7599da6db4db4595afba0e5608060401e765` with real-time enabled under D359 and migrations 1–63 applied. [Hosted Build 19 activation](HOSTED_BUILD19_ACTIVATION.md) · [Disabled deployment](HOSTED_BUILD19_DISABLED.md) · [Hosted Build 18 failure and rollback](HOSTED_ACTIVATION.md)

## Cause and admission policy

Build 18 always required a client address before session verification. The approved D192 configuration deliberately provides a common Development authentication budget with no client-address resolver. The gateway returned HTTP 403 for native upgrades on both hostnames before checking even a valid session. The candidate derives a separate, explicit real-time mode from the same validated authentication configuration. A missing mode or mismatched ingress fails closed.

| Admission mode | Required configuration and transport |
| --- | --- |
| Local direct | Local listener and the existing direct peer resolver. Forwarded addresses grant no authority. |
| Hosted shared Development | Approved Render service and D192 configuration, with both ingress selectors empty. A single approved Host and HTTPS ingress marker are required. Client-address headers have no bearing on admission or budgets. |
| Hosted trusted | Existing approved trusted ingress and successful address resolution. Missing, untrusted, duplicate or malformed attribution fails closed where the existing resolver requires it. |

All modes require the native Authorization header and exactly one `ibeseech.rt.v1` subprotocol. Browser Origin headers and unapproved hosted identities are rejected. Existing session proof, database ownership fencing, authorized subscriptions, per-message limits and the REST fallback remain in effect. The hosted checks rely on Render's approved HTTPS ingress boundary. The host header itself establishes neither identity nor trusted address attribution.

## Bounds and abuse resistance

| Scope | Enforcement |
| --- | --- |
| One shared-mode process | Four pending upgrades and a dedicated pre-authentication bucket with burst four and one token every five seconds. Both hostnames and all supplied address values share this bucket. It is layered with the existing 16-token process bucket. |
| Database use | The existing fair gateway scheduler admits one database operation at a time per process from the existing two-connection member pool. REST authentication uses its own rate controls. Invalid, spoofed and rejected transport requests do not consume REST allowance. The existing five-second handshake deadline, connection cap of 24, and frame, queue and outbound-byte limits still apply. |
| One session across processes | The existing database generation fence and maximum six successful admissions per session window continue to apply. Retired digests cannot authorize new generations or receive subsequent events. |
| One shared-mode account across processes | A database account lock serializes admission with session mutation and existing lease admission. The wrapper allows at most four live generations and blocks admission once the sum of successful admissions in still-open session windows reaches 12. Windows reset independently after 60 seconds. Disconnect and ordinary revocation release authority while retaining admission history until expiry. Closing a socket does not reset quota. |
| Overlapping workers | A second process gets its own pre-authentication budget, so the aggregate burst rises from four to eight and two processes can sustain at most 24 pre-authentication attempts per minute after their initial bursts. Each process retains one gateway database borrower and at most two member pool connections. Confirmed account and session limits remain common in PostgreSQL. |

The shared pre-authentication allowance is a process-level infrastructure control. A distributed flood can temporarily consume socket admission capacity and cause bounded retry responses. REST uses independent allowances, although general database or ingress exhaustion can affect both transports. The socket budget provides no basis for weakening D192 Production ingress prerequisites. Reconnect surges beyond approved Development capacity and sustained hostile-load testing remain P25 and Production gates.

The runtime role cannot read the forced-RLS lease table directly, and migration 60 exposes only session-scoped admission. A process-local account counter would reset on restart and multiply across workers. Migration 63 adds one Development-only protected wrapper over the existing records and indexes, with no new table, pool, schema data or change to the original function. It is owned by the dedicated migrator, uses a pinned search path and grants execution only to the member runtime among application roles. It requires separate independent SQL review and hosted execution authorization. [All 63 candidate checksums](MIGRATIONS_BUILD19.sha256)

## Migration 63 execution scope

Migration 63 only creates one previously absent protected function and sets its grants in the same transaction. It performs no table DDL, member or operational DML, backfill, renewal or replacement of a callable routine. Build 18 has no caller for the new function. Both origins must serve the exact disabled Build 18 revision, the Development live real-time lease count must be zero, and no other schema or deployment operation may run in this window. The dedicated migration identity stages only the Git-pinned chain and uses Prisma's migration serialization. The fresh encrypted backup and fingerprints use the same read-only PostgreSQL snapshot.

The required drain is limited to keeping real-time and competing schema changes inactive. Keep Build 18 serving REST and keep Render Auto-Deploy Off. An API outage and the location-writer drain used for migration 61 are unnecessary for this additive change. Ordinary session activity and retention can continue. Compare durable protected state live and compare full scoped fingerprints in the isolated restored snapshot. If a gate fails, stop at the recorded ledger state and reconcile under the existing recovery procedure before any other hosted action. [Hosted recovery procedure](HOSTED_RELEASE.md#rollback)

## Deployment and rollback

1. D357 separately accepted and authorized migration 63. The disabled Build 18 baseline, 62-entry hosted ledger, backup and restore were verified before applying only `20261205000400_realtime_shared_admission` using the dedicated migration identity. The hosted ledger and function boundary passed verification under the function-only window. [Execution evidence](HOSTED_MIGRATION63.md) Migration SHA-256 is `e9a991d3077b7081d61ab30e75ce90d8b52733148d48ba18a42c2a809ae82a30`.
2. After separate Build 19 deployment authorization, keep Render Auto-Deploy Off and use **Save only**. Set `APPROVED_DEPLOY_SHA=1dea7599da6db4db4595afba0e5608060401e765`. Replace the Build 18 pin only after separate authorization. Set `REALTIME_ENABLED=false` and keep `REALTIME_CONNECTION_LIMIT=24`. Preserve the current D192 flag, empty trusted ingress selectors, database deadlines, member pool cap, US-only market, `LIMIT_USER=20` and location policies. Sync only the applicable private Render profile under D189 when the authorized change is staged. Manually deploy the exact commit and verify worker retirement, both origins, readiness and REST continuity.
3. Obtain separate activation authorization. Change only `REALTIME_ENABLED=true` using **Save only**, then deploy the same Build 19 commit manually. On both origins verify authenticated native subscriptions, invalid and retired sessions, independent REST, account limits and recipient privacy. Use the normal Android Development build for authorized hosted acceptance. Measure hosted Discovery commit-to-render time with the designated accounts. [Android acceptance](HOSTED_ANDROID_CHECKLIST.md)
4. If real-time fails with healthy REST, use **Save only** to restore `REALTIME_ENABLED=false` and redeploy the same exact Build 19. If the backend itself must be rolled back, manually redeploy Build 18 at `f375648e64f203d14d1a59ebfa9265f56fe78fc1` with real-time disabled. Migration 63 can remain safely installed because Build 18 does not reference the new routine. Leave existing member state and the previous migrations intact. [Hosted Release](HOSTED_RELEASE.md)

## Validation evidence

- The archived Build 18 regression returned HTTP 403 on both hostname fixtures before invoking session authorization. The direct hosted probes later returned exact disabled Build 18, HTTP 200 readiness and HTTP 404 on the upgrade path at both origins.
- `npm test` passed 28 configuration, 17 database and 120 API tests, including 24 gateway tests. Five opt-in fixture cases were skipped. The enabled disposable PostgreSQL coverage included reciprocal Discovery, protected media, Location Management, role isolation and assurance.
- Backend TypeScript checking and workspace lint passed. Android source is identical to the approved Build 18-era client. Android Development assemble, lint, formatting and merged-manifest checks passed. The forced JVM rerun reported 177 passed and one skipped out of 178 cases. No emulator or physical Android acceptance was run for this backend correction.
- The loopback multi-process integration uses the real Development authentication configuration with synthetic identities and the dedicated database runtime role. Its PostgreSQL transport runs with certificate verification against the disposable fixture certificate. It supplies the approved Render Host and HTTPS marker at the isolated ingress boundary. It does not reproduce the provider proxy, network variability or member-to-member commit-to-render latency.

### Exact source and measured results

Backend Version 1 Build 19 candidate `1dea7599da6db4db4595afba0e5608060401e765` was verified on a clean schema and on an exact 62-to-63 upgrade. All 63 staged Git checksums matched and migrations 1–62 matched the Build 18 Git bytes. The upgrade preserved the protected member fingerprint. Both rehearsals used PostgreSQL 17.12/PostGIS 3.3 and verified the forced-RLS lease table, runtime-only routine grant, pinned search path, and absence of invalid indexes, public definer routines or unvalidated constraints.

Exact Build 18 and Build 19 both passed authenticated REST, one eligible Discovery result and saved Current after evidence expiry. Build 18 rejected both hosted-mode upgrades before authentication. Build 19 in disabled mode returned 404 at both upgrade routes, and enabled mode established authenticated subscriptions on both approved hostnames. Separate serving processes admitted four concurrent generations for one account and refused the fifth. The account and session limits held across reconnects, revocation and expiry. Rotated and revoked sockets closed with code 4401. A saturated process returned six 429 responses while an ordinary REST session read returned 200. A database activity snapshot observed three member-runtime connections across the four test workers. The configured limit remains two per process and the focused blocked-admission regression observed one gateway database operation at a time.

| Local measurement | Samples | Median | Min–max |
| --- | ---: | ---: | ---: |
| Successful native WebSocket handshake | 14 | 15.18 ms | 8.32–30.79 ms |
| Protected SQL admission round trip | 22 | 3.39 ms | 2.84–10.08 ms |

Measurements include loopback and driver overhead. They do not measure peak pool usage, memory, hostile-load capacity or hosted Discovery commit-to-render latency. D357 accepted the Build 19 source and separately authorized migration 63. D358 accepted migration execution and authorized the disabled Build 19 deployment. D359 authorized corrected activation. Independent activation review and integrated hosted Android acceptance remain open. [Measured samples](BUILD19_VALIDATION.json)
