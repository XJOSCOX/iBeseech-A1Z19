# API Architecture

D085 defines one modular NestJS/Fastify application. Modules own write models and publish versioned typed domain interfaces, not each other's tables. Run web and job workers separately from the same release. Public, member, least-privilege staff and provider ingress have separate controllers/guards. Use REST under `/api/v1/`, a versioned OpenAPI contract and the [realtime event envelope](REALTIME_ARCHITECTURE.md). The following routes are design contracts, not deployed endpoints. Collections are cursor paginated with a fixed sort and revalidated viewer context. Mutations use server validation, transaction-bounded idempotency keys and safe conflict handling. No client decision substitutes for entitlement, consent, safety, eligibility or authorization.

| Module | Initial contract and dependency boundary |
|---|---|
| Authentication | /auth/intent, /auth/exchange, /auth/session; verified provider claim, consent and gate inputs. Route all new accounts through D098 capacity admission. Return localized-safe REGISTRATION_CAPACITY_REACHED only in the authorized context. |
| Accounts | /account, /account/devices; account aggregate and sessions; account mutations transact with identity and audit. |
| Profiles | /profile, /profile/photos, /profile/prompts; own versioned profile, media authorization via storage service. |
| Location | /location; owner foreground/manual input, guarded geo outputs only to eligible internal consumers. |
| Discovery | /discovery; eligible, ranked and cursor-stable current projections; reads geo, preference, matching and trust interfaces. |
| Likes | /decisions, /likes/inbox, /benefits; directed decisions and authorized inbox shapes; check entitlements. |
| Matching | /matches; canonical pair creation/review within authorized scope, emits durable participant projections. |
| Messaging | /conversations, /conversations/{id}/messages, /receipts; membership/version guard, sequence writes, consent/entitlement checks. |
| Presence | /presence/preferences and realtime heartbeat; ephemeral lease and separately governed last activity. |
| Notifications | /notifications, /device/notification-token; owner inbox and platform credentials, consent and quiet-time policy. |
| Membership | /membership, /entitlements; effective tier, quota budget and protected policy. |
| Billing | /purchases/verify, /billing/notifications; validated source/provider reads, single financial ledger update, restore and reconcile. |
| Verification | /verification and authorized scoped review; provider adapter and minimal status. |
| Safety Screening | /screening/status and restricted case operations; jurisdiction gate, provider contract and case ownership. |
| Moderation | /reports and /staff/cases; atomic action authority, expiry and invalidation. |
| Appeals | /appeals and /staff/appeals; require an independent staff adjudicator. |
| Dating Programs | /programs, /event-sessions; versioned scheduling, eligibility, reservations. |
| Hot Match | /hot-match/sessions/{id}/participation, /introductions/{id}/decision; atomic server-controlled state transitions. |
| Permissions | /staff/grants, /staff/effective-access; scoped grants and versioned deny checks. |
| Administrative Access | Logical private session exchange/revoke interfaces behind D087. Never register a public privileged write surface in P4. |
| Configuration | /staff/configurations; approved publish scopes, hierarchy and audited version changes. Founder Center capacity publishes only the bounded operational limit after P5 controls. |
| Markets | /markets and approved staff operations; readiness evidence and gates. |
| Localization | /locales; approved versioned strings and legal document references. |
| Privacy Rights | /privacy/requests; protected owner routing, legal holds and safe export jobs. |
| Audit | /staff/audit; restricted projected log reads; append through internal interface only. |
| Support | /support/tickets; owner and assigned scope only. |
| Analytics | /staff/analytics; aggregate scoped queries with low-count suppression; no raw member streams. |

Use explicit DTOs, closed enumerations, bounded array/string/payload sizes, OpenAPI security scopes and synthetic examples. The [error specification](ERROR_HANDLING_SPECIFICATION.md) standardizes safe responses with a request ID, optional field/retry detail, and separate internal correlation metadata. The [backend standards](BACKEND_CODING_STANDARDS.md) govern module boundaries and transport adapters. Propose 400 invalid input, 401 invalid session, 403 forbidden, 404 when existence should be hidden, 409 revision/idempotency mismatch, 429 budget and 503 transient outage. Never retry policy denial automatically. Safe command retries bind actor, method/route and request digest. Jobs carry ID, job type/version, minimally scoped reference, scheduled timestamp and trace ID. Use durable producer outbox, exponential backoff, bounded attempts, poison handling, re-authorization and manual audit-safe replay. Health endpoints separate liveness from readiness; redact dependency identities. Drain socket subscriptions and workers during shutdown, release claims safely, keep readiness off until authorized dependencies are healthy. Metrics cover queue age, connection pressure, latency, dependency errors and authorization denials without personal labels. [Database](DATABASE_ARCHITECTURE.md) · [OpenAPI](https://spec.openapis.org/oas/latest.html).

[Registration capacity specification](REGISTRATION_CAPACITY_SPECIFICATION.md) defines the new-account transaction, existing-account continuity and provider reconciliation. API code cannot bypass these rules through a direct route, link action or provider callback.

P3-T006 implements the actual NestJS/Fastify transport and empty root module on loopback. P3-T008 standardizes safe error responses with a server-generated request ID, including the 404 for unmapped routes. P3-T009 logs the same request ID along with safe request and lifecycle fields. P3-T010 adds loopback GET health and liveness aliases and a separate read-only readiness endpoint. Product routes and hosted binding remain separately gated. [Health endpoints](BACKEND_HEALTH_ENDPOINTS.md). [Structured logging](BACKEND_STRUCTURED_LOGGING.md). P3-T007 gates HTTP startup on a verified connection through one injected Prisma client. [Implemented error contract](BACKEND_ERROR_HANDLING.md) · [Foundation evidence](BACKEND_FOUNDATION_SETUP.md) · [Database integration](BACKEND_DATABASE_INTEGRATION.md).
