# Backend Coding Standards

Maintain the NestJS/Fastify modular monolith. A module owns its domain, write model, DTOs, services and supporting adapters. Export explicit application interfaces or events. Avoid cycles with ownership correction or a stable dependency direction rather than circular injection. Keep HTTP, background jobs and realtime as separate entry adapters within the same release boundary.

| Responsibility | Standard |
|---|---|
| Controllers and transport DTOs | Parse route semantics, bind safe request context, call services and map responses. Keep domain decisions and data access outside controllers. Guard input with runtime schemas, bounds, allowlists and compatible contract versions. |
| Guards, interceptors and filters | Guards verify current identity and scope; services also enforce resource-level policy. Interceptors handle request context, metrics and safe output projection. Central filters map known failures and redact unexpected exceptions. |
| Services and domain | Execute named use cases with explicit policies and transaction boundaries. Keep reusable pure business logic in its owning module, close to its policy source. |
| Data access | Use narrow repository/data interfaces for meaningful ownership, complex queries or portability. Use Prisma capabilities directly within the owning adapter where appropriate. Avoid a generic layer that mirrors Prisma. |
| External adapters | Keep provider mapping, credentials, retries and failure details within the adapter. Domain receives normalized outcomes and safe projections. |
| Jobs and realtime | Reauthorize at consumption/delivery. Use versioned contracts, durable outbox where required, idempotent commands, ordered projections and bounded retries. |
| Configuration and infrastructure | Parse per-process settings at the composition boundary. Keep secrets and infrastructure clients private. Specialized runtime dependencies flow into services by explicit interfaces. |

Use strict types, server-owned authorization and safe dependency outage handling. Enforce transactions through owning module services and integrate cross-module effects with approved transactions or events. [API architecture](API_ARCHITECTURE.md) · [Database operations](DATABASE_OPERATION_STANDARDS.md) · [Logging](LOGGING_OBSERVABILITY_SPECIFICATION.md).

P3-T006 puts process environment loading and signal registration at the entry point, Fastify and Nest construction in the bootstrap module, and validated application settings behind a single DI provider. The API binds to loopback pending authorized hosting. P3-T007 owns the Prisma handle through a dedicated Nest module and handles database startup before HTTP. [Backend setup](BACKEND_FOUNDATION_SETUP.md) · [Database integration](BACKEND_DATABASE_INTEGRATION.md).

P3-T008 uses one safe REST error boundary for Nest and Fastify. P3-T009 shares the server request ID and allowlists structured diagnostic fields. Added routes must keep request payloads and raw path data outside log events. [Error contract](BACKEND_ERROR_HANDLING.md) · [Logging contract](BACKEND_STRUCTURED_LOGGING.md).
