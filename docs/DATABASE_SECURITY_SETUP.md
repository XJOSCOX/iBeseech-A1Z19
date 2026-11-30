# Database Security Setup

## Development boundary

P3-T005A applies to the dedicated `ibeseech-dev` database on the West US (Oregon) Free project. Use the session pooler on port 5432 with certificate and hostname verification and the owner-supplied Supabase CA. Keep the Data API disabled. Provider-side encryption is tracked separately from the client-to-pooler TLS check.

The verified read-only preflight reached PostgreSQL 17.12 as the bootstrap administrator. It found no public or application tables or Prisma history. The bootstrap and provider-managed administrator had broad public-schema default grants for provider-facing roles. The catalog showed the Supabase-managed Auth, Storage, Realtime, Vault and extension boundaries and an enabled `ensure_rls` event trigger. A trigger entry alone cannot establish RLS enforcement.

## Schema and role design

Use a dedicated `ibeseech` schema. PostgreSQL and Prisma 7 support this namespace, and application objects and migration history can be scoped there without modifying Supabase Auth, Storage or public-schema defaults. No application models or migrations are applied by this task. Future SQL should qualify objects explicitly. PostGIS and any provider identity integration require separate validation and approval before privileges are granted. Maintain one versioned Prisma migration history. [Prisma 7 schema configuration](https://www.prisma.io/docs/orm/v7/reference/prisma-schema-reference).

| Role | Configured privileges |
|---|---|
| `ibeseech_runtime` | Schema USAGE only at bootstrap, no ownership or DDL, no inherited memberships or elevated attributes. Four database connections maximum. Grant subsequent table, sequence or routine access explicitly. |
| `ibeseech_migrator` | Owns only the application schema and objects it creates there. No database ownership, CREATEROLE, CREATEDB, BYPASSRLS, superuser or replication. Two database connections maximum. |
| `postgres` | Existing bootstrap identity for authorized maintenance. Keeps its provider-required privileges and may explicitly assume the new roles for maintenance. It never becomes the deployed application login. |

Role defaults use `pg_catalog, ibeseech, pg_temp` in that order. They do not add a provider schema to the search path. Runtime receives no automatic table or sequence access. Remove implicit PUBLIC routine EXECUTE and type USAGE defaults only for the dedicated creator. Provider-owned and bootstrap defaults for `public` and database-wide provider ACLs are left intact. PostgreSQL applies default privileges according to the creating role. [PostgreSQL default privileges](https://www.postgresql.org/docs/17/sql-alterdefaultprivileges.html).

## Applying and recovering setup

1. Build the configuration and database workspaces. Supply the local certificate to the process via `NODE_EXTRA_CA_CERTS`. Keep the bootstrap profile in the ignored root environment file during setup.
2. Run `node database/security/preflight.mjs`. Verify the project profile, observed grants and empty application namespace before running `node database/security/apply.mjs --apply-development-security`.
3. The apply command locks the operation, checks the target and namespace, and creates only the two non-login roles and dedicated schema in one transaction. It verifies application privileges and compares the provider catalog fingerprint before committing. If either check fails, rollback leaves the previous state. Reruns verify the recorded boundary instead of rerunning DDL.
4. If a later issue requires containment, stop use of the new connection profiles and have the bootstrap operator disable the new logins. Investigate any active sessions before taking separate action. Remove application schema or roles only after verifying ownership, emptiness and dependent defaults and receiving separate recovery authorization. Do not use CASCADE, DROP OWNED, or provider-wide revocations.

The bootstrap procedure in `database/security/bootstrap.sql` is a credential-free environment administration step. It is kept separately from application migrations. Record the provider catalog comparison, affected application roles and task commit as operational evidence. Avoid copying provider logs into Git.

## Credential handoff

The owner provisions two independent strong credentials privately in Supabase **Database → Roles**. For each custom role, enable only **User can login**. Set the password in the role form if offered. Otherwise save and select **Reset password** from that role's menu. Leave the permission switches off. The owner-provided screenshot showed **Reset password** disabled until the role can log in. The hosted bootstrap login could not set the documented transaction-local statement, error and statistics logging protections. Use the provider's role controls and keep passwords out of the SQL Editor, client diagnostic output, source, command arguments and tickets. [Supabase credential provisioning](https://supabase.com/kb/troubleshooting/provisioning-credentials-without-log-exposure).

Once credentials are provisioned, privately retain maintenance credentials in the password manager and replace `DATABASE_URL` and `DIRECT_DATABASE_URL` with the distinct session-pooler runtime and migration URLs. Use port 5432 and the provider's custom username format, with the role name followed by the project suffix. Keep TLS and CA trust enabled. Run `node database/security/verify-logins.mjs` with the built database workspace and process CA. A bootstrap session temporarily assuming a role proves permissions during the fixture test. Independent authenticated connections require both new credentials.

## RLS design

Application tables start with RLS enabled and policies default-deny. A runtime role never owns the table or has BYPASSRLS. Use FORCE ROW LEVEL SECURITY where owner-path enforcement is required, while recognizing that an owner retains DDL authority and a role with BYPASSRLS remains exempt. Per-member policies are implemented with the corresponding product flows.

A future backend must authenticate the principal with its server-side identity boundary, derive the internal account ID from trusted verified state, and set the context with a bound parameter scoped to the exact transaction that issues application queries. Use a fixed context key and make absent or empty context deny access. The runtime login itself can set custom settings, so this pattern depends on the server being the only party with its credential and never offering arbitrary SQL. Do not pass a caller-supplied member ID as verified identity. The same pooled connection must return to the pool with no residual transaction identity. Review policies and negative tests before using member data.

Validate with non-product fixtures in the application schema inside a transaction rolled back at the end. Count objects before and after cleanup. A temporary fixture's forced RLS proof does not establish policy coverage for future tables. [Task record](Tasks/Completed/P3-T005A.md).

## Verified results

The bootstrap created `ibeseech`, `ibeseech_runtime` and `ibeseech_migrator` transactionally. It initially left both roles as NOLOGIN for the owner-managed credential handoff. The owner reported setting both passwords, and a subsequent catalog run verified both roles enabled for login. Both roles have no parent memberships and lack application-external schema creation or provider data grants. The provider catalog fingerprint matched before and after both the initial commit and the idempotence rerun. No global provider or public defaults were changed.

A rollback-only hosted fixture verified migration ownership, owner-only defaults for a table, sequence, type and routine, runtime DDL denials, denied Auth and Storage reads, and positive and negative forced-RLS behavior. Explicitly authorized contextual reads and inserts succeeded. Cross-context rows were invisible and unauthorized inserts failed. The reused connection returned to the bootstrap role with no request context, and all fixture objects were absent after rollback. The fixture checks used bootstrap-assumed roles. A separate check then authenticated directly as both newly provisioned roles using different credentials and verified client-to-pooler TLS. The actual runtime login was denied privileged role assumption. A reused pool connection cleared the transaction-local identity, and Prisma connected using the runtime identity only. Provider-internal TLS and real member policy enforcement remain outside this evidence.

## Backend verification

P3-T007 verified the live runtime login, search path and schema USAGE without CREATE before serving HTTP. The API's startup probe reads only these facts and leaves the role, grants and schema unchanged. Client-to-pooler TLS and pool cleanup were verified. Provider-internal TLS and RISK-025 remain open. [Backend integration](BACKEND_DATABASE_INTEGRATION.md).

D148 installs and verifies runtime deadlines on each pool connection. The hosted role settings and migration controls remain unchanged. [Database resource protection](DATABASE_RESOURCE_PROTECTION.md).

## Hosted migration security verification

P4-T005 verified dedicated migration ownership, explicit runtime grants, owner-only application defaults and forced RLS on all eleven hosted application tables. Prisma history is private to the migration role. The deployment left all application tables empty and the monitored provider catalog and role controls unchanged. [Hosted postflight](P4_T005_HOSTED_MIGRATION_EVIDENCE.md#inventory-privileges-and-disabled-state).
