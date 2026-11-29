# P2 Architecture Approval Record

**P2.1–P2.19 are Complete and Owner-Accepted on 2026-11-29.** D093 accepts D085–D092. D094 and D095 specify foundation and review boundaries. D096 approves restricted hosted Development for physical Android testing under individual authorization. [P2 final approval record](P2_FINAL_APPROVAL_RECORD.md) records the scope and evidence limits. P3–P33 remain Planned. The implementation task register remains empty and all twelve target markets remain Disabled.

| Decision | Approved direction | Authority |
|---|---|---|
| D085 | Modular monolith, PostgreSQL/PostGIS, initial Supabase database hosting, NestJS/Fastify/TypeScript with Prisma and parameterized spatial SQL, Android first, native iOS later, separate Next.js public and staff clients and future member web, portable providers | [Technology stack](TECHNOLOGY_STACK.md) |
| D086 | Render preferred, Supabase Auth preferred subject to compatibility, R2 preferred, Redis-compatible coordination with BullMQ, backend-controlled WebSockets and platform push. Four isolated environments and independent iBeseech data, identities and storage. | [Infrastructure](INFRASTRUCTURE_ARCHITECTURE.md) · [Authentication](AUTHENTICATION_ARCHITECTURE.md) |
| D087 | Private Administration Gateway under ibeseech.com, separate Founder Center, separate staff identities, approved token/session limits and revocation authority | [Private gateway](PRIVATE_ADMINISTRATION_GATEWAY.md) |
| D088 | Protected rules, environment availability and operational configuration in descending authority. Sensitive activation fails closed. | [Environment specification](ENVIRONMENT_CONFIGURATION_SPECIFICATION.md) |
| D089 | Preserve D082 through backend-authorized realtime contracts and distinguish current online presence from recent activity. Presence timings are proposed. | [Real-time architecture](REALTIME_ARCHITECTURE.md) |
| D090 | P7 eligibility/ranking independent of P16. PostgreSQL-authoritative Hot Match, Redis queue acceleration, BullMQ scheduled jobs and WebSocket updates. Preserve all existing admission and matching policies. | [Matchmaking](MATCHMAKING_ARCHITECTURE.md) · [Hot Match technical specification](HOT_MATCH_TECHNICAL_SPECIFICATION.md) |
| D091 | Preserve P4/P5 isolation, AUD-002 and AUD-003, store-billing and activation gates, independent review, and individually authorized one-active-task implementation. | [Security controls](SECURITY_IMPLEMENTATION_SPECIFICATION.md) · [Technical acceptance](TECHNICAL_ACCEPTANCE_SPECIFICATION.md) |
| D092 | Mandatory P2.19 engineering standards, proposed monorepo organization and local quality/review requirements | [Engineering standards](ENGINEERING_STANDARDS.md) · [Repository structure](REPOSITORY_STRUCTURE.md) |

Public-source compatibility is evidence of documented capability. Exact runnable pins, deployment topology, provider contracts, operational targets, live processing, spending and activation retain separate gates. See the [owner decision brief](P2_OWNER_DECISION_BRIEF.md) and [readiness assessment](P2_READINESS_ASSESSMENT.md).
