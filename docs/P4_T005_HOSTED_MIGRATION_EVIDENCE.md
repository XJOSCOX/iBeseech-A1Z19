# P4-T005 Hosted Development Migration Evidence

[D180](DECISION_REGISTER.md) authorizes the three exact migrations and their Prisma history after safety checks. [P4-T004A](Tasks/Completed/P4-T004A.md) closed under D179. Its closure was verified on origin/main at acb401357c0bebb4fa720ad927307b1190504832 before registration. [P4-T005](Tasks/Completed/P4-T005.md) is Completed under D181 within the documented evidence scope.

## Hosted target and preflight

| Check | Evidence |
|---|---|
| Project and scope | Owner confirmed `ibeseech-dev` in Oregon and a clear execution window. The private profile matched the previously recorded project identity, dedicated Oregon session pooler, database `postgres`, schema `ibeseech` and Development environment. |
| Roles and TLS | Separate `ibeseech_migrator` and `ibeseech_runtime` sessions verified certificate and hostname, expected effective and session roles, search path, role boundaries and cleanup on connection reuse. Each credential was consumed only for its designated purpose. The migration role owns the application schema and cannot create databases or provider schema objects. The runtime role has schema USAGE and denies CREATE and privileged role assumption. Client-to-pooler TLS passed. Provider-internal TLS remains outside this proof. |
| Ownership, grants and pre-existing data | PostgreSQL 17.12. The application schema had zero relations, columns, functions, types, indexes, constraints, triggers and RLS policies. Public application table count was zero and Prisma history was absent. Application defaults were owner-only. The two roles had no parent memberships, provider data grants or administrative attributes. No other active migration session was detected. The same baseline passed again immediately before the write. |
| Configuration | The owner confirmed the Data API, public signup, anonymous sign-ins, and Email, Google and Phone authentication were off. Private activation settings validated as disabled without exposing values. The owner confirmed Render revision `bcaa8caad1a2a4de5d8a200d3cac737b25bc1ed2`. Public health responses do not expose a build revision. |
| Pinned files and history | Each working artifact normalized to the exact tracked LF bytes from implementation `7dfb119cbfdfb4263cb1a128c01ab99ce2a49a04`. Prisma `migrate status` showed all three pending in `ibeseech`. Exit 1 represented pending migrations with no Prisma error code. |

## Backup and recovery

The cutoff was 2026-11-30 06:41:07.576 UTC. PostgreSQL 17 `pg_dump --format=custom --schema=ibeseech --strict-names` used the dedicated migration login and libpq `verify-full`. The 2,173-byte archive contains the pre-migration application schema and ACL. The schema was empty, so the archive has zero application data entries and no Prisma history. The backup excluded provider schemas and login secrets. The separately captured baseline contains owner, role attributes, grants, scoped defaults and non-secret search-path settings needed for rehearsal.

The private archive is retained at `%LOCALAPPDATA%\iBeseech\Backups\P4-T005-20261130-064107Z\ibeseech-pre-migration.dump`. SHA-256 is `6f685d833f77816825de5ee34e0e6be1d5bb312bc655db9fe7764f0cdd1b484c`. The archive and validation metadata are outside Git. Retained copies were hash-checked and their ACLs checked for broad access. The disposable PostgreSQL fixture restored the archive with `pg_restore --single-transaction --exit-on-error`, replayed the non-secret role settings and verified the restored catalog and role boundaries. Prisma successfully applied all three pinned migrations to that restored fixture. The fixture was removed. [PostgreSQL backup and restoration options](https://www.postgresql.org/docs/17/app-pgdump.html) · [PostgreSQL archive restoration](https://www.postgresql.org/docs/17/app-pgrestore.html).

The retained archive covers the pre-migration cutoff. For an uncommitted failure, verify rollback, history and counts before seeking retry authority. Any committed reversal, restore or forward repair requires separate owner approval. The function-only third migration has an independently scoped reversal plan after dependent runtime rollback. Reverse an earlier committed stage by restoring the approved backup and compatible runtime together or using a separately reviewed forward repair. The known-good API revision is the owner-confirmed SHA above. [Stage recovery and preconditions](P4_T005_MIGRATION_HANDOFF.md#verification-and-recovery).

## Execution and history

Prisma 7.10.1 `migrate deploy` used a temporary scoped configuration and the exact LF migration bundle. The CLI process ran once from 06:41:48.556 to 06:41:52.936 UTC and exited 0. `ibeseech._prisma_migrations` holds three completed entries with exact checksums, one applied step each and no rollback timestamps. The approved SQL uses explicit transactions. All three transactions committed successfully. Post-migration Prisma status exited 0. [Prisma deployment workflow](https://www.prisma.io/docs/postgres).

| Ordered migration | SHA-256 | Start UTC | Finish UTC | Result |
|---|---|---|---|---|
| `20261129000100_account_admission_foundation` | `65c005e80b697ccc4ffbb6df4b3a01a46a615226b4a0c2370d6290741e2d78e1` | 06:41:51.448 | 06:41:51.816 | Committed and recorded |
| `20261129000200_configurable_registration_sessions` | `4ed4aef67b166f28a67ecdd95cb36feb0ec142d2c12e33d537436b28977f524e` | 06:41:51.936 | 06:41:52.260 | Committed and recorded |
| `20261130000100_legal_discovery_routing` | `7ac994a6588a2bea742a8b2e9797d44b65940fd85bf9db0805404d23309d1e5f` | 06:41:52.380 | 06:41:52.676 | Committed and recorded |

## Inventory, privileges and disabled state

Every application table below is owned by `ibeseech_migrator` with RLS enabled and forced. Prisma history is tracked separately. The complete scoped catalog matched the disposable Prisma rehearsal, including columns and types, primary and foreign keys, uniqueness and check constraints, indexes, triggers, policies and function definitions and grants. All foreign keys stay inside the application schema. Obsolete tester slots and their constraints were absent. The monitored provider catalog fingerprint, roles and default grants matched the preflight. Public-schema tables stayed at zero.

| Application table | Rows |
|---|---:|
| `accounts` | 0 |
| `account_restrictions` | 0 |
| `provider_identities` | 0 |
| `admission_policy` | 0 |
| `admission_operations` | 0 |
| `registration_attempts` | 0 |
| `legal_policy_references` | 0 |
| `required_legal_policies` | 0 |
| `legal_receipts` | 0 |
| `account_sessions` | 0 |
| `auth_security_events` | 0 |

The restricted login verified the approved runtime statement, lock and idle-transaction timeouts at 750 ms, 250 ms and 2 seconds. It could read the empty account scope and execute the approved routing and legal discovery routines. Catalog permissions denied DDL, account mutations, protected legal writes, migration-history access, session custody and digest reads, and direct helper execution. Public routine execution was absent. Cross-account policies matched the local rehearsal and runtime returned zero visible accounts. Live cross-account behavior with account data remains untested because the hosted inventory is empty. The registration policy check returned false. Hosted provider settings and the disabled backend were preserved. No accounts, sessions, activated legal references or operational admission ceiling were created.

## Existing Render health

Every probe returned HTTP 200 with the expected JSON, verified hostname and certificate, TLS 1.3, a unique server-generated request ID, and no redirects or cookies. The same deployed candidate passed before and after migration. Requests were limited to these two health sets.

| Path | Response | Before | After | Post-migration request ID |
|---|---|---:|---:|---|
| `/health` | `alive` | 244 ms | 257 ms | `0320e5f7-c231-446d-898c-f13436403d86` |
| `/health/live` | `alive` | 129 ms | 120 ms | `7024e178-9208-48d3-ab5c-e237b21b20f7` |
| `/health/ready` | `ready` | 152 ms | 143 ms | `294b7031-4384-406b-8417-f6361001392f` |

The post-migration probes ran from 06:42:05.246 to 06:42:05.767 UTC. No authenticated requests were sent. Compatibility evidence covers the existing hosted health and readiness behavior.

## Validation retries and T006 handoff

The first catalog report failed to save a baseline because the shell's temporary directory changed across sandbox contexts. An owner-local path resolved the storage issue, and the read-only baseline passed. The first Prisma status wrapper did not recognize the CLI's plural schema label. It was corrected and then verified pending history. The initial read-only backup wrapper failed before creating an archive. The retry used an in-container CA file and binary-safe transfer, passed strict TLS and restored successfully. There was one hosted migration attempt, with no retry or recovery writes.

T006 remains unregistered and requires independently accepted T005 evidence and exact disabled deployment approval with the current known-good rollback revision. Pending work includes actual hosted authentication composition and transport, approved issuer and audience, signing algorithm and JWKS validation, provider refresh and direct-method enforcement, durable digest and encryption key custody with versioning and rotation, trusted client attribution and authentication-specific rate limits. T007 additionally requires approved legal policy bytes and references, operational ceiling bootstrap, real registration/capacity/provider reconciliation and session lifecycle proof, and explicit activation authority. Preserve the owner-confirmed disabled settings, 56 outstanding decisions, AUD-001–003, RISK-025 and the existing provider isolation. [Activation and release gates](P4_ACTIVATION_GATES.md).
