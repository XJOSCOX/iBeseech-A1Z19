# HTTP Resource Protection

D148 authorizes these local foundation controls for the health-only API. The server configuration parser owns the defaults and inclusive bounds. Blank, malformed and out-of-range overrides fail startup. Accepted values are whole decimal numbers. Local configuration follows the API's existing fallback and process precedence. Hosted values come only from the process. Client configuration contains none of these settings.

| Setting | Default | Inclusive bounds | Purpose |
|---|---:|---:|---|
| `HTTP_RECEIPT_TIMEOUT_MS` | 5,000 | 500–15,000 | Node HTTP header and request receipt budget. Small health requests need limited receive time. The sweep interval is 500 ms. |
| `HTTP_HANDLER_TIMEOUT_MS` | 7,000 | 500–20,000 | Fastify route lifecycle budget from routing through response. Must exceed receipt and be below socket inactivity. |
| `HTTP_CONNECTION_TIMEOUT_MS` | 12,000 | 1,000–30,000 | Fastify socket inactivity budget. It leaves time for an admitted response within the handler budget. |
| `HTTP_KEEP_ALIVE_TIMEOUT_MS` | 3,000 | 500–10,000 | Idle time after a response. Allows brief connection reuse on constrained compute. |
| `HTTP_MAX_URL_BYTES` | 2,048 | 256–4,096 | Whole request target, including query, as observed by the application. Current health paths require little space. |
| `HTTP_MAX_BODY_BYTES` | 16,384 | 256–65,536 | Early declared-size check and Fastify body-parser cap for applicable routes. Current health routes require no body. |
| `HTTP_GENERAL_REQUESTS_PER_WINDOW` | 120 | 10–240 | Shared 10-second request quota for the current process. |
| `HTTP_READINESS_REQUESTS_PER_WINDOW` | 30 | 5–60 | Separate bounded quota for exact `GET /health/ready`. |
| `HTTP_GENERAL_CONCURRENCY` | 32 | 2–64 | Maximum admitted general HTTP responses in progress. |
| `HTTP_READINESS_CONCURRENCY` | 24 | 1–32 | Separate allowance for normal monitoring and coalesced readiness requests, including the existing 20-request single-flight case. |

## Admission and failure behavior

The process keeps two constant-size counters for each of two fixed windows, with monotonic lazy reset. It stores no client identity, headers, URL keys or timestamps per request. Counters reset on restart and are independent across replicas. The response admission slot is released on socket response close, including normal completion. Saturation rejects immediately without a waiter queue. Window rollover permits a bounded burst across the boundary. Exhausting the general quota leaves a bounded readiness allowance. Shared public access can still consume the readiness quota. Query variants and HEAD use the general quota. The readiness cache, one in-flight database check, deadline and shutdown behavior remain unchanged.

Proxy trust stays disabled. Neither the apparent proxy address nor client-supplied forwarded headers determine quota. A shared Render proxy may represent many clients. Application quotas apply only after the request reaches Fastify. Node and Fastify impose receipt, parser, socket and application limits. OS file, socket and queue limits and provider-edge timeouts, quotas and monitoring require separate evidence. This service does not maintain per-client state. Future authentication and media endpoints need distinct owner-approved limits, abuse controls and verified identity attribution.

Parsed requests retain server-generated correlation, fixed message keys and safe diagnostics. Oversized routed targets return 414 `URI_TOO_LONG`, oversized parsed payloads return 413 `PAYLOAD_TOO_LARGE`, and exhausted budgets return 429 `RATE_LIMIT_EXCEEDED` with a validated positive `Retry-After`. The existing invalid-request mapping remains. Handler expiry maps to 503 `SERVICE_UNAVAILABLE` and signals cancellation for cooperative work. Node may return native 408 and close an incomplete HTTP request. Native parsing and socket failures can precede the application error envelope. Fastify's route timer does not cover its synchronous not-found handler. No timeout response establishes that independent downstream work ended. The fixture observes a cooperative handler exiting on abort and the incomplete receipt socket closing. The shared database readiness probe retains its own lifecycle and database budget.

[Fastify server options](https://fastify.dev/docs/latest/Reference/Server/) · [Database protection](DATABASE_RESOURCE_PROTECTION.md) · [Task evidence](P3_FOUNDATION_SECURITY_HARDENING.md).
