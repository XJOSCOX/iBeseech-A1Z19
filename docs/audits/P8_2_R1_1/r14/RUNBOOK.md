# Build 17 hosted Development release and rollback runbook

This runbook is prepared under D333. Independent review, final owner acceptance and separately authorized execution precede any hosted migration or Render deployment.

| Item | Exact preflight value |
| --- | --- |
| Current Build 16 | `1f984298b232f8bc892170fc8a02ea49e1ac0b3c` on both approved origins |
| Build 17 candidate | `7c85330423a29f6213ffb4c05f755a1eda1cb1e9` |
| Migration 57 | `20261204000300_discovery_delivery_performance` |
| Migration 58 | `20261204000400_discovery_operational_retention` |
| Migration 59 | `20261204000500_credential_attempt_budgets` |
| Migration checksums | [Exact SHA-256 manifest](migration-manifest.json) |
| Hosted policy | US only, `LIMIT_USER=20`, Free automatic/manual one minute with a shared allowance |
| Render policy | Keep approved Development binding, TLS, roles and existing database deadlines, including statement 4,000 ms and client 4,750 ms. Existing registration-binding key is present and matches the authorized local Development profile. |
| Backup | Snapshot at 2026-12-04 17:26:03 CST. DPAPI CurrentUser encrypted archive SHA-256 `4b265a201cd5714bf5f9838ce33c183a631caf335a82a4d83efb000620f3fa11`. Isolated restore and rehearsal passed. |

## Authorized execution order for a later turn

1. Recheck both origins for exact Build 16, readiness and authentication availability. Match all 56 existing ledger checksums and the exact three pending files to the manifest. Refresh the encrypted execution snapshot and restore it in isolation before any hosted mutation. The R1.4 preflight archive and protected hashes remain local in the ignored R1.4 evidence directory. The logical dump uses `pg_dump --snapshot` inside a repeatable-read, read-only snapshot, app schema only, with unlogged table data excluded. Preserve the existing scoped TLS and role checks. Where applicable, compare fresh snapshot counts and hashes with this preflight while allowing ordinary committed activity.
2. With separate owner execution approval, use the TLS-verified dedicated migrator and the Git-pinned Prisma configuration, following the accepted Prisma environment procedure. Inspect `prisma migrate status` before deploying migrations, then use `prisma migrate deploy` against the approved migration URL. Confirm all 59 applied checksums and zero pending, failed or rolled-back rows. Recheck role boundaries, data fingerprints, private saved-location behavior, market and policy. Build 16 can serve during the schema upgrade, with its original credential guards.
3. With separate Render activation approval, set the existing private `APPROVED_DEPLOY_SHA` to the exact Build 17 candidate. Use Render's manual exact-commit deployment. Preserve the approved registration capacity, scopes, existing keys, policies and deadlines. R1.4 made no profile or Render changes. Confirm both origins publish exact Build 17, readiness, existing member/session transport and the supported Android request contracts. Verify signed Founder access and bounded maintenance using approved evidence. Retain owner device acceptance where required.
4. Coordinate cutover or rollback at the ingress/routing boundary to avoid assuming that overlapping Build 16 and Build 17 instances share the durable credential limit. The verified exact binaries coexist on the migrated schema, and Build 17 shares its durable limit across its own processes and mixed session-key versions. Build 16 can successfully reach the password provider after the Build 17 limit is exhausted. If continuous durable enforcement is required through overlap, use the existing separately authorized auth availability controls until old workers are retired or the corrected build is restored. Record any temporary limitation that the owner authorizes.

## Application rollback

Use the existing separately approved emergency and deployment procedures to stop admitting work and drain Build 17 before routing members to Build 16. The shutdown sequence owns pending HTTP, media and retention work before/through dependency disposal. Bounded idempotent SQL sweeps and credential windows remain safe on the upgraded schema. If shutdown reaches its deadline, confirm the old process is no longer serving before retrying worker operations. Do not downgrade the database or restore the recovery backup merely to revert the application binary. Preserve all 59 applied migrations, explicit member settings, audit history and active policies.

A separately authorized exact Build 16 rollback uses the baseline SHA and unchanged scope and verifies readiness and normal existing-member/Android traffic on the 59-migration schema. **Build 16 does not call the protected credential claim**. Its local/provider limits remain effective, while the cross-process durable guarantee is absent for requests that reach Build 16. The isolated rehearsal demonstrated this on overlap and after rollback. Decide whether to pause credential entry points during rollback using the existing authorized controls. Restore coordinated Build 17 to recover the durable guarantee. Ordinary session-key rotation keeps the existing binding root unchanged. Any root custody replacement follows the accepted drained-window procedure, with separate authority.

Keep previously documented provider-managed backup/PITR verification, P25 representative scale, approved data retention and Production gates open. [Hosted preflight](hosted-preflight.json) · [Binary and Prisma rehearsal](release-rehearsal.json) · [Credential lifecycle and shutdown controls](../../../Tasks/Completed/P8.2-R1.3-D.md#credential-attempt-lifecycle-follow-up)
