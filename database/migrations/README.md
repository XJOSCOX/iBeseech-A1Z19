# Database migrations

This directory is the authoritative history for reviewed iBeseech database migrations. P4-T002 introduces the account, identity and admission migration. It has only been applied in a disposable local fixture. Hosted application requires a separate task and approval. [Schema and recovery](../../docs/P4_ACCOUNT_IDENTITY_ADMISSION_FOUNDATION.md). Follow the [database workflow](../../docs/PRISMA_DATABASE_SETUP.md#migration-workflow).

P4-T003A appends `20261129000200_configurable_registration_sessions`. Preserve the accepted T002 migration. This upgrade removes fixed admission slots and adds reservation, audit and durable session state. Hosted execution needs separately approved T005 scope. [Upgrade and recovery](../../docs/P4_CONFIGURABLE_REGISTRATION_AND_DURABLE_SESSIONS.md#database-upgrade).

P4-T004A appends the function-only `20261130000100_legal_discovery_routing` migration. No table, provider role, policy document or production data is added. [Ordered checksums and T005 recovery handoff](../../docs/P4_T005_MIGRATION_HANDOFF.md).

P4-T005 applied these three migrations in the listed order to hosted Development under D180. The three matching checksums and timestamps are recorded in `ibeseech._prisma_migrations`. [Hosted execution and history](../../docs/P4_T005_HOSTED_MIGRATION_EVIDENCE.md#execution-and-history).

P5-T001 appends `20261130000200_authorization_foundation` for the staff authorization and audit foundation. The migration contains no staff identities, live grants or package mappings. Local validation uses clean, populated P4 upgrade and restore targets. The hosted migration remains separately gated. [Task and validation](../../docs/Tasks/Completed/P5-T001.md)

P5-T002 appends `20261130000300_staff_gateway`. Provision the [dedicated staff database role](../security/staff-runtime.sql) on an authorized local fixture before applying the migration as the dedicated migration role. The staff executor can call the single protected staff entry point and cannot read credential tables directly. Migration and operator bootstrap remain separate. [T002 evidence](../../docs/Tasks/In%20Progress/P5-T002.md)
