# Provider Independence Architecture

D156 is the owner-approved permanent iBeseech architecture and engineering requirement, effective 2026-11-29. It governs new integration and data design across phases. The existing Supabase PostgreSQL Development project remains in use, and Supabase Auth remains the preferred conditional authentication candidate. Each adapter implementation, provider change, portability test and migration requires its applicable authorization. [Decision register](DECISION_REGISTER.md) · [Engineering standards](ENGINEERING_STANDARDS.md).

## Database boundary

- Keep application data in the dedicated `ibeseech` schema. Prefer standard PostgreSQL wherever practical and retain Prisma as the authoritative application schema and migration layer with one reviewed version-controlled history.
- Keep referential integrity within application-owned data. Application tables must have no direct foreign keys to `auth.users` or other provider-managed tables. Use independent app account IDs with unique issuer and subject associations and explicit reconciliation.
- Keep database connection, TLS, pooler and environment configuration at the integration and deployment boundary. Keep application-owned roles, runtime and migration role separation, explicit grants, applicable RLS, verified TLS and fail-closed configuration.
- Design backup and restore procedures for another compatible PostgreSQL provider. Account for required extensions, roles and grant mapping, policies, schema ownership, Prisma migration history and sequences. Require separately authorized portability and restoration exercises at appropriate milestones. [Database architecture](DATABASE_ARCHITECTURE.md) · [Database design](DATABASE_DESIGN.md).

## Authentication boundary

Define a provider-independent contract in NestJS. The authorized Supabase adapter will translate provider-specific hooks, token formats, SDK behaviors and session semantics into the application contract. Limit implementation to the approved adapter in its individually authorized task. Keep provider-specific setup and verification inside the integration boundary and preserve provider-side enforcement where required, including controls on direct access.

iBeseech owns account IDs, application authorization, account eligibility and restrictions, legal acceptance, admission and the session security state needed to enforce access and revocation. Associate a provider identity through its immutable issuer and subject. Support multiple verified associations when separately authorized. Email may serve as a contact or verified claim. Permanent identity keys and automatic merges cannot rely on a matching email. Store only required identity references and application-owned state. Never copy provider password hashes into application tables or duplicate complete provider authentication records.

Provider migration requires separately approved identity reconciliation and credential migration procedures. Retain the same app account ID and preserve verified associations or their reconciled lineage. Separately assess credential portability and session invalidation. A migration can require renewed ownership proof, re-enrollment or user reauthentication. Maintain restricted account, admission and consent enforcement through the transition. [Authentication specification](AUTHENTICATION_SPECIFICATION.md) · [P4 trust boundaries](P4_AUTH_TRUST_BOUNDARIES.md).

## Other provider integrations

Use application-owned interfaces for object and media storage, email and SMS delivery, push notifications, real-time communication, identity verification, safety screening, payments, hosting, caching and background processing. Keep provider-specific configuration, SDK calls and API semantics at the appropriate boundary. Apply this through domain-specific contracts, deployment configuration or integration modules where useful. Use the smallest interface that serves authorized functionality. Avoid speculative implementations, general-purpose abstractions without a concrete need and duplicate provider services.

## Migration readiness

Future procedures must preserve applicable account IDs and identity associations, profiles, legal acceptance records, restrictions, permissions, subscriptions and entitlements, likes and matches, messages, media ownership and audit history. Preserve retention schedules, access and deletion obligations and lawful holds through export, transfer, cutover and disposal. Map provider resource identifiers to application ownership and reconcile pending events, orphaned records and in-flight work.

Authentication credentials, active sessions, external subscriptions and provider-managed resources can require specialized procedures, provider cooperation or user reauthentication. Verify compatibility and allowed data transfer, export and restore integrity, identity and entitlement reconciliation, grants and RLS, and security and audit continuity. Plan cutover and rollback or forward recovery with a clear stop condition. Owner approval is required before any actual migration. No migration or restore test was run for this decision.

## P4 and security gates

P4-T002 must carry application-owned account IDs, provider-independent identity associations and session security state, portable schema structures and explicit integration boundaries. The requirement establishes no final schema or authorization to implement. OD-008, OD-012, OD-013, OD-014 and OD-057 remain open. [P4 owner decisions](P4_AUTH_OWNER_DECISIONS.md) · [P4 task inventory](P4_PROPOSED_TASK_INVENTORY.md).

Supabase Free Auth enforcement remains unverified. Apply D157's password-then-Google Development sequence, keep deferred verified OTP and password retirement as pre-Production gates, and preserve passwordless Production, all activation gates, D140's local-only Founder Center, two authorized Development testers, twelve Disabled markets, disabled public registration and disabled Android Production. Preserve existing security findings, risks and operational protections. [P4 activation gates](P4_ACTIVATION_GATES.md) · [Security findings](P3_SECURITY_FINDINGS_REGISTER.md) · [Project risks](PROJECT_RISK_REGISTER.md).
