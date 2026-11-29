# Technical Architecture

D043 sets Android-first client sequencing with one shared backend and separate public and staff clients. Android can launch independently of iOS and member web completion. Technology and provider proposals below remain for P2. D053 plans Local development, Development, Staging and Production with isolated credentials and data. [Client Platform Strategy](CLIENT_PLATFORM_STRATEGY.md) · [Development Environments](DEVELOPMENT_ENVIRONMENTS.md).

Use separate replaceable interfaces for photo/video verification, liveness, government ID, age assurance and targeted screening. P2 owns contracts, deployment, monitoring and migration design. No provider is selected or activated. Keep provider credentials outside Founder Center. [Targeted Safety Screening Specification](TARGETED_SAFETY_SCREENING_SPECIFICATION.md).

P2 must design independently configurable geographic availability, versioned policy and locale data, separate device-language defaults and dating location, and server-side readiness enforcement. Country availability must be configurable. Preserve the approved event time model and protected account access under market restrictions. [Market Activation Specification](MARKET_ACTIVATION_SPECIFICATION.md) · [Localization Specification](LOCALIZATION_SPECIFICATION.md).

D026 defines reusable product policies and server-authoritative timing, state and recovery outcomes. P2 must specify technical architecture, transaction boundaries, retries, monitoring and capacity. [Dating Program Engine](DATING_PROGRAM_ENGINE_SPECIFICATION.md).

The server enforces the approved [staff authorization architecture](P0_GOVERNANCE_APPROVAL_RECORD.md) separately from membership entitlements. Package and individual grants remain subject to protected role boundaries, scope, expiry and immediate revocation. Technology and implementation decisions remain for P2.

Status: Planning baseline v1.0 — proposals require owner approval.

Proposed modular monolith: NestJS/Fastify API, PostgreSQL/PostGIS, Prisma, Supabase Auth/hosting, Redis/BullMQ, WebSockets, Cloudflare R2, Next.js web/admin/site, Kotlin Compose Android, SwiftUI iOS, FCM/APNs, OpenAPI, Docker, OpenTelemetry. Apple/Google billing and Stripe where permitted. Independent repository, credentials and environments. Server owns permissions and entitlements. Start small; introduce infrastructure only when justified. Validate vendor costs, authentication and deployment choices in P2.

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
- Object storage: Cloudflare R2.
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

D057 supplies the current recommended candidate list for P2. D055 brings Android and administration integration into P3 and server-side entitlement foundations before P19. Define the minimal entitlement contract during foundation work and validate the ordinary discovery and Hot Match integration contracts before dependent implementation.
