# Prisma Database Setup

## Workspace and versions

P3-T005 uses the private `@ibeseech/database` workspace at `database/`. It pins Prisma CLI, Client and PostgreSQL adapter to **7.10.1**, and `pg` and its types to **8.23.1**. The repository uses Node.js **24.22.3**, npm **11.19.1**, TypeScript **6.0.3** and Node 24 types **24.19.4**. Prisma 8 is a release candidate, and its CLI and PostGIS extension documentation describe a different toolchain. Use the pinned local CLI from the root lockfile. [Prisma release status](https://www.prisma.io/docs/orm/release-status) · [Prisma 7 database driver](https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/database-drivers).

| Location | Ownership |
|---|---|
| `database/prisma7.config.ts` | Sole Prisma CLI config and migration target gate |
| `database/prisma/schema.prisma` | Authoritative schema with PostgreSQL datasource and client generator |
| `database/migrations/` | One versioned migration history |
| `database/src/` | Server-only client lifecycle, config access and Development inspection |
| `database/tests/` | Local non-network configuration and lifecycle tests |
| `database/generated/client/` | Ignored generated client, which currently has no model delegates |

No model or seed directory is needed at this stage. The schema starts with one file. If it outgrows that file, evaluate Prisma's schema-folder support in the same workspace and preserve the single config and migration history.

## Connections

The existing centralized configuration validates `DATABASE_URL` for runtime and `DIRECT_DATABASE_URL` for migration. Keep the private root `.env` ignored and untracked. The read-only inspection loads that file programmatically, constrains its targets to the dedicated Oregon Development project's Supavisor endpoints and emits redacted metadata only. The certificate is public trust material in ignored `local-config/supabase-ca.pem`. Load it for the current process as `NODE_EXTRA_CA_CERTS`; the Node driver validates the certificate and hostname. Never disable verification to work around a trust error. [Supabase TLS](https://supabase.com/docs/guides/platform/ssl-enforcement) · [Node certificate configuration](https://nodejs.org/download/release/v22.16.0/docs/api/cli.html#node_extra_ca_certsfile).

| Purpose | Observed or intended strategy |
|---|---|
| Runtime URL as entered | Shared IPv4 transaction pooler on 6543. It accepted a read-only transaction and an unnamed parameterized query under verified client-to-pooler TLS. |
| Future persistent Prisma runtime | Use the shared IPv4 session pooler on 5432 with a separately authorized least-privilege runtime credential. The generated Prisma client passed a read-only query on this candidate, using the session URL in memory without editing the local file. The centralized factory declines the shared transaction endpoint for Prisma. The URL's `pgbouncer` marker does not configure `pg` prepared statements. |
| Migration URL | Shared IPv4 session pooler on 5432. It accepted a read-only transaction and reused a named parameterized statement under verified client-to-pooler TLS. Retain it for future migration authority unless a verified direct connection is adopted. |
| Direct connection | Free direct endpoint requires IPv6. Validate actual Windows/Render reachability, certificate trust and role access before switching. |

Both endpoints reached PostgreSQL **17.12** and the expected database. PostgreSQL reported `pg_stat_ssl.ssl = false` for the backend sessions, so only client-to-pooler TLS is verified. Confirm provider-side network and encryption requirements before using sensitive data. The dashboard previously showed 60 pooler client connections on Nano and PostgreSQL reports `max_connections=60`. Treat these as separate limits. Start with at most two driver connections per app instance, bound connect and idle waits, and budget for replicas, workers, operator tasks and provider-reserved capacity. Avoid a pool per request. The client factory can be a single injected NestJS service with explicit startup and shutdown. [Supavisor connection limits](https://supabase.com/docs/guides/database/connecting-to-postgres/pooling-and-limits) · [Prisma pool behavior](https://www.prisma.io/docs/orm/v7/prisma-client/setup-and-configuration/databases-connections/connection-pool).

When the restricted runtime credential is authorized, copy the **Session pooler** string into `DATABASE_URL` privately, retain TLS settings, and keep the migration URL separate. P3-T005 leaves the existing connection candidates intact. Keep the Data API disabled.

## Privileges and RLS

Both configured connection paths authenticated as the bootstrap role. It was a database owner authority with `BYPASSRLS`, role and database creation rights, and no per-role connection limit. Keep it out of application runtime. P3-T005A addressed application access by using a dedicated namespace with independent roles and restrictive defaults. It preserved the provider-managed public-schema grants and verified that the application roles cannot access provider data. See the [security setup](DATABASE_SECURITY_SETUP.md).

The catalog showed public-schema USAGE and no CREATE for `anon`, `authenticated` and `service_role`. `service_role` bypasses RLS. Public-schema default table ACL entries for the bootstrap role and at least one other owner grant all three named roles SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER and MAINTAIN. No public tables, public policies or migration history existed. One enabled DDL event trigger matched an RLS-related catalog name. That is configuration evidence. Verify actual policy enforcement and access denials with synthetic tables in an authorized isolated test after grant correction. Current Data API exposure remains disabled as recorded in P3-T004. [Supabase API grants and RLS](https://supabase.com/docs/guides/api/securing-your-api).

PostGIS is available on the server and is currently disabled. Prisma ORM 7 does not offer the Prisma 8 PostGIS extension API. Keep the approved geography design and use reviewed, parameterized SQL for unsupported spatial structures and queries. Spatial input/output, RLS, indexing and query plans remain to be tested against an authorized PostGIS installation. [Prisma 7 unsupported database features](https://www.prisma.io/docs/orm/v7/prisma-schema/data-model/unsupported-database-features).

## Migration workflow

Run from the repository root. On the current Windows sandbox, add `--script-shell=cmd.exe` immediately after `npm` if needed.

| Operation | Command or workflow | Boundary |
|---|---|---|
| Bootstrap configuration types | `npm run build --workspace @ibeseech/configuration` | Local build only. |
| Prisma version | `npm run prisma:version --workspace @ibeseech/database` | Local engine and package versions only. |
| Prisma schema validation | `npm run prisma:validate --workspace @ibeseech/database` | Offline with no injected database environment. |
| Client generation | `npm run prisma:generate --workspace @ibeseech/database` | Offline. The model-free schema generates a client for raw queries into the ignored workspace. No model delegates are generated. |
| Shared Development metadata and history presence | `npm run inspect:development --workspace @ibeseech/database` | Read-only catalog probe. Set the process CA first, for example `$env:NODE_EXTRA_CA_CERTS = (Resolve-Path 'local-config/supabase-ca.pem').Path` in PowerShell. This probe does not run Prisma Migrate. |
| Prisma migration status | `npm exec --workspace @ibeseech/database -- prisma migrate status` | Read-only once an approved operator injects the validated migration profile and Prisma engine CA settings privately. The config only supplies a datasource for this CLI operation. CLI remote status was not run in P3-T005. |
| Draft migration | Prisma `migrate dev --create-only --name <name>` | Future authorized isolated workspace and isolated shadow database. Review SQL before applying even locally. Shared Supabase is never the shadow database. Current config supplies no datasource for this command. |
| Deploy a reviewed migration | Prisma `migrate deploy` | Future separately authorized deployment entry point with migration authority, target verification and tested recovery. Current config supplies no datasource for this command. |

Keep migration SQL in one version-controlled history. Prohibit `migrate reset`, destructive `db push`, automatic synchronization and unreviewed SQL against shared Development. Preserve reviewed UPSERT, unique constraints, atomic transactions, idempotency, concurrency and versioned evidence. Test clean install, upgrade and recovery with synthetic data in an isolated Postgres instance with the required extensions before shared changes. [Prisma 7 CLI](https://www.prisma.io/docs/orm/v7/reference/prisma-cli-reference) · [Database operation standards](DATABASE_OPERATION_STANDARDS.md).

## Evidence and acceptance

The first dependency audit identified a high-severity advisory inherited from Effect 3.20.0. The root override pins patched 3.22.1 and the final audit reported zero vulnerabilities. Reassess the override when upgrading Prisma. P3-T005 was accepted under D111. P3-T005A is required before application schema creation or hosted backend database access. RISK-025 remains open. [Advisory](https://github.com/advisories/GHSA-7589-6fvf-x4pw) · [Task evidence](Tasks/Completed/P3-T005.md).

P3-T005A selects the dedicated `ibeseech` schema for application data and the eventual migration history. Hosted runtime enforces the independent runtime username and the session pooler. Hosted migration status enforces the migration username. The bootstrap login is maintenance-only. [Current security setup and evidence](DATABASE_SECURITY_SETUP.md).

## API integration

P3-T007 uses the existing Prisma Client, adapter and schema in the NestJS API. Its dedicated Development connector verifies the restricted runtime identity through the 5432 session pooler at startup. The API depends on the runtime profile only. Migration commands and credentials remain separate. [Startup and live verification](BACKEND_DATABASE_INTEGRATION.md).

## D180 authorized hosted deploy

P4-T005 used a temporary strict-TLS deployment configuration bound to the dedicated migration credential and the exact tracked LF migration bundle. The repository foundation config still exposes no datasource for generic deploy. Hosted status now reports three applied migrations in `ibeseech` and no pending migration. [Approved execution and recovery evidence](P4_T005_HOSTED_MIGRATION_EVIDENCE.md#execution-and-history).
