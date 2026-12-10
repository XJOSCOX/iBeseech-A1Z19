# Technical Architecture

D360 makes premium experience and measured performance a permanent standard. Keep native Android and Compose responsive with centralized design tokens, typography, spacing, icons and reusable components. Provide immediate safe local feedback while keeping server confirmation authoritative. Use smooth gesture-driven motion, meaningful microinteractions and accessibility equivalents. Preserve navigation and progress across lifecycle changes, and cancel obsolete work. Bound caches, predictive preparation, networking and retries by session, authorization and resource cost. Preserve D323, D342, production-grade privacy, security and data integrity. Require representative release-build benchmarking before performance claims or infrastructure scaling. [UXP plan](UXP_PERFORMANCE_PLAN.md)

D156 makes provider independence a permanent architecture requirement. Keep application rules, identities, authorization and persistence contracts under iBeseech ownership. Keep provider-specific behavior in the authorized integration boundary, including the existing Supabase PostgreSQL connection configuration and future conditional Auth adapter. [Provider independence architecture](PROVIDER_INDEPENDENCE_ARCHITECTURE.md).

D092 adds P2.19 engineering standards to the selected modular monolith and client boundaries. [Engineering standards](ENGINEERING_STANDARDS.md) · [Repository structure](REPOSITORY_STRUCTURE.md) · [Code review checklist](CODE_REVIEW_CHECKLIST.md).

P2.1–P2.19 are Complete and Owner-Accepted under D093. P3 was authorized under D099 and is Completed under D152. P3-T001 is Completed under D102. P3-T002 is Completed under D104. P3-T003 is Completed under D107. P3-T004 is Completed with conditional acceptance under D109. P3-T005 is Completed under D111. P3-T005A is Completed under D113. P3-T006 is Completed under D115. P3-T007 is Completed under D117. P3-T008 and P3-T009 are Completed under D120. P3-T010 is Completed under D122. P3-T011 and P3-T012 are Completed under D126. P3-T013 and P3-T014 are Completed under D128. P3-T015, P3-T016 and P3-T017 are Completed under D131. P3-T018 and P3-T019 are Completed under D134. P3-T020 and P3-T021 are Completed under D136. P3-T021A is Completed under D139. P4 is Completed under D196 within the revised restricted Development scope. P5–P33 remain Planned. [P2 architecture approval record](P2_ARCHITECTURE_APPROVAL_RECORD.md) · [Readiness assessment](P2_READINESS_ASSESSMENT.md). [Current technology stack](TECHNOLOGY_STACK.md).

D043 sets Android-first client sequencing with one shared backend and separate public and staff clients. Android can launch independently of iOS and member web completion. P2 direction and conditional provider status are recorded in D085–D091. D053 plans Local development, Development, Staging and Production with isolated credentials and data. [Client Platform Strategy](CLIENT_PLATFORM_STRATEGY.md) · [Development Environments](DEVELOPMENT_ENVIRONMENTS.md).

Use separate replaceable interfaces for photo/video verification, liveness, government ID, age assurance and targeted screening. P2 owns contracts, deployment, monitoring and migration design. No provider is selected or activated. Keep provider credentials outside Founder Center. [Targeted Safety Screening Specification](TARGETED_SAFETY_SCREENING_SPECIFICATION.md).

The technical design must support independently configurable geographic availability, versioned policy and locale data, separate device-language defaults and dating location, and server-side readiness enforcement. Country availability must be configurable. Preserve the approved event time model and protected account access under market restrictions. [Market Activation Specification](MARKET_ACTIVATION_SPECIFICATION.md) · [Localization Specification](LOCALIZATION_SPECIFICATION.md).

D026 defines reusable product policies and server-authoritative timing, state and recovery outcomes. [Hot Match technical contracts](HOT_MATCH_TECHNICAL_SPECIFICATION.md) define the architecture and transaction design. Capacity evidence remains pending. [Dating Program Engine](DATING_PROGRAM_ENGINE_SPECIFICATION.md).

The server enforces the approved [staff authorization architecture](P0_GOVERNANCE_APPROVAL_RECORD.md) separately from membership entitlements. Package and individual grants remain subject to protected role boundaries, scope, expiry and immediate revocation. Detailed capability mappings and implementation evidence remain open.

D057 below is the historical P0.8 recommendation. D085–D091 now define current direction and validation gates. Independent environments and server-owned permissions and entitlements still apply.

## P0.8.4 — Technical architecture direction

Carry the following recommended technology stack into P2 for final evaluation:

- Primary database: PostgreSQL.
- Geographic extension: PostGIS.
- Initial database hosting: Supabase.
- Authentication candidate: Supabase Auth.
- Backend: NestJS with Fastify.
- ORM: Prisma with spatial SQL where necessary.
- Android: Kotlin and Jetpack Compose.
- iOS: Swift and SwiftUI.
- Founder Center: Next.js and TypeScript.
- Public website: Next.js and TypeScript.
- Member web: Next.js and TypeScript.
- Cache: Redis.
- Background jobs: BullMQ.
- Real-time communication: WebSockets.
- Object storage: Cloudflare R2 remains a general candidate. D213 selects private Supabase Storage as the initial provider for P6 profile media behind a centralized adapter. [Media storage architecture](MEDIA_STORAGE_ARCHITECTURE.md)
- Android push notifications: Firebase Cloud Messaging.
- iOS push notifications: Apple Push Notification service.
- API documentation: OpenAPI.
- Local infrastructure: Docker.
- Monitoring: OpenTelemetry.
- Source control: GitHub.

Prefer an initial modular monolith.

Introduce additional infrastructure or independent services only when justified by operational, security or scalability requirements.

Keep the technology stack classified as recommended and pending final P2 architecture approval.

Do not provision services or select paid plans.

D057 supplied the P0.8 candidate list for P2. D055 brings Android and administration integration into P3 and server-side entitlement foundations before P19. Define the minimal entitlement contract during foundation work and validate the ordinary discovery and Hot Match integration contracts before dependent implementation.
