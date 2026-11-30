# P4-T002 Account, Identity and Admission Foundation

Historical T002 migration and evidence. D171 supersedes fixed tester identities and the slot-based admission path. The [T003A upgrade](P4_CONFIGURABLE_REGISTRATION_AND_DURABLE_SESSIONS.md) retains account identity, receipts and evidence and removes the fixed schema dependency.

D164 authorizes isolated local implementation using D159–D163, D098, D156 and D157. This foundation exposes no authentication route, provider call, real account provisioning, privileged mutation or member access. The hosted backend remains at `bcaa8caad1a2a4de5d8a200d3cac737b25bc1ed2`. [Task record](Tasks/Completed/P4-T002.md).

## Entity relationships

```mermaid
erDiagram
    ACCOUNT ||--o{ PROVIDER_IDENTITY : associates
    ACCOUNT ||--o{ ACCOUNT_RESTRICTION : restricts
    ACCOUNT ||--o| ADMISSION_OPERATION : records
    TESTER_AUTHORIZATION ||--o| ADMISSION_OPERATION : reserves
    ACCOUNT ||--o{ LEGAL_RECEIPT : records
    LEGAL_POLICY_REFERENCE ||--o{ LEGAL_RECEIPT : identifies
    LEGAL_POLICY_REFERENCE ||--o{ REQUIRED_LEGAL_POLICY : selected_by
    ADMISSION_POLICY ||..o{ REQUIRED_LEGAL_POLICY : requires_keys
    PROVIDER_IDENTITY ||--o{ ACCOUNT_SESSION : authenticates
```

The dotted relationship denotes a validated policy selection by key and language. Session ownership is checked through a compound identity and account foreign key. Every relationship stays within the dedicated `ibeseech` schema.

## Schema and constraints

| Table | Responsibility, constraints and indexes |
|---|---|
| `accounts` | Independent PostgreSQL-generated UUID primary key, admitted and creation/update timestamps, lifecycle, separate eligibility and onboarding completion. Admission starts ineligible with no onboarding completion. Timestamp order check and server update trigger. All admitted rows consume capacity, including every lifecycle state. |
| `account_restrictions` | UUID primary key, account FK and index, nonblank restriction scope and valid time window. Stores restriction evidence without implementing transitions or enforcement actions. |
| `provider_identities` | UUID primary key, account FK and index, nonblank immutable issuer and subject, unique issuer/subject and unique identity/account pair. Stores provider principal verification timestamp and method provenance. Update guard preserves assignments. No email key, password hash, provider record copy or provider-managed FK. |
| `tester_authorizations` | Primary key limited to slots 1 and 2, unique nonblank issuer/subject, disabled by default. Explicit server-controlled authorization is required. No seeding of actual provider identities. |
| `admission_policy` | Singleton primary key constrained to true, admission and password default off, optional nonnegative authorized operational ceiling and required legal key set. Unseeded in the migration. |
| `admission_operations` | UUID operation primary key, unique account FK, optional unique opaque provisioning UUID, unique tester-slot FK and timestamp. Persists the committed idempotent result and a future reconciliation reference. An occupied slot cannot admit a replacement identity. |
| `legal_policy_references` | UUID primary key, unique policy/version/language and unique ID/key/language reference target. Nonblank identifiers, lowercase SHA-256 digest shape, acceptance or acknowledgment enum and creation time. Updates are denied. Renewals select new immutable references. |
| `required_legal_policies` | Policy key and language primary key, compound reference FK and unique reference/key/language index. Selects applicable immutable revisions. The admission operation checks completeness against the approved key set and chosen language. |
| `legal_receipts` | Compound account/reference primary key, two application-owned FKs, reference index, server receipt timestamp and update guard. Reference supplies exact type, version, language and digest. Optional consent cannot satisfy the mandatory receipt contract and its own workflow remains deferred. |
| `account_sessions` | Independent application session UUID primary key, indexed account ID and compound identity/account FK. Unique identity/provider session ID/environment association. Nonblank provider session reference, environment and original method provenance, lifecycle, constrained revocation timestamp and chronological checks. No bearer credentials, token verification, refresh, session creation service or session mutation API. |

All application FKs restrict dependent deletes and key updates. Database enums cover account lifecycle, receipt kind, method provenance and session state. The migration names the generated relational indexes and adds PostgreSQL checks, trigger functions, grants and RLS unavailable as Prisma model declarations. [Prisma schema](../database/prisma/schema.prisma) · [Migration SQL](../database/migrations/20261129000100_account_admission_foundation/migration.sql) · [Migration lock](../database/migrations/migration_lock.toml).

## Atomic admission and security

The approved flow displays legal documents, authenticates a provider identity, checks admission authorization and capacity, collects explicit mandatory legal evidence, atomically writes account, identity and receipts, begins onboarding and only later permits eligible member access. The implemented local commit operation rechecks admission, capacity and exact current evidence in one transaction. Welcome completion, provider principal authenticity and inbox ownership remain distinct. No current draft is approved, seeded or treated as enforceable.

The database adapter accepts verified server-supplied principal evidence and binds it transaction-locally. The narrow `admit_local_tester` function runs under the migration owner with a fixed search path. It requires local password scope, a verified subject represented by a trusted caller, an enabled bound slot and an approved policy. It holds the singleton policy row while checking slot occupancy, resolving existing identities and counting canonical admitted rows. Read Committed is required so waiters count committed accounts after acquiring the lock. The lower of the environment and authorized operational ceilings wins. Zero or invalid/unavailable limits close new admission. Existing authorized identity resolution runs before capacity and conveys no account eligibility or member access by itself. No runtime delete is granted. Capacity drops only when an admitted row is actually removed after verified permanent deletion in a future separately approved workflow.

The same transaction freezes the current legal selection and checks exact required references, language, digest and acceptance or acknowledgment. Cross-identity operation or provisioning reuse conflicts. Replaying an admission for the same identity returns the original account ID without new writes. A later error rolls back every application-owned write.

All ten tables use forced RLS. The `migration_owner_access` policy permits dedicated migration ownership and the narrow definer function. `runtime_account_read` limits reads to the already authorized app account for accounts, restrictions, provider identities, receipts and sessions. `runtime_receipted_policy_read` limits policy evidence to records linked to receipts the current account can read. No general runtime DML or DDL is granted. Runtime can execute the scoped admission function and read only the listed tables under RLS. Public has no grant. Session-local settings are an application-to-database trust mechanism. Anyone able to execute arbitrary SQL as the runtime database role is already inside that trust boundary. A future caller must verify identity and current authorization before setting context, use exact bound parameters and protect the runtime credential. Existing verified TLS and database deadline requirements remain unchanged.

## Recovery and remaining provider boundaries

An injected failure before migration commit leaves the pre-existing schema and roles intact and rolls back all new objects. Retry the exact reviewed migration against a clean, verified target after diagnosing the failure. A committed migration with data requires a separately approved forward repair or restoration from a verified compatible backup. No production down migration or destructive reset is supplied. A disposable PostgreSQL dump/restore rehearsal preserved synthetic account, identity and receipt counts and forced RLS. Cross-provider restoration and hosted privilege continuity remain separately authorized milestones under D156.

Application SQL and external identity issuance have different transaction boundaries. A provider may leave an unbound provisional identity. The database stores only issuer/subject evidence and opaque correlation. A later reconciler needs approved authorization, proof that the identity was provisioned for that attempt, status checks for binding and safe handling of ambiguous results. Cleanup, maximum capacity value, authorized operational-limit bootstrap and outward rejection semantics remain open. This task provides no provider cleanup, direct-provider enforcement proof or hosted readiness.

## P4-T003 and P4-T004 handoff

D168 authorizes isolated P4-T003 with synthetic provider fixtures and disposable PostgreSQL. Its session storage contract leaves this application schema and runtime grants unchanged. Managed provider proof, final token/refresh compatibility, durable application custody, operational bootstrap and outward semantics remain gated. [Backend handoff](P4_RESTRICTED_PASSWORD_AND_SESSIONS.md). This foundation supplies no publicly reachable status or account-existence lookup. P4-T004 remains unregistered and requires the approved backend contract and its own authorization. [Future task scope](P4_PROPOSED_TASK_INVENTORY.md).
