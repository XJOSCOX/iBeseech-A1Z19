# Android Error Handling

`core/error` owns the typed failure model, backend catalog, envelope validation, transport classification and Android resource mapping. The health repository retains sanitized categories and request metadata. Cancellation returns the showcase to Idle and propagates without an error message. An unexpected application exception uses generic localized copy. There is no raw exception or response-body display.

## Backend mapping

The response must match the actual HTTP status, exact code and exact message key below. A valid envelope also requires a string `message`, UUIDv4 `requestId` and Boolean `retryable`. Android discards the raw message. Optional validation entries retain only the approved `body`, `query`, `params` and `headers` section identifiers with code `INVALID`. The GET health probes have no editable fields. Reject an envelope if both valid correlation IDs disagree. Preserve the validated header ID for diagnostics, or use a validated body ID after the envelope passes checks.

| HTTP | Code | Message key |
|---:|---|---|
| 400 | `INVALID_REQUEST` | `invalid_request` |
| 400 | `VALIDATION_FAILED` | `validation_failed` |
| 401 | `AUTHENTICATION_REQUIRED` | `authentication_required` |
| 403 | `FORBIDDEN_OPERATION` | `forbidden_operation` |
| 404 | `RESOURCE_NOT_FOUND` | `resource_not_found` |
| 409 | `CONFLICT` | `conflict` |
| 409 | `CONSTRAINT_CONFLICT` | `constraint_conflict` |
| 409 | `TRANSACTION_CONFLICT` | `transaction_conflict` |
| 413 | `PAYLOAD_TOO_LARGE` | `payload_too_large` |
| 414 | `URI_TOO_LONG` | `uri_too_long` |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | `unsupported_media_type` |
| 429 | `RATE_LIMIT_EXCEEDED` | `rate_limit_exceeded` |
| 500 | `INTERNAL_SERVER_ERROR` | `internal_server_error` |
| 503 | `SERVICE_UNAVAILABLE` | `service_unavailable` |
| 503 | `DEPENDENCY_UNAVAILABLE` | `dependency_unavailable` |
| 503 | `DEPENDENCY_TIMEOUT` | `dependency_timeout` |

Unknown codes, mismatched keys and malformed or inconsistent envelopes fall back to safe Android copy. Generic HTTP handling recognizes 429 and transient gateway responses (502–504) regardless of body format. `REGISTRATION_CAPACITY_REACHED` remains reserved and has no assigned status or behavior. HTTP 401 alone maps to authentication required when the envelope matches. Session expiry has separate copy for authorized future use.

## Transport and retry

Android requests ACCESS_NETWORK_STATE to distinguish the absence of an active network with Internet capability after an I/O failure. Network availability alone does not establish internet access. Offline, general connection failures, DNS errors, certificate and TLS failures, timeouts, serialization failures and generic internal errors use separate failure categories or safe fallback copy. TLS failures preserve standard trust validation and omit Retry.

For HTTP 429 or 503, accept Retry-After as nonnegative delta seconds or an HTTP date. Use a body `retryAfterSeconds` only for a validated envelope and accept it only as a nonnegative integer. Use the longer valid hint when both are provided and cap the delay at 300 seconds. Ignore malformed hints. A valid transport-level header can still govern a malformed body. The cooldown uses monotonic time. It only controls the user's Retry action. Approved transient and recoverable failures can be retried by the user for these idempotent GETs. Active checks reject further submissions. No future non-idempotent retry policy is authorized.

### Password sign-in

A structured Build 17 credential-limit HTTP 429 can carry Retry-After as a positive integral delay in seconds, with a server maximum of 86,400 seconds. Password sign-in uses localized wait text for this validated response and generic rate-limit feedback for absent or invalid metadata. The advisory deadline tracks monotonic elapsed time and survives navigation within the current in-memory sign-in flow for the same address. Resume recomputes the remaining time. Another attempt always requires explicit submission and is subject to the server-side limit. [R2.3-C evidence](audits/P8_2_R2_1/R2_3_C.md#r21-011--credential-cooldown-advice)


The Development showcase presents one localized status or error announcement inline with separate reachability, liveness and readiness results. All 88 text keys, including 24 error strings and 25 connectivity strings, have key and formatting-placeholder parity across English, French, Haitian Creole, Spanish, Portuguese, German, Italian and Dutch. Qualified linguistic review is pending.

## Validation on 2026-11-29

| Check | Actual result |
|---|---|
| `gradlew.bat :app:assembleDevelopmentDebug :app:testDevelopmentDebugUnitTest :app:lintDevelopmentDebug :app:assembleDevelopmentDebugAndroidTest ktlintCheck --console=plain` | Exit 0. Development app and instrumentation APKs and Compose preview definitions compiled. ktlint passed. |
| Android JVM | 53 unique cases, zero failures. 13 preserved cases, 13 fixture cases from T018 and 27 error cases (16 mappings plus 11 malformed, transport, cancellation, retry and fallback cases). The old 26 executions for the T017 baseline duplicated 13 cases across two variants. No Local-only test method was removed. |
| Instrumentation | Five cases compiled, including the Haitian Creole dark-theme error. Device execution remains unverified. |
| Android Lint | Zero errors and 14 advisories: old target API; newer compile SDK; DataStore, Core KTX, Lifecycle Runtime KTX, Lifecycle Runtime Compose, Lifecycle ViewModel Compose, Compose BOM, OkHttp, MockWebServer, Kotlin serialization JSON, coroutines Android, Kotlin Compose and Kotlin serialization plugin versions. Existing API and compatible dependency pins were retained. |
| Local backend | `npm.cmd test` exited 0. All 66 original cases passed (20 configuration, 8 database, 38 API). |
| Hosted HTTPS | One read-only request per Development endpoint during T018 returned HTTP 200 and the expected schema with valid request IDs. [Recorded hosted evidence](ANDROID_NETWORKING.md#p3-t018-validation). |
| Build scope | Only Development debug is enabled. MainActivity is the sole exported app activity. Debug PreviewActivity and the Compose test host are non-exported. The AndroidX profile installer receiver remains permission-protected. INTERNET and ACCESS_NETWORK_STATE are the only platform permissions requested. Backups and cleartext remain disabled. |
| APK inspection | Verified APK signature, unchanged Development identity, SDK 29/36/36, all supported locale tables, fixed Development HTTPS origin and absence of Local, fallback or reserved Production origins, test server classes and recognized credentials. The local APK is ignored by Git. |
| Docs and repository | Checked internal links and anchors, unique decision identifiers, two Awaiting Review rows within one D133 group, 56 outstanding decisions, 12 Disabled markets and staged credential patterns. |

The first complete Android run found that the redirect fixture reused a repository after a terminal HTTP result. Separate fixture instances now verify each redirect independently. The final JVM run passed all cases. The merged Development manifest also revealed inherited exported debug tooling activities. Both were made non-exported. The owner confirmed the physical phone update under D134. Automated instrumentation execution still needs device evidence.

## Development APK and owner validation

Path from the repository root: `apps/android/app/build/outputs/apk/development/debug/app-development-debug.apk`.

| Bytes | SHA-256 |
|---:|---|
| 33884982 | `c49207da0a1d32449cb5908273a43d0d006a3cb7c7d7a4d020922b6941eb3cde` |

1. Open the existing `apps/android` project in Android Studio. Confirm JBR 21 as the Gradle JDK and choose **File → Sync Project with Gradle Files**.
2. In **Build Variants**, select `developmentDebug` for `:app`. Select the authorized phone and click **Run** to update **iBeseech Dev** in place. Confirm the previously saved appearance and language are still selected.
3. Scroll to **API connectivity**. On Wi-Fi, tap **Check connection** and validate **Server reachable**, **Liveness** and **Readiness**. Check the approved origin and correlation ID. Repeat with Wi-Fi off and mobile data on.
4. Turn both Wi-Fi and mobile data off. Run a fresh check and verify the localized no-network message. Restore connectivity and tap **Retry**. Confirm the service recovers.
5. Repeat representative checks in Light and Dark and change languages. Verify accessible wrapping and that appearance and language remain independent.

Under D134 the owner accepted the successful manual phone checks and scoped repository review. Automated device instrumentation and qualified translation review remain pending. [Workflow](Tasks/TASK_WORKFLOW.md).
