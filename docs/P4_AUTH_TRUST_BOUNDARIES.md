# P4 Authentication Trust Boundaries

D171 replaces the fixed tester policy for separately authorized Development self-registration. Preserve direct-provider enforcement, immutable identities and D156. D172 uses effective backend availability for visibility. [Current registration and session contract](P4_CONFIGURABLE_REGISTRATION_AND_DURABLE_SESSIONS.md).

P4-T001 recommendation for owner review. No changes to the agreed [P4 activation gates](P4_ACTIVATION_GATES.md).

```mermaid
flowchart LR
    device["Android • untrusted input and public identifiers"]
    direct["Any client • original provider hostname"]
    google["Google or mail delivery • separately approved"]
    subgraph provider["Supabase Auth boundary"]
        auth["Provider Auth endpoints"]
        hooks["Provider settings and restricted hooks"]
        auth --> hooks
    end
    subgraph app["iBeseech backend boundary"]
        api["NestJS • auth mediation and protected endpoints"]
        guard["Session, eligibility, legal and restriction checks"]
        store["Private application data • session and admission state"]
        adapter["Future authorized Supabase adapter"]
        api --> guard --> store
        api --> adapter
    end
    admin["Separate privileged identity and server-side secret store"]
    device --> api
    direct --> auth
    adapter --> auth
    hooks -. "Restricted policy lookup if approved" .-> store
    google -. "Future identity or email proof" .-> auth
    admin -. "Individually authorized provisioning" .-> auth
```

The Supabase project identifier and publishable or legacy anon keys are public inputs. Public Auth operations can remain reachable at the provider hostname when mediated by NestJS. A private API, UI visibility, DNS alias, application CORS settings and disabled Data API do not establish an Auth ingress restriction. Supabase's database network restrictions cover database connections. Treat elevated server credentials, provisioning authority and signing keys as separately protected secrets. Android receives only its own scoped session credential. Application stores remain private, using existing database isolation and no client-facing role promotion based on Auth claims. [API keys](https://supabase.com/docs/guides/api/api-keys), [network restrictions](https://supabase.com/docs/guides/platform/network-restrictions), [enforcement matrix](P4_AUTH_ENFORCEMENT_MATRIX.md).

D156 requires the NestJS authentication contract to translate at the adapter boundary. Carry verified issuer/subject and the required normalized session evidence across that boundary. Keep account IDs, session security state, authorization, legal acceptance and admission with iBeseech. Identity associations and session links are application records without provider-table foreign keys. Candidate C remains subject to managed provider proof, and only the approved Supabase adapter may be implemented in its separately authorized task. [Provider independence architecture](PROVIDER_INDEPENDENCE_ARCHITECTURE.md).

## Architecture options

| Option | Security and direct access | Free, cost and operations | Sessions, consistency, scale and mobility |
|---|---|---|---|
| A. Direct Supabase integration with independent NestJS authorization | Provider remains exposed. App checks can deny iBeseech access, while direct provider requests and state changes rely on provider controls. | Basic integration fits Free. Lowest initial complexity, fewer backend exchanges, dispersed monitoring and control. Adding stronger provider controls may cost more. | Device holds provider session, backend must validate every protected operation, and account reconciliation spans provider and application. Native OTP and Google fit the provider SDK. Direct reliance makes later isolation and retirement harder. |
| B. NestJS mediation | Centralizes route budgets, eligibility, app sessions and redaction. Original provider hostname still applies its own policies and can independently issue or mutate. | Free-compatible for basic provider use. Additional backend capacity, state, support and dependency monitoring. | Centralizes session and admission checks, requires multi-instance request serialization and recovery. Browser callbacks or native Google exchange can be mediated. Can switch provider adapters while retaining IDs only with an approved subject reconciliation. |
| C. Supabase provider controls and hooks combined with NestJS mediation | Provider settings, creation and issuance hooks are defense in depth. Conditional on preventing forbidden operations and proving downstream effects across direct paths. | Candidate Free baseline using limited hooks. Higher complexity, policy drift monitoring, hook latency and failure budget, narrowly scoped grants and shared outage handling. Possible later delivery cost. | Durable app session/admission state and consistent provider checks. Per-subject state and atomic limits must scale past one process. OTP and Google remain possible only after independent evidence. Account and provider mappings can remain stable when approved restrictions work. |
| D. Supported isolation | Consider only a documented Auth ingress mechanism that also closes access through the original hostname and alternate routes, or an isolated deployment of supported Supabase Auth with private ingress. Dedicated managed projects separate environments but still need effective endpoint controls. Avoid assuming that DB IP filters, an API proxy or a paid hook close all paths. | Managed isolation feasibility and plan costs remain unverified. Self-hosting requires independent infrastructure approval and brings patching, monitoring, availability, backup, audit and incident-response costs. | Exclusive ingress could centralize all verification/admission, with added availability and capacity obligations. OTP and Google must support approved callbacks and secure exchange. Moving identity stores requires explicit mapping, verified ownership, recovery planning and session invalidation. |

Recommend C as the least disruptive candidate for further validation. A and B alone leave the provider enforcement gap. Advance D for owner consideration if C cannot fully enforce the initial stage or future OTP. Retain the disabled state for any unsupported method. No custom password storage or verification, provider change or paid plan is proposed for approval here.

## Configuration precedence

| Control | Current repository state | Intended role |
|---|---|---|
| `AUTH_EMAIL_AVAILABLE` | Existing centralized input | Parent availability for approved email methods. |
| `AUTH_PASSWORD_SIGNIN_AVAILABLE`, `AUTH_OTP_SIGNIN_AVAILABLE` | Proposed separate server-owned inputs | Individual kill switches. Default disabled until separately approved, with positive environment and method allowlists. |
| `AUTH_GOOGLE_AVAILABLE` | Existing centralized input | Enable Google for the same two testers only after accepted restricted password lifecycle proof and approved OD-011/012 gates. Password and Google may coexist in authorized Development. |
| `AUTH_PHONE_AVAILABLE`, `PHONE_CONFIRMATION_AVAILABLE` | Existing separate inputs | Both remain off in restricted Development. Confirmation does not confer phone sign-in or waive protected eligibility. |
| `PUBLIC_REGISTRATION_ALLOWED` | Existing centralized input | Independent of authentication. Remains off, including all direct provider signup paths and all market activation states. |

Apply hard environment policy and individual activation authority first, then effective provider and app controls, per-subject and session gates, then the Android presentation response. Production denies password grants, enrollment and recovery-driven credential creation independently of flags. Environment mismatch, invalid configuration, unknown methods, unexpected claims, absent policy or state, and failed required checks deny access. A provider capability mismatch blocks activation. Keep OTP and unapproved recovery disabled through both P4 stages at provider and backend boundaries. The [intended configuration states](ENVIRONMENT_CONFIGURATION_SPECIFICATION.md#d157--intended-development-authentication-states) are future settings. Each Android method can be enabled and visible, disabled and visible, or hidden as a presentation choice. A presentation override cannot make an unavailable method functional. Facebook remains preview-only and phone remains disabled. [Authentication specification](AUTHENTICATION_SPECIFICATION.md), [P4 activation gates](P4_ACTIVATION_GATES.md).

## Candidate session contract

1. Authenticate provider access tokens using the pinned environment issuer and its authenticated JWKS source, with a fixed asymmetric algorithm allowlist. Choose ES256 or RS256 only as explicitly supported and approved for the project. Reject unsigned tokens, algorithm or key-type substitution, unapproved legacy HMAC, unknown keys after a bounded refresh, invalid audience, expired or not-yet-valid tokens and invalid claim shapes. Expected audience, skew and lifetimes need approval. Use immutable nonempty provider subject and verified session ID and reject anonymous or unresolved principals. Verify expiry independently of the UI and enforce app event/status at every protected operation. [JWTs](https://supabase.com/docs/guides/auth/jwts), [JWT signing keys](https://supabase.com/docs/guides/auth/signing-keys).
2. Bind approved session provenance at establishment, including issuer, subject, provider session ID, permitted initial method and environment. Consider an opaque application session on Android with provider refresh credentials held server-side under encryption and restricted access, subject to OD-008. Verify signed provider claims and flow evidence. Unknown provenance or token refresh without an approved original binding denies access. Persist only the fields needed for revocation, freshness, duplicate prevention and audit. Use server-authoritative time, revocation epoch or state, expiry and account restriction reads at each protected operation and session restoration. A valid provider token alone confers no member or staff authorization.
3. Supabase rotates refresh tokens with default short reuse tolerance of ten seconds and a parent-token exception. Independently serialize refresh per session across concurrent callers, atomically store new credentials and version, reject stale overwrites, and handle ambiguous network completion with a bounded, safe retry policy. Investigate repeated reuse and terminate the app binding on definitive invalidation. Free’s native session features still require app-owned idle and absolute expiry if approved, immediate revocation, method-provenance checks, and a fail-closed policy during provider or state outages. [Sessions and refresh reuse](https://supabase.com/docs/guides/auth/sessions).
4. On restoration, keep the neutral startup screen until session and full eligibility are resolved. Route to login on expiration with failed refresh or sign-out. Restriction, incomplete onboarding, verification and legal status govern any remaining destination. On sign-out, invalidate the application binding first, clear device credentials and attempt authorized provider revocation with retry and security monitoring. Deny after revocation even if a previously issued JWT passes signature and expiry checks. Credential metadata is separate from installation Welcome and no preview state establishes a session. [Sign-out](https://supabase.com/docs/reference/javascript/auth-signout).
5. Persist only needed device credentials in private storage encrypted with a non-exportable Android Keystore-backed key. Keep short-lived credentials out of saved UI state, backup, data extraction, Intents, URLs, analytics and logs. Fail safely on key loss, unreadable state or OS restore. Verify supported Android API levels, reinstall and process-loss behavior separately. [Android Keystore](https://developer.android.com/privacy-and-security/keystore).

## Admission, legal and abuse boundaries

Installation Welcome completion is local and separate from provider identity. Provider authentication cannot provision or reactivate a member on its own. D098 requires atomic, idempotent member admission with a unique issuer/subject binding, authoritative capacity and eligibility, race-safe reconciliation, and denial if capacity policy or state cannot be established. A known eligible account may resume subject to session and policy checks. Counts, defaults, zero semantics, deletion and bootstrap remain under OD-057. Keep denied/orphaned provider identities away from member access. Define reconciler authority and cleanup under separate approval. Enforceable versioned legal acceptance is a separately authorized durable event under D137/138 and OD-013. Apply onboarding, verification, real account restrictions and market gates before member access. Keep OD-058 advisory alerts deferred to P5/P11 and Founder Center local/read-only within the approved P4 boundary. [Registration capacity](REGISTRATION_CAPACITY_SPECIFICATION.md), [foundation handoff](P4_FOUNDATION_HANDOFF.md), [legal requirements](LEGAL_REQUIREMENTS.md).

Maintain existing P3 HTTP request limits, resource guardrails and provider-edge requirements. Before activation, enforce provider and app quotas, bounded dependency timeouts and concurrency, backoff and redacted security events. Use trusted proxy chain configuration that strips client-supplied forwarding values and validates configured intermediaries. Attribute by trusted ingress plus immutable subject or blinded identifier and project-level budgets. Provider-forwarded IP support described for server-side requests requires supported configuration and protected credentials. Verify behavior with spoofed headers and across network changes. Published provider defaults include 150 token requests per five minutes per IP and 30 verification requests per five minutes per IP, with separate sending, recovery and signup limits. Check effective limits and apply stricter application quotas as needed. Use separate budgets and audit signals for password failures, OTP send and verify, refresh races/reuse, recovery, linking and registration. Avoid reflecting account existence and avoid allowing account lockout solely through another client’s retries. Availability and denial must remain safe when a provider quota is exhausted. [Supabase rate limits](https://supabase.com/docs/guides/auth/rate-limits), [security prerequisites](P4_AUTHENTICATION_SECURITY_PREREQUISITES.md).
