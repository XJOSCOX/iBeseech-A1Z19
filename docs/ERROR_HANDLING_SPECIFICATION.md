# Error Handling Specification

D098 defines localized, stable `REGISTRATION_CAPACITY_REACHED` for a properly scoped eligible new-account attempt denied by capacity. Preserve generic public authentication behavior, existing-member continuity and no exposure of infrastructure or member counts. [Registration capacity specification](REGISTRATION_CAPACITY_SPECIFICATION.md).

Use centralized NestJS exception filters and normalized domain failures across REST, WebSocket requests and jobs. Provider/driver exceptions are mapped at the adapter boundary and retain sanitized context for diagnostics. Unexpected errors become stable generic responses. Do not swallow exceptions. Handle expected cancellation distinctly and propagate failure when recovery fails. Never return stack traces, raw SQL, database/provider credentials, authentication tokens or internal security details.

## REST error envelope

| Field | Contract |
|---|---|
| `code` | Stable machine-readable error code, version-compatible. |
| `messageKey` | Safe localization key with optional safe fallback `message`. Never include internal messages or untrusted display values. |
| `requestId` | Opaque request identifier returned consistently in response metadata and safe logs. Related requests may share a server-side correlation ID. |
| `retryable` | Whether the failure may be transient. Client still must have an idempotent operation or approved retry guard. |
| `fields` | Optional array of allowlisted field keys and safe codes. Do not echo submitted values or sensitive policy state. |
| `retryAfterSeconds` | Optional validated server delay when known, aligned with HTTP Retry-After where applicable. |

| Status | Meaning and examples |
|---|---|
| 400 | Malformed or invalid request and safe field codes. |
| 401 | Session missing or expired. Trigger approved restoration/sign-in without exposing authentication internals. |
| 403 | Valid identity lacks authority. Use 404 consistently when existence itself is protected. |
| 404 | Missing or concealed resource. |
| 409 | Stale revision, incompatible idempotency reuse or concurrent state conflict. Refetch before retry where applicable. |
| 429 | Rate budget exceeded with safe retry timing if available. |
| 500 | Generic unexpected failure with request ID. |
| 503 | Transient unavailable dependency or service, with bounded retry guidance if safe. |

WebSocket command error frames use code, message key, request ID and retryability plus an optional retry delay. Authorize before sending any resource detail. A revoked subscription stops receiving data immediately. Use sanitized close semantics for invalid session/transport and authorized cursor reset for recoverable gaps. Never replay a failed mutation without its approved idempotency key.

Background job failure records include job ID/type/version, correlation ID, safe normalized code, attempt and bounded retry classification. Record provider details only as approved sanitized references. Terminal policy failures are not retried. Retry transient work with jitter and bounded attempts, and quarantine/review non-retryable or exhausted work with current authorization before any manual replay.

Android and web present explicit loading, content success, empty results, validation, session expiry, denied access, network failure, offline, throttled, conflict, provider outage and unexpected states. Preserve input safely where allowed, present localized recovery choices and avoid auto-submitting non-idempotent actions. Distinguish expired authentication from authorization denial. Test offline-to-online recovery, delayed retries, conflict refetch and redaction. [API architecture](API_ARCHITECTURE.md) · [Real-time contracts](REALTIME_ARCHITECTURE.md) · [Logging](LOGGING_OBSERVABILITY_SPECIFICATION.md).
