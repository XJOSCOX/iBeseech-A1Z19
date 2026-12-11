# D378 Build 22 diagnostic window and recovery

D092 accepts the D377 procedure and startup attribution at `e6a6b6367ba628b7abd1ef96c024a3d270f2b915`. The owner authorizes one controlled diagnostic window on exact Backend Version 1 Build 22 `53a1abffdc06bc1ad5fd9467eb174e9d1ae6b53c` and recovery to exact Build 19 `1dea7599da6db4db4595afba0e5608060401e765`. The authorization requires signed Founder verification and all preflight checks before the clock starts. [Approved runbook](HOSTED_BUILD22_CAPTURE_RUNBOOK.md)

## Preflight completed before owner sign-in

- Both approved API origins reported exact Build 19 and readiness. Anonymous session, Discovery and media requests and anonymous or malformed-bearer WebSocket upgrades were denied. The legacy runtime returned 404 for the context-first route as expected. No authenticated diagnostic trial was started.
- Installed Android identity was confirmed through package metadata on the Pixel 10 Pro XL emulator. The normal `developmentDebug` artifact and installed package `com.ibeseech.app.dev` both reported `1-dev-665a6b85df30`. No reinstall, app-data reset or credential extraction was needed.
- Read-only hosted Supabase preflight verified all 63 applied checksums with zero pending, failed or rolled-back migrations. A new encrypted snapshot recorded 47 protected fingerprints. The runtime and staff role caps remained four each and the migration role cap remained two. Forced RLS, shared admission function ownership and execution grants matched the approved boundary. The private profile retains D192, real-time enabled with limit 24, a US-only market, `LIMIT_USER=20`, the 4,000/4,750/250/2,000 ms database deadlines and the shared one-minute Free refresh settings. Four accepted Current records remain coarse.
- The exact Build 22 runtime and all migration artifacts are unchanged. The local Render profile remains pinned to Build 19 with capture disabled and both qualifier values blank. The live Render controls and protected snapshot must be rechecked at the authorized start if operator handoff delays execution.

## Pending start conditions

The available Founder session requires normal owner sign-in. Signed Location, Discovery and Market Management rollback reads must succeed before the operator sets T0. Browser control remains with the owner for the sign-in. Deployment dashboard recheck follows that handoff. The 14-minute clock has not started, no hosted settings have changed, and the single diagnostic deployment authorization remains unused. No internal dependency sample or new attribution is claimed. RT.4 remains In Progress.
