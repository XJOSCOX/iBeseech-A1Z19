# Repository Structure

D092 defines a proposed monorepo layout. Keep the existing docs and task lifecycle. Validate exact workspace, Gradle, package boundaries, Prisma paths and script invocation before finalizing ownership or scaffolding. Create directories when an approved task adds real content. No iOS or member web scaffold before their own phases.

| Path | Owner and contract |
|---|---|
| `apps/android/` | Native Android and its Gradle wrapper, settings, catalog and feature/core code. Consumes versioned API DTOs, not TypeScript runtime modules. |
| `apps/api/` | Modular NestJS/Fastify backend and worker entry points from one release. Owns authoritative server policy and database adapter wiring. |
| `apps/admin/` | Separate Next.js Founder Center. Owns staff UX and server integration behind D087. |
| `apps/website/` | Separate Next.js public website. Owns public legal/help/info routes. Has no access to admin app internals or private configuration. |
| `packages/contracts/` | Versioned published API, event and job contracts, safe shared types/fixtures and generated projections where approved. No runtime business rule authority. |
| `packages/validation/` | Reusable pure transport-shape validators where schemas genuinely overlap. Keep contextual rules and authorization with owning backend domains. |
| `packages/configuration/` | Proposed package for safe typed schemas and defaults with explicit environment-specific exports. Only owning server processes load sensitive settings. Keep admin-only declarations out of public package outputs. |
| `database/prisma/` | Prisma source schema/configuration as supported by the pinned tool. API owns schema semantics; shared review covers persistence and authorization. |
| `database/migrations/` | Single authoritative versioned history, including reviewed raw SQL for PostGIS, constraints and security. |
| `database/seeds/` | Versioned synthetic fixtures. Refuse unintended environments, production-derived data or personal information. |
| `infrastructure/docker/` | Future approved reproducible local runtime configuration without secrets. |
| `infrastructure/deployment/` | Future approved deployment manifests, runtime boundaries and recovery instructions. No paid or hosted activation through repository layout. |
| `scripts/` | Repeatable local checks or recovery tooling with explicit environment scope and clear exit behavior when authorized. |
| `tests/` | Cross-application/contract/performance tests and shared synthetic fixtures. Keep feature unit tests near their owner where appropriate. |
| `docs/` and `docs/Tasks/` | Existing specifications, decisions and task lifecycle, preserving Backlog, In Progress and Completed. |

## Ownership and dependency rules

Dependencies flow from app entrypoints toward owned feature/service boundaries and pure shared contracts. Shared packages cannot import applications. Public and staff apps must not import each other. Public browser artifacts may import only browser-safe exports. Prefer generated/versioned per-platform models over hand-maintained duplications. The API alone uses persistence adapters. Feature ownership covers public contracts, concurrency implications, security and local tests. Changes affecting multiple owners need independent cross-boundary review.

Use one Prisma migration history. Document one config-resolution root and one deployment entrypoint. Verify that selected Prisma supports an explicit schema path and separate migrations path, including CLI invocations from the repository root and API workspace. If the compatible CLI cannot support the proposed split, return a single colocated layout for review; no parallel ORM, hosted dashboard or ad-hoc SQL history. npm workspaces and Android's independent Gradle build coexist at the repository level if validated. [Prisma path configuration](https://docs.prisma.io/docs/orm/reference/prisma-config-reference) · [Engineering standards](ENGINEERING_STANDARDS.md).
