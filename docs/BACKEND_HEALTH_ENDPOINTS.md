# Backend Health Endpoints

P3-T010 implemented local HTTP probes under D121. P3-T011 preserves loopback by default and prepares the same probes for an explicitly authorized Render Development listener. The health module uses the existing NestJS database service, error contract and request logging. It uses one managed Prisma client and the existing two-connection pool. No credentials, configuration values, dependency identities or member information are returned.

| GET path | Meaning | Response |
|---|---|---|
| `/health` | General process health. Alias of `/health/live`. | 200 and `{"status":"alive"}` |
| `/health/live` | The process can serve HTTP. Independent of the database once HTTP is listening. | 200 and `{"status":"alive"}` |
| `/health/ready` | Initialization succeeded, the process is serving, and a bounded database probe confirms readiness. | 200 and `{"status":"ready"}`, or standardized 503 `SERVICE_UNAVAILABLE` |

All responses carry the server-generated `X-Request-Id` header and `Cache-Control: no-store`, including readiness failures. The 503 contains the normal status, stable code, message key, safe message, matching request ID and retryability. It carries no reason that distinguishes database failure, timeout or shutdown. Unmapped routes retain the standardized 404. [REST error contract](BACKEND_ERROR_HANDLING.md)

## Probe and shutdown behavior

On startup the existing runtime identity check must succeed before HTTP binds. Ongoing readiness uses the same restricted client to execute a parameterized read-only `SELECT $1::integer AS ready` with the constant value 1. This query checks basic database responsiveness and does not inspect tables or validate future domain data.

- Readiness requests share one query per process. The result, including failure, is cached for one second using monotonic time. The cache can briefly report the previous state after a database state change.
- A fresh probe has a one-second HTTP response deadline. A deadline produces 503 and retains the single query slot until Prisma settles. The existing driver timeouts remain five seconds for connection acquisition or establishment and twelve seconds for queries. The HTTP deadline does not cancel the underlying query. Sustained polling cannot launch parallel readiness queries.
- There is no background polling or retry loop. A new request can probe again after the prior query settles and its cached result expires. The database role retains its four-connection limit.
- SIGINT and SIGTERM mark the service unready at the start of graceful shutdown, before closing HTTP. In-flight readiness callers receive the unavailable result as soon as the readiness state is marked. Nest then closes HTTP and the existing database service closes the pool. Liveness can still report 200 while the listener can respond during drain.

Successful health checks are logged at trace only. Failures keep their normal severity, approved route label, safe error code and server-generated request ID. The logging path uses fixed route templates rather than caller-supplied URLs. [Structured logging](BACKEND_STRUCTURED_LOGGING.md)

## Future Render health check

Use `/health/ready` as the recommended HTTP health-check path for a separately approved Render web service because it verifies the critical database before the service receives traffic. Render uses its configured path both during deployment and for running instances. A sustained database outage can therefore remove the instance from routing and eventually trigger a restart. Review that trade-off during deployment approval. P3-T012 remains the separate deployment gate. [Deployment status](HOSTED_BACKEND_DEPLOYMENT.md). [Render health check behavior](https://render.com/docs/health-checks)

## Owner manual test

From the repository root in PowerShell, start the backend with the existing ignored project CA and private runtime configuration:

```powershell
$env:NODE_EXTRA_CA_CERTS = (Resolve-Path -LiteralPath 'local-config/supabase-ca.pem').Path
$env:LOG_LEVEL = 'trace'
npm run dev --workspace @ibeseech/api
```

After `http.listener.started`, use another terminal:

```powershell
curl.exe -i http://127.0.0.1:3100/health
curl.exe -i http://127.0.0.1:3100/health/live
curl.exe -i http://127.0.0.1:3100/health/ready
curl.exe -i http://127.0.0.1:3100/
```

Expect the two alive responses and one ready response with 200, then the standardized 404. Compare the response request ID with the corresponding `http.request.completed` line. Press Ctrl+C in the API terminal, look for `database.cleanup.completed` and `application.shutdown.completed`, and rerun the same start command to verify port reuse.

Failure, timeout and recovery cases are exercised with deterministic local fixtures. Keep the shared database undisturbed during manual testing. Provider-internal TLS and RISK-025 remain open. [Task evidence](Tasks/Completed/P3-T010.md)

## Captured responses

The live Development check confirmed HTTP 200 with `{"status":"alive"}` on both liveness paths. Six concurrent requests to `/health/ready` returned HTTP 200 with `{"status":"ready"}`, and instrumentation observed one parameterized query. One response carried request ID `511595c5-2286-4e09-81bf-8d9723da0fed`, matching this trace record:

```json
{"timestamp":"2026-11-29T19:17:48.590Z","level":"trace","event":"http.request.completed","application":"iBeseech","environment":"development","module":"http","requestId":"511595c5-2286-4e09-81bf-8d9723da0fed","method":"GET","route":"/health/ready","statusCode":200,"durationMs":97}
```

The unmapped root still returned HTTP 404:

```json
{"statusCode":404,"code":"RESOURCE_NOT_FOUND","messageKey":"error.resource_not_found","message":"Resource not found.","requestId":"7a29e8bd-ae3c-4472-947d-16d6a0cca67c","retryable":false}
```

A separate local fixture with a failing database probe returned HTTP 503 and `Cache-Control: no-store`:

```json
{"statusCode":503,"code":"SERVICE_UNAVAILABLE","messageKey":"error.service_unavailable","message":"Service unavailable.","requestId":"a1088ae0-c103-4383-aa47-83ecff639fa2","retryable":true}
```
