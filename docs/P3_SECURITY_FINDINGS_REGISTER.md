# P3 Foundation Security Findings Register

SEC-P3-004 is Closed under D149. All other findings remain Open. Severity expresses impact and likelihood. Confidence expresses evidence quality. A gate marked Conditional requires either remediation or explicit owner acceptance of a documented restricted-scope mitigation. Gates are evaluated independently. No entry authorizes remediation.

| Finding | Severity | Confidence | P3 closure | P4 implementation | Authentication activation | Public launch |
|---|---|---|---|---|---|---|
| SEC-P3-001 HTTP availability limits | Medium | High for source, unknown at edge | Conditional | No | Yes | Yes |
| SEC-P3-002 Database statement deadlines | Medium | High for source, unknown at provider | Conditional | No | Yes | Yes |
| SEC-P3-003 Founder Center browser isolation | Low | High for source | No | No | No | Yes for hosted staff functionality |
| SEC-P3-004 Gradle wrapper version drift | Low | High | No | No | Resolved for this finding | Resolved for this finding |
| SEC-P3-005 Brand icon distribution rights | Informational | High for packaging, unknown for rights | No | No | No | Yes if artwork is retained |
| SEC-P3-006 Dashboard credential revocation evidence | Informational, existing incident | Owner confirmation only | Conditional under D109 | No | Yes | Yes |
| SEC-P3-007 Provider controls and rollout evidence | Informational | Mixed | Conditional | No | Yes | Yes |
| SEC-P3-008 Provider authentication enforcement | Informational, future gate | High for documented scope, unknown in project | No | No for disabled implementation | Yes | Yes |

## SEC-P3-001 — HTTP availability limits

The Fastify adapter sets proxy trust off and owns request correlation and error masking. Existing fixtures verify malformed input, body size and media handling. Source does not set an explicit request-receipt deadline, full URL budget or application or edge request quota. Current preconditions are a reachable health-only process and sustained demand exceeding local or provider limits. Availability is the impact. Health cache, probe coalescing, default framework size checks and absence of write routes reduce exposure. Owner authorization for a backend and possibly platform hardening task is required. Verify effective edge and process deadlines, size limits and quotas using bounded local fixtures and sanitized provider configuration evidence. [Adapter](../apps/api/src/common/errors/foundation-adapter.ts) · [Health service](../apps/api/src/health/health.service.ts).

## SEC-P3-002 — Database statement deadlines

Runtime pool options configure a client query timeout. Only the catalog inspection establishes a local server-side statement timeout. The role bootstrap establishes the search path but does not set a server-side statement or lock timeout. Existing readiness checks keep one outstanding slot and bound HTTP response latency. Under database slowdown or future locking workloads, client timeout does not by itself establish backend cancellation and can prolong resource occupation or readiness failure. Owner authorization for database foundation hardening is required. Demonstrate effective per-role or transaction budgets and cancellation using isolated future fixtures, with rollback and pool recovery checks. [Pool](../database/src/configuration.ts) · [Role bootstrap](../database/security/bootstrap.sql) · [Catalog inspection](../database/src/inspect-development.ts).

## SEC-P3-003 — Founder Center browser isolation

The loopback launcher and static shell limit impact. Production-style CSP permits inline script and style. Source does not independently enforce a request Host and Origin policy. Exposure depends on a browser-origin boundary failure, untrusted local process or future unsafe content or stateful feature. Current impact is limited by absence of data, sessions and privileged writes. Require separate Founder Center security authorization before implementing a private gateway, explicit trusted origins and script policy and reviewing browser trust boundaries. Verify framing, content security and request-origin controls on the independently reviewed release. [Headers](../apps/founder/src/config/security.ts) · [Launcher](../apps/founder/scripts/next-local.mjs).

## SEC-P3-004 — Gradle wrapper version drift

The checked-in JAR matches Gradle's published wrapper digest for earlier 9.x releases. It differs from the official 9.6.0 wrapper. The configured 9.6.0 distribution digest matches Gradle's official checksum. An authenticated earlier wrapper reduces supply-chain uncertainty. Version drift could omit changes in the current bootstrap and weakens reproducibility. Owner authorization for a tooling task is required before replacing it. Verify both publisher hashes and reproduce the approved Android suites on the unified wrapper. [Tracked wrapper properties](../apps/android/gradle/wrapper/gradle-wrapper.properties) · [Publisher digests](https://gradle.org/release-checksums/).

## SEC-P3-005 — Brand icon distribution rights

Development packages Google and Facebook PNGs whose sources are recorded in the entry experience. The three fonts have packaged licenses. Public distribution terms for the two marks were not evidenced. If the icons ship publicly, unauthorized or nonconforming use could require replacement. Require owner and qualified legal or brand review. Verify current distribution guidelines and provenance or approve replacement. [Entry asset provenance](ANDROID_ENTRY_EXPERIENCE.md).

## SEC-P3-006 — Dashboard credential revocation evidence

RISK-025 records exposure of Supabase dashboard session credentials and a GitHub OAuth credential in earlier automation output. Owner-confirmed revocations reduce risk. Independent evidence of invalidation, access expiry and OAuth withdrawal and review for potential past misuse remain absent. Potential impact follows dashboard privileges and OAuth scopes while credentials remain valid. Obtain sanitized provider evidence and independent review before activation. D109 governs restricted Development and owner approval is required for closure. Never include tokens in evidence. [Risk record](PROJECT_RISK_REGISTER.md#risk-025--supabase-dashboard-credential-exposure).

## SEC-P3-007 — Provider controls and rollout evidence

P3-T024 verifies TLS to the public API and the PostgreSQL pooler, scoped identity and role attributes. It does not prove current Render deployment settings, provider-internal TLS, automatic grants and RLS settings, or live migration behavior. A future rollout with misconfigured settings could expose routes or credentials or permit unintended schema access. Exact-SHA approval, earlier Auto-Deploy Off confirmation, role isolation and Data API Off screenshot review mitigate the current boundary. Provider and migration validation require separate authority. Obtain non-secret dashboard evidence and provider transport confirmation, verify role/ACL and object RLS at the first authorized migration, and retain tester and rollout restrictions. [Integration evidence](P3_FOUNDATION_INTEGRATION_TESTING.md).

## SEC-P3-008 — Provider authentication enforcement

D129 requires the restricted Development method sequence and passwordless Production. Public provider documentation describes password and OTP operations, a user-creation hook and rate limits. It does not establish effective independent grants, allowlisting for existing identities, or absence of a direct provider route around application policy in this project. Consequences after activation could include unauthorized sign-in, unintended account creation or password access after cutover. Auth is inactive now. Require a separate authorized P4 design and activation review, establish provider and backend controls and produce positive and negative evidence before any actual authentication. [Prerequisites](P4_AUTHENTICATION_SECURITY_PREREQUISITES.md).

## P3-T025A remediation evidence

The historical finding descriptions above record P3-T025 observations. D148 authorized only the three corrections below. D149 records the current dispositions below. The current hosted service has no verified deployment of these controls.

| Finding | Local correction and verification | Recommended disposition and next owner action |
|---|---|---|
| SEC-P3-001 | Centralized Node and Fastify budgets, fixed two-bucket rate and concurrency limits, validated errors and continuation of the health single-flight behavior. The resource fixtures verified slow receipt cleanup, handler abort and release, 413/414/429 responses and independence from forwarded headers. [Configuration values and source behavior](HTTP_RESOURCE_PROTECTION.md) | Locally remediated and owner-accepted under D149. Hosted verification pending. Verify effective provider-edge budgeting, readiness cadence and exact deployment before authentication activation. Preserve the P3 and public release gates above. |
| SEC-P3-002 | Pool onConnect verifies 750 ms statement, 250 ms lock and 2,000 ms idle transaction deadlines for each physical runtime connection. Client query timeout is 1,500 ms. Local PostgreSQL and Prisma proved server cancellation, lock and idle timeout, rollback and replacement. [Runtime and source design](DATABASE_RESOURCE_PROTECTION.md) | Locally remediated and owner-accepted under D149. Hosted verification pending for the deployed process. The authorized preflight verified deadlines on two simultaneous Supavisor client connections and a replacement. No role edit was required. Authentication and public gates remain. |
| SEC-P3-004 | The tracked bootstrap JAR matches Gradle's published 9.6.0 digest. Distribution pin and approved Android toolchain remain. [Digests and Android evidence](P3_FOUNDATION_SECURITY_HARDENING.md#implementation) | Corrected, locally verified and owner-accepted under D149. Closed. No hosted change applies. Other release gates remain in force. |

[Exact rollout and hosted preflight evidence](P3_HOSTED_SECURITY_ROLLOUT.md).

## P3-T025A hosted rollout follow-up

SEC-P3-001 and SEC-P3-002 remain Open and locally owner-accepted under D149. The owner reports deploying the candidate and supplied successful startup evidence. Three independent canonical health requests passed. SEC-P3-001 retains exact live provenance, operational monitoring, provider-edge and attribution gates. SEC-P3-002 has direct hosted preflight verification and conditional deployed startup evidence through the candidate initializer after the live SHA is tied to the log sequence. The deployed database sessions were not directly inspected. SEC-P3-004 remains Closed. No other finding, progression gate or risk disposition changes. [Evidence and pending verification](P3_HOSTED_SECURITY_ROLLOUT.md#hosted-rollout-verification--2026-11-29-central).
