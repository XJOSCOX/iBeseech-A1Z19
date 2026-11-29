# Database Design

Model market scope and lifecycle, feature availability, approved legal versions, readiness evidence, activation approval and review history separately from event regions. Model application language separately from profile languages and dating location. P2 must define inheritance, geographic boundaries, data residency, retention and provider integration. [Market Activation Specification](MARKET_ACTIVATION_SPECIFICATION.md) · [Market Compliance Register](MARKET_COMPLIANCE_REGISTER.md).

Model distinct program, region, display, health and participation states, plus private pending Match decisions. Persist UTC instants with IANA zones. P2 must specify stable session identity, reservations and reminders, queue and introduction uniqueness, atomic match and conversation association, and message ordering and deduplication. Final schema and retention remain open. [Dating Program Engine](DATING_PROGRAM_ENGINE_SPECIFICATION.md).

## Staff authorization data

The conceptual model stores one primary platform role per account from Founder, Administrator, Moderator, Reviewer and Member. Package definitions group granular permissions. Package assignments and direct permission assignments are separate from one another and from membership entitlements, verification status and account status. Model assignment scope, grantor, effective interval or permanent duration, revocation and assignment history. Distinguish privileged staff identities from personal Member accounts. The authorization model must prevent Member privilege grants and enforce protected role boundaries, automatic delegation expiry and immediate revocation. Track privileged actions and assignment history in tamper-resistant audit records. The permission catalog, eligibility, conflicts, delegation scopes, emergency access, workflows and physical schema remain open. See [D025](DECISION_REGISTER.md).

## Other conceptual entities

Status: Planning baseline v1.0 — proposals require owner approval.

Conceptual entities: accounts, profiles, photos, prompts, preferences and saved configurations, verification levels/cases, blocks, likes, passes/skips, matches, conversations/messages/pins, reports/restrictions/appeals, regional event sessions, reservations, participants, introductions, pair sessions, private match votes, plans/entitlements/usage counters, subscriptions/payment events, staff roles, audit events, consent and policy versions. Approved invariants include unique unordered normal match pair; one active event pair and one successful match per member per session; same-session skipped-pair exclusion; no reentry after success; idempotent billing/message/event writes; atomic match/skip/block/exit and usage transitions. Separate sensitive identity evidence. Foreign keys, least privilege/RLS where applicable, migration and rollback tests remain design goals. Final schema, provider integration, retention and deletion remain P2 decisions.
