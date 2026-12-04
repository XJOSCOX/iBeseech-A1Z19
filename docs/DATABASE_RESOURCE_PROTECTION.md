# Database Resource Protection

The runtime PostgreSQL pool installs and verifies per-session deadlines before admitting every new physical client, including replacements. pg Pool awaits its `onConnect` callback. The callback uses parameterized `pg_catalog.set_config` calls and verifies millisecond values in `pg_catalog.pg_settings`. A missing or mismatched result or query failure rejects the checkout with a fixed safe error. The session/direct endpoint preserves settings for the frontend connection lifetime. The existing transaction-pooler rejection remains. Prisma receives the options through its PostgreSQL adapter.

| Control | Value | Purpose |
|---|---:|---|
| PostgreSQL `statement_timeout` | 750 ms | Bounds server work for the current trivial health and identity queries. It is below the typical one-second readiness response budget. |
| PostgreSQL `lock_timeout` | 250 ms | Stops a lock wait earlier than the statement deadline. |
| PostgreSQL `idle_in_transaction_session_timeout` | 2,000 ms | Ends an abandoned idle transaction and frees its locks. |
| pg `query_timeout` | 1,500 ms | Bounds the driver wait with slack above server cancellation. |
| pg acquisition or connection timeout | 5,000 ms | Preserves the existing bound for pool waits or physical connection establishment. |
| pg idle timeout | 10,000 ms | Releases inactive pool clients. |
| Capacity | 2 pool clients per process, role limits 4 runtime and 2 migration | Preserves runtime and migration separation and existing overlap budget. |

The readiness response deadline stays at one second, independent of checkout. A slow checkout can outlast the response, and the single-flight slot stays occupied until the probe settles. The server statement deadline applies when SQL starts, and a separate Fastify handler budget protects the HTTP path. Session defaults guard accidental costly SQL. A database principal capable of issuing arbitrary SQL may be able to change user-settable parameters. Application authorization, restricted SQL, role isolation and future endpoint transaction policies remain important. No transaction-local settings are used by the runtime initializer. A future scoped transaction override requires separate authorization and verification.

The local PostgreSQL 17 fixture exercised two simultaneous restricted pool connections, advisory-lock timeout `55P03`, the aborted transaction state and rollback, idle session termination `25P03`, and a replacement backend PID with all three settings restored. A local transaction-only change stayed isolated and reverted on rollback. An actual Prisma transaction received PostgreSQL `57014` and recovered for a later query. The Prisma adapter supplies the code in structured driver metadata and the application maps it without using the error message. Real hosted Supavisor session behavior and provider-internal TLS remain unverified.

The dedicated schema, exact search path, runtime identity, verified client-to-pooler TLS and migration credential exclusion remain controlling. No hosted `ALTER ROLE` or provider change is needed by this implementation. Verify effective session values through the approved runtime path during a separately authorized rollout. If the session pooler does not preserve the enforced values, stop rollout and seek separate authorization before proposing provider or role changes. Leave migration budgets for separately approved workloads.

[PostgreSQL client connection defaults](https://www.postgresql.org/docs/current/runtime-config-client.html) · [Database security](DATABASE_SECURITY_SETUP.md) · [Task evidence](P3_FOUNDATION_SECURITY_HARDENING.md).

## R1.3-D runtime topology

The Build 17 candidate retains separate member and signed staff pools. One instance can request two member and four staff connections, subject to the PostgreSQL role ceilings. Local R1.3-D pressure tests saturated both pools, observed existing queue timeouts and role-cap rejection, and verified recovery. Process-level HTTP limits retain their existing scope. Cross-instance credential attempts use migration 59 before provider work. Representative deployment sizing and P25 remain separate. [Architecture and local evidence](Tasks/In%20Progress/P8.2-R1.3-D.md#connection-pools-deadlines-and-shutdown)
