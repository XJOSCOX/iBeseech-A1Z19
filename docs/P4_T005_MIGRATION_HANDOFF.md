# P4-T005 Migration Handoff

This is preparation for later owner authorization. Acceptance of T004A and separate approval of the exact hosted execution are required before registering T005. Local fixture results do not establish hosted compatibility. The current hosted API revision remains bcaa8caad1a2a4de5d8a200d3cac737b25bc1ed2.

## Reviewed order and checksums

SHA-256 values cover the tracked LF SQL bytes. Verify them against the exact approved revision before execution.

| Order | Artifact | SHA-256 |
|---:|---|---|
| 1 | [Account, identity and admission](../database/migrations/20261129000100_account_admission_foundation/migration.sql) | `65c005e80b697ccc4ffbb6df4b3a01a46a615226b4a0c2370d6290741e2d78e1` |
| 2 | [Configurable registration and sessions](../database/migrations/20261129000200_configurable_registration_sessions/migration.sql) | `4ed4aef67b166f28a67ecdd95cb36feb0ec142d2c12e33d537436b28977f524e` |
| 3 | [Legal discovery and eligibility routines](../database/migrations/20261130000100_legal_discovery_routing/migration.sql) | `7ac994a6588a2bea742a8b2e9797d44b65940fd85bf9db0805404d23309d1e5f` |

## Preflight

- Verify the owner-confirmed dedicated `ibeseech-dev` project, database `postgres`, schema `ibeseech`, verified TLS and session connection, approved window, disabled authentication and public registration, and expected migration history. Stop on drift or an unconfirmed target.
- Verify `ibeseech_migrator` owns only authorized application objects and can run exactly the reviewed migration package. Use separate `ibeseech_runtime` for runtime checks. Prove both roles lack provider-global authority. Keep the Data API disabled.
- Take an approved recoverable pre-migration backup and capture the application catalog, grants, owners, RLS, data counts and migration history. Verify restoration in a disposable environment and establish a cutoff and a known-good deployed revision before starting.

## Verification and recovery

The resulting application tables are `accounts`, `account_restrictions`, `provider_identities`, `admission_policy`, `admission_operations`, `legal_policy_references`, `required_legal_policies`, `legal_receipts`, `account_sessions`, `registration_attempts` and `auth_security_events`. All eleven remain forced RLS. T004A adds only two narrowly scoped SECURITY DEFINER read routines with fixed search paths and explicit runtime execute grants. The runtime role cannot change legal pointers or approved references. Verify schema ownership, the intentionally removed tester slots, function grants, public and cross-account denials, absence of policy seeds or live accounts, application-private database resources and unchanged provider catalogs. Verify migration history and the hosted application's still-disabled route posture separately.

On failure inside a transaction, roll it back and confirm prior checksums, history, ownership and row counts before retry. After a committed failure, stop and follow the separately approved restore or forward-repair plan. The third migration is function-only and can be reversed with a reviewed removal of its two exact signatures after returning all consumers to a compatible revision. Restore earlier migrations and data together if their committed state must be reversed. Do not use destructive reset, broad grants or an unverified restore.

## Remaining release gates

T006 needs exact disabled deployment approval, hosted authentication composition and transport design, verified signing and refresh compatibility, managed-provider method enforcement, scoped key custody and rotation, trusted client attribution and rate-limit proof. T007 additionally needs authorized policy bytes and references, operational ceiling bootstrap, provider reconciliation, actual registration and device/session lifecycle evidence, managed controls and an explicit activation decision. D166 and D170–D173 remain in force. The intended later Development configuration remains `PUBLIC_REGISTRATION_ALLOWED=true`, `LIMIT_USER=2`, `AUTH_EMAIL_AVAILABLE=true`, `AUTH_PASSWORD_SIGNIN_AVAILABLE=true`, with OTP, Google, Facebook, phone and phone confirmation disabled. No activation values changed during T004A. [Activation gates](P4_ACTIVATION_GATES.md).

D180 execution has a separate record for the verified backup, exact hosted history and postflight. Future recovery requires its own authorization. [Hosted execution evidence](P4_T005_HOSTED_MIGRATION_EVIDENCE.md).
