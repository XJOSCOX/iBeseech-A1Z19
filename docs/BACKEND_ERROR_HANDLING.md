# Backend Error Handling

P3-T008 implements the REST portion of the [error specification](ERROR_HANDLING_SPECIFICATION.md) under D119. Nest controller failures, unmapped routes and Fastify request failures share one response builder. Low-level HTTP framing failures rejected before Fastify creates a request remain transport errors.

```json
{
  "statusCode": 404,
  "code": "RESOURCE_NOT_FOUND",
  "messageKey": "error.resource_not_found",
  "message": "Resource not found.",
  "requestId": "d1dffd34-2b77-421b-abfd-3ab01cadee68",
  "retryable": false
}
```

The body and `X-Request-Id` header carry the same server-generated UUID. Fastify ignores identifiers supplied by clients and also returns the generated header on successful requests. Human-readable messages are fixed fallbacks. Future clients can use the stable code and localization key. The API never copies exception responses, SQL diagnostics, submitted field values or internal paths into the body.

| HTTP status | Supported codes |
|---|---|
| 400 | `INVALID_REQUEST`, `VALIDATION_FAILED` |
| 401 | `AUTHENTICATION_REQUIRED` |
| 403 | `FORBIDDEN_OPERATION` |
| 404 | `RESOURCE_NOT_FOUND` |
| 409 | `CONFLICT`, `CONSTRAINT_CONFLICT`, `TRANSACTION_CONFLICT` |
| 413 | `PAYLOAD_TOO_LARGE` |
| 414 | `URI_TOO_LONG` |
| 415 | `UNSUPPORTED_MEDIA_TYPE` |
| 422 | `VALIDATION_FAILED` when supplied by an explicit Nest HTTP exception |
| 429 | `RATE_LIMIT_EXCEEDED` |
| 500 | `INTERNAL_SERVER_ERROR` |
| 503 | `SERVICE_UNAVAILABLE`, `DEPENDENCY_UNAVAILABLE`, `DEPENDENCY_TIMEOUT` |

Other valid 4xx and 5xx statuses from Nest retain their numeric status with a generic client or server code. An unidentified exception returns 500. A 401 includes the applicable authentication challenge, with Bearer as the foundation default. Optional validation details are limited to `body`, `query`, `params` or `headers` and the fixed `INVALID` code. Optional `retryAfterSeconds` is a bounded whole-second value from application policy and matches the `Retry-After` header. `retryable` on 429 and 503 signals possible transience. Clients still need an approved retry guard or an idempotent operation.

The database workspace classifies applicable Prisma and PostgreSQL error types, including connection failure, timeout, constraint conflict and transaction conflict. It passes only a small category to the API. Unexpected database errors become generic 500 responses. No automatic database retries are introduced. D098 reserves `REGISTRATION_CAPACITY_REACHED` for the authorized P4 admission flow. The exact registration rejection status remains pending.

The implementation lives in `apps/api/src/common/errors/`, with request ID generation in `apps/api/src/common/request-correlation.ts` and database classification in `database/src/request-errors.ts`. [Task evidence](Tasks/In%20Progress/P3-T008.md) · [Backend setup](BACKEND_FOUNDATION_SETUP.md)
