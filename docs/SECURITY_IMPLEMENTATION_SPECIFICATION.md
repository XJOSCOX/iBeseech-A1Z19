# Security Implementation Specification

P2.19 applies the [logging safeguards](LOGGING_OBSERVABILITY_SPECIFICATION.md) and [safe error contracts](ERROR_HANDLING_SPECIFICATION.md) to sensitive data, staff authorization and provider boundaries.

Scope approved through D085–D091. Apply deny by default across REST, WebSockets, database, workers and storage. Treat every identifier as untrusted and verify object-level scope in the authoritative service. Staff MFA, recent authentication, expiry, scoped grants, permission conflicts and independent appeal review are checked at each relevant decision. Members cannot hold privileged access. Founder alone can permanently ban. Administrators have approved temporary authority up to 90 days, and delegated Moderators up to seven days. Administrative privileges yield no dating advantage or unrestricted private conversation access. Review only authorized evidence in a scoped case. Maintain two public verification levels and minimum age 18. No biometric or screening processing on real users until legal, consent, provider, accessibility, security and operating evidence clears AUD-002/003.

| Boundary | Required control and planned evidence |
|---|---|
| Transport and origin | TLS for public and private service traffic, trusted reverse proxy only, strict origin/CSRF checks and independently reviewed same-origin Gateway policy. Test direct origin and stale sessions. |
| APIs, workers and dependencies | Schema allowlists, bounds, idempotency, queue integrity, role/entitlement checks and rate budgets. Review dependency SBOM, licenses, proven provenance and supported releases. |
| Datastore and secrets | Separate workload/migration/audit principals, restricted schema/row scope and environment credentials. Protect sensitive data with envelope encryption and versioned keys. No secret diagnostics. |
| Integrity and privacy | Minimize purpose-specific data and exclude precise location, evidence, raw tokens and messages from telemetry. Apply legal holds only under approved authority. Append-only audit with integrity checks, segregated permissions, traceable redactions and protected backups. |
| Location | Foreground only, manual/approximate fallback, coarse fixed display bands and stable regional buckets, minimum aggregate populations and rate limits. Limit adaptive filtering and repeated sampling. No exact coordinates or ordering precision in projections. Validate through synthetic boundary tests. |
| Media | Per-class quarantine and authorization, isolated private evidence storage, short expiry links only where revocation risk is acceptable, otherwise reauthorized proxy reads. |
| Reliability | Default-disabled live operations, controlled shutdown, independently authorized recovery, isolate dependency failures. Plan drill for credential compromise, data disclosure, restore and outbound-provider isolation. |

## AUD-001 P4/P5 boundary

P4 must not create an accessible privileged mutation route before P5 authorization is enforceable and tested. Keep administrative authentication settings read-only or inaccessible, including route aliases, jobs, configuration APIs and direct provider actions. Controlled local deployment configuration is permitted for authorized work. Test Member and unauthenticated users, staff without scope, expired/revoked delegation, stale MFA or session, direct backend route, socket and queued side effects. Expect a denial with no write, provider effect or leaked policy details. AUD-001 remains open until evidence exists. AUD-002 and AUD-003 remain open. [Technical acceptance](TECHNICAL_ACCEPTANCE_SPECIFICATION.md) · [Private gateway](PRIVATE_ADMINISTRATION_GATEWAY.md).

## Permanent credential handling

D109 applies to all phases. The owner performs external provider authentication manually. Codex must never inspect, retrieve, capture, print or expose credential-bearing browser authentication redirects, authentication URL fragments, OAuth access or refresh tokens, browser session cookies, credential-bearing browser storage, passwords, database credentials or provider secret keys. Authorized integrations may read application credentials programmatically from approved environment configuration. Never display or record the values. Use redacted validation and non-sensitive provider evidence.

Application database roles must stay independent and restricted to the `ibeseech` boundary. The server derives transaction-local identity from authenticated authority, and absent context denies row access. Externally supplied identifiers never establish database identity. [Database RLS design and verification](DATABASE_SECURITY_SETUP.md#rls-design).

P3-T008 and P3-T009 use server-generated correlation, fixed response codes and an allowlisted structured diagnostic projection. Request targets, headers, exception details and credential-bearing objects stay outside both contracts. [Error handling](BACKEND_ERROR_HANDLING.md) · [Structured logging](BACKEND_STRUCTURED_LOGGING.md).

P3-T010 health endpoints are limited to loopback. They return minimal process or readiness status and safe errors, with server request correlation and no-store headers. Readiness uses the existing restricted PostgreSQL client and does not query user data. [Health security boundary](BACKEND_HEALTH_ENDPOINTS.md)

D129 requires provider and backend enforcement for the future restricted Development password phase. Test direct Supabase grants and admission boundaries and verify Production passwords fail even when environment flags request them. No Founder Center override can permit this. [Authentication requirements](AUTHENTICATION_SPECIFICATION.md#d129--restricted-development-authentication-sequence).
