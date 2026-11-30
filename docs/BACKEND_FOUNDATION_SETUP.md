# Backend Foundation Setup

## Workspace and dependencies

P3-T006 implements the private `@ibeseech/api` workspace under `apps/api/`. The foundation uses Node.js **24.22.3**, npm **11.19.1**, TypeScript **6.0.3**, NestJS Common, Core, Fastify adapter and Testing **11.2.12**, Fastify **5.12.8**, Reflect Metadata **0.2.2**, and RxJS **7.8.2**. Node types are pinned to **24.19.4**. The adapter and direct Fastify dependency resolve to the same Fastify version. The root npm lockfile remains authoritative. [NestJS 11.2.12 release](https://github.com/nestjs/nest/releases/tag/v11.2.12) · [NestJS HTTP adapters](https://docs.nestjs.com/techniques/performance).

| Path within `apps/api` | Purpose |
|---|---|
| `src/main.ts`, `src/api-process.ts` | Compiled entry point, fixed diagnostics and process shutdown signals |
| `src/bootstrap.ts` | Nest creation, Fastify initialization, validated binding and startup cleanup |
| `src/app.module.ts` | Modular root and explicit injected configuration |
| `src/config/api-configuration.ts` | Core field selection, environment precedence and existing server-side parser |
| `src/database/database.module.ts`, `src/database/database.service.ts` | Nest dependency injection and lifecycle ownership of the Prisma runtime |
| `tests/application.test.mjs` | Configuration, dependency injection, Fastify injection and test-only HTTP route |
| `tests/process.test.mjs` | Compiled child processes, actual loopback HTTP, port conflicts and shutdown |
| `package.json`, `tsconfig.json` | Private package, scripts and inherited strict compiler settings |
| `dist/` | Ignored compiled application |

## Configuration and bootstrap

The configuration boundary selects `APP_NAME`, `APP_ENV`, `PORT`, and `LOG_LEVEL` and validates them with `@ibeseech/configuration/server`. The Nest module receives only the validated application settings under `API_CONFIGURATION`. The runtime connector receives only the core settings and the runtime `DATABASE_URL` separately. [Database integration](BACKEND_DATABASE_INTEGRATION.md). Both Nest and Fastify request logging are disabled. The startup process emits the structured `http.listener.started` event at info and more verbose levels. Startup failures emit safe structured diagnostics and exit with status 1. [Log fields and local testing](BACKEND_STRUCTURED_LOGGING.md).

1. Process-supplied values are authoritative, including explicitly empty inputs. Missing or invalid core settings fail through the centralized parser.
2. With no explicit environment or with `APP_ENV=local`, missing fields may fall back to the ignored repository-root `.env`. The path is resolved relative to the API module and works from other working directories. Only the four application fields and `DATABASE_URL` leave the loader. If all five are supplied by the process, the file is skipped.
3. With explicit `development`, `staging` or `production`, supply the core settings and `DATABASE_URL` through the process environment. The database connector accepts only local and authorized Development profiles. The loader skips the local file. Hosted deployments can inject these settings without changing the parser or the configuration provider.

Application construction initializes Nest and Fastify and verifies database identity before binding a socket. The process opens the validated port on **127.0.0.1** by default. P3-T011 prepares binding to **0.0.0.0** only for explicit process-authorized Render Development. Deployment remains separately gated. [Hosted settings](RENDER_DEVELOPMENT_SETUP.md). CORS and proxy trust are disabled. P3-T010 exposes only the local health, liveness and readiness routes. Product, Swagger and administrative routes remain deferred. Unmapped HTTP requests return the [standardized P3-T008 404](BACKEND_ERROR_HANDLING.md) and omit the URL. [P3-T009 structured logging](BACKEND_STRUCTURED_LOGGING.md) correlates requests and emits safe lifecycle events.

The process handles SIGINT and SIGTERM by closing the Nest application and releasing the database pool once. Bind failures close the attempted application and exit with a safe message. Compiled process tests verify port release and successful shutdown, including on Windows through a test-only signal event bridge.

## Commands

Run from the repository root. The Windows workspace checks can use `npm --script-shell=cmd.exe` where the sandbox's default script shell has limitations.

| Command | Purpose |
|---|---|
| `npm ci --ignore-scripts` | Install from the pinned root lockfile. |
| `npm run build:api` | Build configuration, generate Prisma and build the database workspace, then compile the API. |
| `npm run dev --workspace @ibeseech/api` | Build and start the compiled local API with the [project CA loaded](BACKEND_DATABASE_INTEGRATION.md#start-and-test-locally). |
| `npm start --workspace @ibeseech/api` | Start the already compiled API with Node. |
| `npm run typecheck --workspace @ibeseech/api` | Build the configuration and database dependencies and check the API without emitting its output. |
| `npm test --workspace @ibeseech/api` | Build and run the API tests. |
| `npm run typecheck`, `npm test` | Run the applicable checks across the configuration, database and API workspaces. |

The approved local sample uses `PORT=3100` and listens at `http://127.0.0.1:3100`. Process-supplied ports retain precedence, including future authorized Render configuration. An unmapped path returns HTTP 404 by design. P3-T007 requires a verified database connection at startup. [P3-T010 health and readiness](BACKEND_HEALTH_ENDPOINTS.md) runs on the same loopback listener. [Database integration](BACKEND_DATABASE_INTEGRATION.md) · [Accepted transport foundation](Tasks/Completed/P3-T006.md).

### PowerShell terminal output

Start the API with the same `npm run dev --workspace @ibeseech/api` command. The root `.npmrc` sets `progress=false` and `color=false` alongside `engine-strict=true` and `save-exact=true`. This turns off npm's spinner and colors while retaining normal build messages and diagnostics.

Prisma initializes its own terminal styling. The database workspace runs the installed Prisma generator with color disabled in that process. The base TypeScript configuration uses plain diagnostics. Build failures still return their normal nonzero status, and application events remain structured JSON.

The original spinner and Prisma styling were both reproduced under Git Bash and Command Prompt when run from interactive PowerShell. npm continues to use the configured script shell. A Windows terminal may still use its own cursor and title controls to render the session. [Terminal correction evidence](Tasks/Completed/P3-T010.md#terminal-output-correction)

D148 adds process-wide admission and explicit HTTP budgets while keeping proxy trust off. Preserve the rate and deadline contract and shared health probe. [HTTP protection](HTTP_RESOURCE_PROTECTION.md).
