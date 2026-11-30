# Android Networking

D133 authorizes P3-T018 and P3-T019. The existing Android `:app` module uses the D132 Development HTTPS origin from `core/config/AppConfiguration.kt`. `core/network/api` contains fixed Retrofit endpoints, `client` owns the shared pooled OkHttp instance, `model` contains typed health state, and `diagnostics` handles correlation and bounded retry metadata. `data/repository/HealthRepository.kt` coordinates probes. The Development source set owns its connectivity ViewModel and Compose section.

Retrofit 3.0.0, OkHttp 4.12.1, Kotlin serialization JSON 1.9.0 with compiler plugin 2.2.10, coroutines Android 1.10.2, and Lifecycle ViewModel Compose 2.10.0 are pinned. MockWebServer 4.12.1 is JVM-test-only. Toolchain, Material 3, preferences and other existing pins were retained. [Retrofit changelog](https://github.com/square/retrofit/blob/trunk/CHANGELOG.md) · [OkHttp 4.12.1](https://github.com/square/okhttp/releases/tag/parent-4.12.1) · [Serialization compatibility](https://github.com/Kotlin/kotlinx.serialization/releases/tag/v1.9.0).

| Control | Behavior |
|---|---|
| Origin and TLS | Exact built-in HTTPS host and port. Standard certificate and hostname validation. Redirects and fallback are disabled. No custom trust, certificate pinning or credential interceptors. |
| Timeouts | 10s connect, 30s read, 10s write and 35s overall per request. Explicit checks stop at the first failure. A longer read budget allows for a possible hosted wake-up, without labeling slowness as a confirmed cold start. |
| Payload | Decoded bodies capped at 16 KiB at transport, including error bodies and compressed responses after decoding. The happy path requires JSON, HTTP 200 and the expected status. The socket and bounded read run on OkHttp's worker threads. |
| Retry | No automatic retry or polling. An explicit user check is single-flight. HTTP 429 or 503 Retry-After is validated and the manual action waits at most 300s. A 503 Retry-After value that would trigger an automatic OkHttp follow-up is removed. |
| Lifecycle | Compose collects the ViewModel's StateFlow with lifecycle awareness. The ViewModel cancels requests when cleared and survives ordinary Activity recreation. Cancelled probes return to Idle. |
| Diagnostics | Only fixed GET route identifiers, numeric HTTP status and duration, a validated lowercase UUIDv4 correlation ID, and fixed failure categories are represented. No request/response logging or raw messages. |

`GET /health` and `GET /health/live` return `{"status":"alive"}`. `GET /health/ready` returns `{"status":"ready"}` on 200. A backend 503 service-unavailable envelope on readiness indicates the server responded and is not ready. A reachable server alone never yields Available. See the [server contracts](BACKEND_HEALTH_ENDPOINTS.md).

T018 added INTERNET. T019 also adds ACCESS_NETWORK_STATE for offline classification. [Localized errors](ANDROID_ERROR_HANDLING.md). Cleartext and backup remain disabled. Shared app networking can expose a future authenticated-request integration seam at client setup after P4 policy is enforced. D157 requires two-account Development password validation before separately approved Google. Verified email OTP and password retirement are deferred to a pre-Production milestone. Production is passwordless. No authentication or token storage is active.

## P3-T018 validation

`gradlew.bat :app:assembleDevelopmentDebug :app:testDevelopmentDebugUnitTest :app:lintDevelopmentDebug :app:assembleDevelopmentDebugAndroidTest ktlintCheck --console=plain` exited 0. All 26 unique JVM cases passed, including 13 isolated networking fixtures and 13 previous foundation/design/appearance/localization cases. The instrumentation APK compiled and did not run. Lint reported zero errors and 14 version or target advisories. The Development preview definitions compiled.

The mock transport uses an origin-checked test-only bridge to a local MockWebServer. Cases cover all health endpoints, non-readiness, status and schema errors, bounded payloads, failure and timeout, cancellation and concurrent checks, host and redirect restrictions, retry and redacted diagnostics. API fixture tests never contact hosted infrastructure.

One bounded Windows HTTPS GET per canonical endpoint returned 200 with trusted TLS, the expected body and a valid correlation identifier. Measured elapsed times were 330ms for health, 148ms for liveness and 253ms for readiness. This was a host-side check. The owner later confirmed APK update and successful Wi-Fi, mobile data, offline and recovery checks under D134. Scoped documentation review was accepted. Automated device instrumentation remains unverified.
