# Database migrations

This directory is the authoritative history for reviewed iBeseech database migrations. P4-T002 introduces the account, identity and admission migration. It has only been applied in a disposable local fixture. Hosted application requires a separate task and approval. [Schema and recovery](../../docs/P4_ACCOUNT_IDENTITY_ADMISSION_FOUNDATION.md). Follow the [database workflow](../../docs/PRISMA_DATABASE_SETUP.md#migration-workflow).

P4-T003A appends `20261129000200_configurable_registration_sessions`. Preserve the accepted T002 migration. This upgrade removes fixed admission slots and adds reservation, audit and durable session state. Hosted execution needs separately approved T005 scope. [Upgrade and recovery](../../docs/P4_CONFIGURABLE_REGISTRATION_AND_DURABLE_SESSIONS.md#database-upgrade).

P4-T004A appends the function-only `20261130000100_legal_discovery_routing` migration. No table, provider role, policy document or production data is added. [Ordered checksums and T005 recovery handoff](../../docs/P4_T005_MIGRATION_HANDOFF.md).

P4-T005 applied these three migrations in the listed order to hosted Development under D180. The three matching checksums and timestamps are recorded in `ibeseech._prisma_migrations`. [Hosted execution and history](../../docs/P4_T005_HOSTED_MIGRATION_EVIDENCE.md#execution-and-history).

P5-T001 appends `20261130000200_authorization_foundation` for the staff authorization and audit foundation. The migration contains no staff identities, live grants or package mappings. Local validation uses clean, populated P4 upgrade and restore targets. The hosted migration remains separately gated. [Task and validation](../../docs/Tasks/Completed/P5-T001.md)

P5-T002 appends `20261130000300_staff_gateway`. Provision the [dedicated staff database role](../security/staff-runtime.sql) on an authorized local fixture before applying the migration as the dedicated migration role. The staff executor can call the single protected staff entry point and cannot read credential tables directly. Migration and operator bootstrap remain separate. [T002 evidence](../../docs/Tasks/Completed/P5-T002.md)

P5-T003 appends `20261130000400_staff_administration` and P5-T004 appends `20261130000500_member_registration_admin`. Apply them in that order through the dedicated migration owner. The existing staff executor receives execute access to the protected entry points. The member executor and public roles receive no new authority. T004 preserves the existing admission functions and serializes publication on the same policy row. Hosted migration requires separate authorization. [T003 evidence](../../docs/Tasks/Completed/P5-T003.md) · [T004 evidence](../../docs/Tasks/Completed/P5-T004.md)

P6-T001 appends `20261130000600_onboarding_drafts` for private profiles, onboarding drafts and mutation receipts. The dedicated migration owner applies it after the P5 chain. The member executor receives only the protected onboarding function. Staff and public roles receive no profile authority. The migration seeds no data or publishing permissions and does not change existing accounts. [T001 contract](../../docs/Tasks/Completed/P6-T001.md)

Apply `20261130000700_enforce_onboarding_mutations` immediately after the draft migration and before starting the corrected backend. It replaces the protected function signature in one transaction, establishes the versioned SQL field policy and computes fingerprints inside the database. Existing drafts and receipts are retained. Use the corrected backend and migration together, with a reviewed backup and rollback boundary. Both migrations were validated locally and remain pending for any separately authorized hosted rollout.

`20261130000800_dating_preferences_location` adds protected preference drafts, replay receipts, ordinary dating location and a synthetic city catalog with a PostGIS geography index. Provision PostGIS in the `extensions` schema separately and grant the migration role schema usage before applying it. The migration does not install the extension or seed geographic data. The local fixture provisions PostGIS and seeds only synthetic cities. A future rollout must verify the extension namespace and privilege preflight before applying migrations.

`20261130000900_profile_media` adds forced-RLS media and processing-attempt records. Protected SQL enforces account ownership, quotas, upload expiry, leases, processing metadata, ordering, replacement and cleanup. The migration configures no object provider and stores no binary assets. [P6 deployment proposal](../../docs/P6_DEVELOPMENT_DEPLOYMENT_PROPOSAL.md)

`20261130001000_restricted_dating_location` adds the pinned PostGIS reference catalog and separate manual and device state. PostGIS remains a prerequisite. Use `pg_dump --no-unlogged-table-data` for application backups so device state and one-use challenges are not restored. Keep reference data and manual selections in approved durable backups. The migration seeds no catalog and activates no market.

`20261130001100_profile_privacy` adds forced-RLS member privacy settings, the owner preview, internal publication predicates and minimum audited local Founder Center onboarding status. No new staff grant, hosted access, real verification or discovery activation is included.

Migration 50 adds signed country Market Management draft and publication history to the existing Discovery market registry. It preserves every environment's active set at installation and grants neither runtime direct access. Existing market authorization remains effective before the first publication. The candidate requires separate hosted execution authorization.

Migration 63, `20261205000400_realtime_shared_admission`, adds one Development-only protected function for cross-worker WebSocket admission. It uses existing session and lease records and does not alter table definitions, stored data or the previous trusted/local entry point. Apply only after separate independent migration review and owner authorization. [Build 19 release handoff](../../docs/audits/RT_4/HOSTED_ADMISSION.md)
