# RT.4 Hosted Development Build 19 with real-time disabled

D358 records D092 acceptance of the hosted migration 63 execution evidence at `d6dcba505f1ed9cdb996952d25da1b92e3d1c137`. The owner authorized only Backend Version 1 Build 19 at `1dea7599da6db4db4595afba0e5608060401e765` with real-time disabled. [Decision register](../../DECISION_REGISTER.md) · [Migration evidence](HOSTED_MIGRATION63.md)

## Deployment

- Both origins served exact Build 18 at `f375648e64f203d14d1a59ebfa9265f56fe78fc1` with readiness and authentication available before the change. The TLS-verified Prisma status operation matched all 63 applied checksums with no pending, failed or rolled-back entries.
- Render displayed Auto-Deploy Off before and after deployment. In Environment, `Save only` changed the deployment pin. The private Render profile changed only the pin under D189. Real-time remained disabled with connection limit 24. The D192 shared budget and existing trusted ingress settings were preserved.
- The manually selected full SHA produced Render deployment `dep-dcaan3e8bjmc739fpj30`. Render reported **Deploy succeeded** and **Live**. The existing P6 media runtime check passed on the replacement worker. Both public origins reported exact Build 19 at 00:27:43 UTC and again at 00:27:50 UTC.
- Render first marked the new worker live at 00:27:38 UTC. The old worker `gnxxv` last served a logged request at 00:27:35.010 UTC. The new worker `t6sm6` started its listener at 00:27:32.795 UTC. Both origins again returned exact Build 19 and readiness at 00:33:57–58 UTC, after the conservative 360-second cutoff at 00:33:50 UTC. Retirement was verified using Render’s maximum shutdown window and the later origin probes. The available application logs did not show a direct old-worker shutdown event. [Render shutdown sequence](https://render.com/docs/deploys#zero-downtime-deploys)

## Verification

| Check | Observed result |
| --- | --- |
| Public API | Exact Build 19 and readiness on both origins. Auth and registration available. Anonymous session, Discovery and media issuance returned HTTP 401. Native WebSocket upgrade returned HTTP 404. |
| Member data | All 47 stable live fingerprints matched across deployment. Published Location policy and database role limits matched. Four accepted Current projections remain coarse. |
| Database | All 63 applied checksums matched again. Zero pending, failed or rolled back. Migration 63 remains owned by `ibeseech_migrator`, with pinned search path, member runtime execution and no execution for staff or PUBLIC. Forced RLS and the lease ACL remained in force. |
| Limits and policies | Role connection limits remained 2/4/4 for migration/member/staff. The approved Development profile retains 4000/4750/250/2000 ms statement/client/lock/idle limits. Build 19 did not change the database pool or deadline code. US-only, `LIMIT_USER=20` and the shared one-minute Free automatic/manual refresh verified. |
| Existing member and Android | One eligible existing session passed server-side Discovery and location authorization. In that existing normal Development session on the Pixel 10 Pro XL API 36.1 emulator, Discover rendered a profile and a protected photo, Search returned a result, and reopening Location Management displayed saved Current and Home. Android source was unchanged. The earlier Build 18 transient photo error recovered after one reload and did not recur when repeating the Search-to-Discover path on Build 19. |
| Signed Founder | After owner reauthentication, signed reads verified Location Management revision 2 with one-minute automatic and manual Free refresh under a shared allowance, Discovery Management revision 1, and the United States as the only published active market shown. All three checks were read-only. |

The checkpoint probes at 01:20:31 UTC confirmed exact Build 19, readiness, authentication availability and HTTP 404 for native WebSocket upgrades on both origins.

RT.4 remains **In Progress**. The corrected real-time activation and integrated hosted acceptance are separate checkpoints. [Sanitized results](HOSTED_BUILD19_DISABLED.json) · [Activation and rollback runbook](HOSTED_ADMISSION.md#deployment-and-rollback)
