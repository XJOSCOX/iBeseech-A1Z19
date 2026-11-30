# Founder Center Architecture

D140 establishes the local-only Founder Center at apps/founder in the existing iBeseech repository. Bind only to 127.0.0.1:3200. Future hosting requires a separate security review and explicit owner authorization. Future administrative operations use authorized NestJS endpoints. The Development Android API and Supabase architecture remain in force.

Follow the [web engineering standards](WEB_CODING_STANDARDS.md). Public website and Founder Center share only approved safe contracts and token definitions. Separate builds and the D087 same-origin gate remain required.

Separate Next.js staff application behind D087. Backend staff sessions and effective permissions are authoritative. No public staff enrollment and no public website links to the entry path. D025/D035 preserve exactly Founder, Administrator, Moderator, Reviewer and Member. Each account has one primary role. The 15 initial functional access packages are Support Agent, Event Manager, Finance Manager, Auditor, Photo Reviewer, Identity Reviewer, Age Reviewer, Appeals Reviewer, Safety Reviewer, Content Reviewer, Analytics Access, Notification Manager, Localization Manager, Legal Manager and Safety Screening Reviewer. Authorized custom packages can group known capabilities. They cannot create authority or move a Member into staff access.

Evaluate effect as protected role boundary, registered permission grants, package and individual scope, active time window, account and session status, recent authentication, conflicts, case independence and environment/market policy. Hard denial takes precedence. Scope each operation by entity, region or case where applicable; unscoped defaults deny. Effective grants can be previewed with provenance. Record grant, modification, expiry and revocation audit. Enforce expiry automatically by server time and invalidate affected sessions/subscriptions when required. Protected governance and appeal independence remain controlling.

| Module | Scope and controls |
|---|---|
| Staff and sessions | Formal onboarding, primary roles, scoped grant and package authoring, effective access, conflict detection, active sessions and safe revocation. |
| Trust and case operations | Verification, screening, moderation, appeals and support use separate case work queues, minimum evidence, step-up, explicit ownership and independence checks. |
| Business operations | Entitlements, notification/language content, market readiness and Event Center publish approved policy with scoped review. Finance excludes payment credentials and live activation. |
| Audit and insights | Tamper-resistant search, controlled evidence references and privacy-safe aggregates. Real-time updates follow scoped sessions and suppression. |
| Configuration | Versioned proposals, reviews and operational toggles within protected/environment boundaries. P4 auth controls read-only/unavailable as required. No private path or secret visibility. |

Exact role/capability mappings, conflicts, delegation publication rights, session revocation authorization scopes, emergency and succession procedures remain OD-027/028/048. [Functional access](FUNCTIONAL_ACCESS_SPECIFICATION.md) · [Environment configuration](ENVIRONMENT_CONFIGURATION_SPECIFICATION.md).

## Registration capacity management

D098 assigns operational capacity publication to the applicable P5 Founder Center configuration task. Display the read-only environment maximum, operational/effective capacity, registered members, remaining slots, utilization, registration availability and reached state, revision history and last authorized modification. Require Founder or explicit authorized staff scope, validated integer/environment ceiling and audited before/after revision. The environment maximum cannot be edited here. Govern advisory recipients and thresholds separately as proposed OD-058. AUD-001 bars privileged P4 mutations until tested P5 controls exist, and D087 continues to gate hosted privileged access. [Registration capacity specification](REGISTRATION_CAPACITY_SPECIFICATION.md).

Current local implementation: [Foundation](FOUNDER_CENTER_FOUNDATION.md) and [Design system](FOUNDER_CENTER_DESIGN_SYSTEM.md).
