# Backend Structured Logging

P3-T009 implements local structured HTTP and lifecycle diagnostics under D119. Fastify supplies request, response and timing hooks. Its built-in Pino logger can serialize request data and is disabled alongside the Nest framework logger. A small JSON writer uses only fixed events and explicitly selected fields, including for configuration failures before Fastify is initialized. It runs with the existing dependencies and root lockfile.

| Source | Responsibility |
|---|---|
| `apps/api/src/common/logging/log-events.ts` | Stable lifecycle event names, modules and severity thresholds. |
| `apps/api/src/common/logging/backend-logger.ts` | Safe field selection, JSON serialization, severity filtering and stream routing. |
| `apps/api/src/common/logging/request-logging.ts` | One request completion event per response, sharing the [error contract](BACKEND_ERROR_HANDLING.md) request ID and normalized error code. |
| `apps/api/src/api-process.ts`, `apps/api/src/database/database.service.ts` | Startup, listener, database initialization, failure, shutdown and cleanup events. |

## Fields and level filtering

Every record has an ISO UTC timestamp, string severity, stable event name, application, environment and module. HTTP completion adds the server request ID, allowlisted method, route classification, status and elapsed milliseconds, with a stable error code when present. Unmatched requests use `unmatched`. Health requests use the three fixed P3-T010 route labels. Other handled routes use `unclassified`. Framework errors handled before the normal hook chain measure from framework handling. The process emits a completion event once even where more than one Fastify path can observe the response.

`LOG_LEVEL` comes from the centralized parser. Supported thresholds are `trace`, `debug`, `info`, `warn`, `error`, `fatal` and `silent`. Successful health requests use trace. Other successful requests use info, client errors warn, and server errors error. Trace through info go to standard output. Warn through fatal go to standard error. An invalid core configuration uses a fixed error event, safe default application and unknown environment. Failure to write a diagnostic does not alter the HTTP response or block cleanup.

Request bodies, response bodies, raw URLs and parameters, headers, cookies, session and OAuth tokens, OTP values, database and provider credentials, identity or biometric evidence, precise location, member messages and private staff gateway paths are outside the projection. Framework error messages, stacks, and nested objects are never passed to the writer. Sink output uses plain JSON with one record per line. This is diagnostics only. [Security requirements](SECURITY_IMPLEMENTATION_SPECIFICATION.md) · [Observability and audit boundary](LOGGING_OBSERVABILITY_SPECIFICATION.md)

## Registration failures

After an iBeseech registration reservation, the backend writes `auth.registration.failed` at `warn` when provisioning, the initial password grant, token verification, provider session revocation or application admission fails. The only event-specific fields are the allowlisted `stage`, allowlisted `category` and `elapsedMs`, measured from the start of reserved work. The event distinguishes a timeout, failure before receiving a provider response, HTTP rejection, denied proof, unavailable dependency and unexpected failure. It contains no provider error text, request or operation identifier, email, credential or token. Registration keeps the neutral HTTP 202 receipt and its existing reconciliation behavior. Duplicate outcomes do not emit this event.

## Local manual check

From the repository root in PowerShell, with the existing private configuration and project CA, run:

```powershell
$env:NODE_EXTRA_CA_CERTS = (Resolve-Path -LiteralPath 'local-config/supabase-ca.pem').Path
$env:LOG_LEVEL = 'info'
npm run dev --workspace @ibeseech/api
```

Wait for `http.listener.started`, which follows `database.connection.established`. In a second terminal run:

```powershell
curl.exe -i http://127.0.0.1:3100/
```

Expect HTTP 404 with `RESOURCE_NOT_FOUND`. Compare `X-Request-Id`, the body `requestId` and the `http.request.completed` log entry. Both terminals can be used without exposing database credentials. Press Ctrl+C in the server terminal. Look for `database.cleanup.completed` and `application.shutdown.completed`. Starting again verifies port reuse.

Hosted log transport, retention and monitoring infrastructure remain separately gated. The live evidence covers verified client-to-pooler TLS, with provider-internal TLS and RISK-025 still open. [Task evidence](Tasks/Completed/P3-T009.md).

## Captured Development response and log

One of three simultaneous live requests returned the following response and completion record. The request ID also matched the `X-Request-Id` header.

```json
{"statusCode":404,"code":"RESOURCE_NOT_FOUND","messageKey":"error.resource_not_found","message":"Resource not found.","requestId":"3223bb86-dc79-40b2-a4e6-bcc5a791df51","retryable":false}
```

```json
{"timestamp":"2026-11-29T13:09:59.090Z","level":"warn","event":"http.request.completed","application":"iBeseech","environment":"development","module":"http","requestId":"3223bb86-dc79-40b2-a4e6-bcc5a791df51","method":"GET","route":"unmatched","statusCode":404,"durationMs":2,"errorCode":"RESOURCE_NOT_FOUND"}
```
