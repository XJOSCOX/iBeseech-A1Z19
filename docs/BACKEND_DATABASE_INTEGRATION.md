# Backend Database Integration

P3-T007 under D116 integrates the private `@ibeseech/database` workspace into the local NestJS/Fastify API. It reuses Prisma Client and the PostgreSQL adapter at 7.10.1 and pg at 8.23.1. The API adds one internal workspace dependency and uses the authoritative root npm lockfile.

| Path | Responsibility |
|---|---|
| `apps/api/src/database/database.module.ts` | Registers and exports the singleton `DatabaseService` through Nest dependency injection. |
| `apps/api/src/database/database.service.ts` | Owns one managed client per backend process and gates lifecycle initialization and shutdown. |
| `apps/api/src/bootstrap.ts`, `apps/api/src/api-process.ts` | Wait for Nest initialization before binding HTTP. Close HTTP and release the database on shutdown or startup failure. |
| `database/src/client.ts`, `database/src/development-runtime.ts` | Reuse the existing adapter and pool. Enforce the authorized Development target and verify the database identity with a read-only probe. |

## Runtime configuration and security

The API uses core application settings and only the runtime `DATABASE_URL` from the centralized configuration package. The injected application settings contain no credentials. The loader selects the runtime URL separately, prefers explicitly supplied process settings and skips the local file when the environment is explicitly non-local. Application and migration credentials retain separate permissions. Migration, bootstrap and other provider credentials stay outside the API configuration.

The connector accepts the dedicated Development project through its Oregon shared session pooler on port 5432. It checks the project in the pooler username against a pinned digest, and accepts the runtime role only. Startup is limited to the local and Development profiles. The authorized URL includes an explicit TLS mode. The database factory requires certificate chain and hostname validation, including for `sslmode=require`, and prevents URL options from overriding TLS. The minimal query verifies the live database, login and effective user `ibeseech_runtime`, the restricted search path `pg_catalog, ibeseech, pg_temp`, and schema USAGE without CREATE. HTTP opens after that query succeeds.

The pool is reused across the process. It allows two connections, a 5-second connection establishment and pool acquisition timeout, a 10-second idle timeout, and a 1,500 ms default client query deadline, with a 750 ms PostgreSQL statement timeout. `DEVELOPMENT_DATABASE_STATEMENT_TIMEOUT_MS=4000` sets a 4,000 ms statement deadline and a 4,750 ms client deadline in Development. The per-connection initializer verifies them before use and retains the 250 ms lock and 2,000 ms idle-in-transaction limits. Hosted Development uses the same validated deadlines for the separate signed staff pool and member pool. The startup loader reads the override only from server process inputs. The local Founder gateway keeps its existing local deadlines. Other member runtime environments retain the shared defaults. Nest caps the startup wait at 20 seconds and closes a late handle. Startup has no automatic retry loop. The role limit remains four connections for the existing Development database. One local and one future Render process would consume up to four in total. Count other runtime sessions and overlapping processes in that budget before authorized deployment.

On SIGINT or SIGTERM, Nest closes HTTP and disconnects Prisma once. On a failed connection, identity check or HTTP bind, startup exits with a redacted diagnostic and releases any initialized resources. [P3-T008 standardizes HTTP errors](BACKEND_ERROR_HANDLING.md), [P3-T009 records structured lifecycle diagnostics](BACKEND_STRUCTURED_LOGGING.md), and [P3-T010 adds ongoing readiness](BACKEND_HEALTH_ENDPOINTS.md) using this same managed pool.

## Start and test locally

From the repository root in PowerShell, with the existing private runtime configuration and ignored project CA in place, run:

```powershell
$env:NODE_EXTRA_CA_CERTS = (Resolve-Path -LiteralPath 'local-config/supabase-ca.pem').Path
npm run dev --workspace @ibeseech/api
```

The build compiles configuration, generates the Prisma client and compiles the database workspace, then compiles the API. The startup event is `http.listener.started` at the local sample log level. From a second terminal, check the current local example port:

```powershell
curl.exe -i http://127.0.0.1:3100/
```

Expect HTTP 404 with `RESOURCE_NOT_FOUND` and a matching body and header request ID. [Current error contract](BACKEND_ERROR_HANDLING.md). Press Ctrl+C in the API terminal. Restart with the same command to confirm port reuse. Use the actual configured port if the private process configuration overrides the example.

## Verification and limits

On 2026-11-29 the compiled application started on `127.0.0.1:3100` twice against the actual dedicated Supabase project. The live read-only identity check passed and three unmapped paths returned the then-current JSON 404 in each run. The current 404 contract and correlation evidence are recorded in the [logging guide](BACKEND_STRUCTURED_LOGGING.md). Client-side instrumentation confirmed the pool limits and TLS verification setting. The same program rejected the connection without the project CA in the isolated test process, exited with code 1 and printed only the safe connection error before opening HTTP. Windows test-only delivery of duplicate SIGINT and SIGTERM events verified both shutdown handlers. In each run Prisma ended its pool once, the client pool reported zero connections, the process exited with code 0 and the local port was reusable. The probe performed no writes or migration operations.

All 45 routine automated tests passed, including the 35 existing cases. They use controlled fixtures for deterministic database failure and lifecycle tests. See the [task evidence](Tasks/Completed/P3-T007.md) for commands and outcomes.

The live check verifies client-to-pooler TLS. Provider-internal transport, provider-side session revocation under RISK-025, domain-specific RLS and hosted API deployment remain outside the verified scope. The Data API remains disabled under the recorded Development configuration. D097 and D098, including the two-authorized-test-account limit, remain in force. [Database security setup](DATABASE_SECURITY_SETUP.md) · [Project risk register](PROJECT_RISK_REGISTER.md)

P3-T011 keeps the one managed runtime pool and requires extra CA trust loaded at process startup in explicitly enabled hosted mode. Before any authorized replacement deploy, release local and operator runtime-role connections so the old and new instances can fit within the four-connection role limit. [Hosted certificate and budget](RENDER_DEVELOPMENT_SETUP.md#listener-and-database-boundaries).
