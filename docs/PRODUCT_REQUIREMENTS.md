# Product Requirements

Use the [Master Product Specification](MASTER_PRODUCT_SPECIFICATION.md) as the entry point for approvals across membership, authentication, governance, dating programs, markets and roadmap. [Requirements traceability](REQUIREMENTS_TRACEABILITY_MATRIX.md) records phase ownership and planned verification.

D043–D053 define Android-first scope, three primary passwordless sign-in methods, legal-first acknowledgment, authenticated registration and routing, contact confirmation, verified onboarding, foreground location and separate administrative and public clients. Client controls must reflect server policy and gated environment defaults. [Application Scope](APPLICATION_SCOPE.md).

D035–D042 add governance, moderation, two public verification levels, internal targeted screening, appeals, Founder Center, staff security and audit requirements. Preserve D025 role boundaries and approved D026–D034 event and market requirements. [Governance approval](P0_GOVERNANCE_APPROVAL_RECORD.md).

D027–D034 add independently configured markets, eight initial application languages, inclusive adult eligibility, jurisdiction-specific readiness and protected access during restrictions. Preserve D025 governance and D026 dating programs. [Market Activation Specification](MARKET_ACTIVATION_SPECIFICATION.md) · [Localization Specification](LOCALIZATION_SPECIFICATION.md) · [Audience Specification](AUDIENCE_SPECIFICATION.md).

D026 adds approved event discovery, reservations, reminders, history and Hot Match behavior. Temporary chats follow event-specific features. Hot Match is the sole launch program. Future concepts require independent approval, implementation, testing and activation clearance. [Events section](EVENTS_SECTION_SPECIFICATION.md) · [Hot Match specification](HOT_MATCH_SPECIFICATION.md).

Status: The consolidated product baseline reflects owner approvals through P0.8. Technical acceptance criteria and implementation approvals remain open.

## Functional
Use the [Membership Matrix](MEMBERSHIP_MATRIX.md) for active tier allocations and the [P0.3 approval record](P0_MEMBERSHIP_APPROVAL_RECORD.md) for the historical snapshot. Exactly Free $0, Gold $5.99/month and Platinum $9.99/month; monthly subscription period only; $9.99 maximum monthly price; no ads ever, virtual currencies or individually purchased launch benefits. Discovery must honor reciprocal mandatory preferences and blocking. Mutual matching requires consent. Free members can form matches without viewing incoming likes. Authorized text chat is free between matches or accepted Hot Match introductions, subject to abuse limits. Adult eligibility and photo verification precede all dating activity. Free essential safety/privacy, reporting, blocking, unmatching, pause, export and deletion are required. Hot Match is the only launch dating program, with three independent weekend regional sessions, voluntary participation and automatic exit on mutual match. Future programs remain disabled. Regional pricing, tax, refund, cancellation, renewal and payment-processing policy remain open.

## Nonfunctional
Accessible light/dark UI; server-side authorization and entitlements; atomic usage counters; secure storage; reliable retries and idempotency; privacy-safe logs; backups and restore tests; measurable performance targets before beta. Enforce approved limits, resets, visibility modes, consent and Hot Match race rules. Define acceptance tests and failure states for each requirement. No launch voice messages/calls, video calls, live streaming, group chats, screen sharing, virtual gifts or disappearing messages. SLOs, retention, provider selection and implementation contracts remain pending. D043 and D052 approve Android-first release scope.
