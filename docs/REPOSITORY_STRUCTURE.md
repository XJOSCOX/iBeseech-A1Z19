# Repository Structure

D092 defines a proposed monorepo layout. Keep the existing docs and task lifecycle. Validate exact workspace, Gradle, package boundaries, Prisma paths and script invocation before finalizing ownership or scaffolding. Create directories when an approved task adds real content. No iOS or member web scaffold before their own phases.

| Path | Owner and contract |
|---|---|
| `apps/android/` | Native Android and its Gradle wrapper, settings, catalog and feature/core code. Consumes versioned API DTOs, not TypeScript runtime modules. |
| `apps/api/` | Modular NestJS/Fastify backend and worker entry points from one release. Owns authoritative server policy and database adapter wiring. |
| `apps/founder/` | Separate Next.js Founder Center. Owns staff UX and server integration behind D087. |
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

## Implemented root workspace

P3-T002 establishes the private root package, root npm lockfile, strict shared TypeScript configuration, quality tooling and `scripts/check-workspaces.mjs`. This is the actual structure alongside the existing `docs/`. P3-T003 adds the private configuration workspace, its controlled exports, tests and sanitized `.env.example`. Other app, shared-package, database, infrastructure and cross-application test paths remain reserved until authorized.

npm workspace entries are `apps/api`, `apps/founder`, `apps/website` and `packages/*`. Android remains outside npm and uses independent Gradle dependency management when authorized. Each app owns its manifest, dependencies and leaf TypeScript config. The base has strict shared compiler controls. Each leaf chooses its own module and module resolution (e.g. NodeNext or Bundler), emit and framework settings. Sharing dependencies at the root does not permit cross-app imports. Keep each workspace manifest `"private": true`; the root lint command checks that policy before ESLint and the flag prevents normal npm publication.

Use Node.js 24.22.3 and npm 11.19.1. Run `npm ci --ignore-scripts` for this version of the workspace. The single root lockfile records dependency resolution. Update exact pins through a reviewed task and keep the manifest and lockfile together. No subproject npm lockfile or Android tooling is needed for this foundation.

| Root command | Scope |
|---|---|
| `npm run lint` | Private-manifest enforcement and ESLint for supported JavaScript and TypeScript files. |
| `npm run format` | Prettier write for supported repository code/config. Existing Markdown and the generated lockfile are excluded. |
| `npm run format:check` | Same formatting scope in read-only check mode. |

P3-T002 established the root validation mechanism. Configuration and database checks were added in the subsequent foundation tasks. P3-T006 integrates the API into the same typecheck and test commands. Temporary validation proved both NodeNext and Bundler inheritance, without adding an application config. See the [P3-T002](Tasks/Completed/P3-T002.md) evidence.

The configuration package exposes distinct `@ibeseech/configuration/client` and Node-only `@ibeseech/configuration/server` entries. Consumer apps own environment loading and validation at startup. No wildcard re-export of server modules is allowed. Scoped database and provider accessors belong in explicitly authorized server entry points. [environment configuration specification](ENVIRONMENT_CONFIGURATION_SPECIFICATION.md#p3-t003-implemented-contract).

## Implemented database workspace

P3-T005 adds private `@ibeseech/database` at `database/`. It owns `prisma7.config.ts`, `prisma/schema.prisma`, `migrations/`, `src/`, `tests/` and ignored generated output. Root workspace privacy checks cover it through the new workspace entry. No application models, seed directory or second migration history exist. [Database setup](PRISMA_DATABASE_SETUP.md#workspace-and-versions).

## Implemented backend workspace

`apps/api/` contains the private `@ibeseech/api` package with source under `src/`, compiled files under ignored `dist/`, and Node tests under `tests/`. The API build first builds the configuration workspace and uses the shared strict TypeScript baseline. The API has no domain modules yet. [Workspace and commands](BACKEND_FOUNDATION_SETUP.md#workspace-and-dependencies).

## Backend database dependency

P3-T007 adds the private database workspace to the API dependency graph. The API build compiles configuration, then generates Prisma and builds the database workspace, then compiles the API. Database injection and lifecycle code live in `apps/api/src/database/`. [Integration details](BACKEND_DATABASE_INTEGRATION.md).

P3-T013 adopts the owner-created project under `apps/android`. It contains one `:app` module, one Gradle wrapper and one version catalog. MainActivity delegates to a small Compose surface in the base package. Android remains outside npm workspaces. [Android setup](ANDROID_FOUNDATION_SETUP.md).

P3-T014 places the typed Android environment projection in `app/src/main/java/com/ibeseech/app/core/config/`. D132 later removed the Local Android source set. Development resources live in `app/src/development/`. [Android environment configuration](ANDROID_ENVIRONMENT_CONFIGURATION.md).

The [Android design system](ANDROID_DESIGN_SYSTEM.md) centralizes Material 3 palettes, tokens and reusable components. The showcase is compiled from the Development source set. Local has a neutral shell.

Android networking lives in `core/network`, with the health repository in `data/repository` and its diagnostic UI under the Development source set. [Android networking](ANDROID_NETWORKING.md).

The typed Android failure and message mapping lives in `core/error`. The common locale resources contain error copy and the Development source set owns connectivity labels. [Error handling](ANDROID_ERROR_HANDLING.md).

The Development source set owns typed navigation in `navigation/`, reusable non-interactive destination UI in `feature/preview/` and the existing separate tools screen. [Android navigation](ANDROID_NAVIGATION.md).

The entry and native legal viewer live under the Development `feature/entry/` package. The three authoritative policy files remain under `docs/legal/`; generated Android assets remain in build output. [Legal integration](LEGAL_DOCUMENT_INTEGRATION.md).
