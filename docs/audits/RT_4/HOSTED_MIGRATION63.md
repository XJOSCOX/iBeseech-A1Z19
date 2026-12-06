# RT.4 Hosted Development migration 63

D357 records D092 Development source acceptance of Build 19 at `1dea7599da6db4db4595afba0e5608060401e765` and validation at `e57649f2e00c4deca7e8dfd1fd1a58dd98af3949`. D092 separately accepted `20261205000400_realtime_shared_admission` with SHA-256 `e9a991d3077b7081d61ab30e75ce90d8b52733148d48ba18a42c2a809ae82a30`. Owner authority covered only that Development migration. [Decision register](../../DECISION_REGISTER.md) · [Exact candidate checksums](MIGRATIONS_BUILD19.sha256)

## Execution

- Both origins served exact Build 18 at `f375648e64f203d14d1a59ebfa9265f56fe78fc1` with readiness and authentication available and the native WebSocket upgrade returning HTTP 404. Render displayed Auto-Deploy Off. Prisma status verified all 62 previously applied Git digests and migration 63 as the sole pending artifact.
- The D357 function-only window kept the API running. The target routine was absent, Build 18 had no caller for it, and the database showed no live Development real-time leases or competing migration-role transactions. The SQL adds the routine and its execution grants in one transaction, so a location-writer drain or service suspension was unnecessary. [Execution scope](HOSTED_ADMISSION.md#migration-63-execution-scope)
- The fresh read-only snapshot at 2026-12-06 00:02:03 UTC was exported through the TLS-verified session pooler and secured with Windows CurrentUser DPAPI. Isolated restoration on an unnetworked PostgreSQL 17 container matched all 51 scoped protected fingerprints. Applying the exact approved artifact in the restore preserved them and passed the function authorization checks. The backup and raw fingerprints remain in ignored private custody. The schema archive excludes unlogged data contents and is separate from the Supabase Auth and Storage services.
- The initial local execution guard compared against a field omitted from its SQL result. It exited before invoking Prisma. Read-only recovery verified exactly 62 entries with zero failures, no entry for migration 63 and no new function. Correcting the local guard and revalidating both origins, transaction isolation prerequisites and all 47 live fingerprints cleared the halt. Prisma then executed only the approved migration as `ibeseech_migrator` and recorded one completed step at 2026-12-06 00:07:54 UTC.

## Verification

| Check | Observed result |
| --- | --- |
| Migration ledger | All 63 applied checksums match the pinned artifacts. Zero pending, failed or rolled back. |
| Member custody | All 47 stable live fingerprints matched the encrypted execution snapshot. Full fingerprints for scoped volatile records were checked within the isolated snapshot. Four accepted Current projections remain coarse. |
| Function authorization | Owned by `ibeseech_migrator`, `SECURITY DEFINER`, search path pinned to `pg_catalog, pg_temp`. The member runtime can execute and neither staff runtime nor PUBLIC can execute. Lease rows remain inaccessible directly to the member runtime. Forced RLS remains on the lease, account-session and accepted-Current tables. |
| Configuration | Migration/member/staff connection-role limits remain 2/4/4. The approved Development profile retains statement/client/lock/idle deadlines of 4000/4750/250/2000 ms and the existing D192 flag. US-only, `LIMIT_USER=20` and shared one-minute Free automatic/manual refresh verified. |
| Build 18 continuity | Both hosted origins still reported the exact Build 18 revision after execution. Readiness, authentication availability and disabled WebSocket probes passed. A protected database probe recognized one eligible existing session and authorized Discovery and location for it. Reciprocal pairs were outside this single-session check. |
| Android compatibility | The owner signed in on the Pixel emulator before execution. In the same normal Development session on the Pixel 10 Pro XL API 36.1 emulator after migration, Discover rendered a profile, Search rendered a result and Location Management displayed saved Current and Home. One transient photo load error recovered on one reload. No settings were edited. |
| Founder | After owner reauthentication, signed UI reads loaded Location revision 2 with the shared one-minute Free allowance, Discovery revision 1 and the published active US market. No policy mutations were made. |

RT.4 remains **In Progress**. Build 18 remains live with real-time disabled. Build 19 deployment requires separate authorization, followed by a separate activation decision and integrated hosted acceptance. [Sanitized measurements and verification](HOSTED_MIGRATION63.json) · [Deployment checkpoint](HOSTED_ADMISSION.md#deployment-and-rollback)
