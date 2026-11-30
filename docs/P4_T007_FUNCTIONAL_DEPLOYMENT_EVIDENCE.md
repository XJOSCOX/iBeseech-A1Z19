# P4-T007 functional Development deployment

**Status: In Progress.** The owner approved the exact functional candidate `d425094c27128fdc5703db3f78cdb5884be367d5`, imported the private `.env.render` and deployed that revision manually on 2026-11-30. Authentication and registration remain disabled. The previous verified disabled revision `db83d02835e4fc000638c6266355962ab177e7d1` remains the rollback target.

## Deployment and public checks

The owner supplied the Render build and startup evidence below. The independent HTTPS checks confirmed live service behavior. The endpoints do not return a source revision.

| Owner-supplied evidence | Observed value |
| --- | --- |
| npm audit | Zero vulnerabilities reported |
| Build | TypeScript compiled, Prisma Client 7.10.1 generated, and Render reported success |
| Process setting | `WEB_CONCURRENCY=1` |
| Application start | 2026-11-30T15:08:46.402Z |
| Database connected | 2026-11-30T15:08:49.431Z |
| HTTP listener | 2026-11-30T15:08:49.498Z |
| Service | Render reported live |

The independent checks ran from 15:11:40.564Z to 15:11:42.028Z. All requests returned HTTP 200 with authenticated TLS 1.3, eight distinct server-generated request IDs, no cookies and no redirects.

| Endpoint | `api-dev.ibeseech.com` | `ibeseech-api-dev.onrender.com` |
| --- | --- | --- |
| `/health` | Alive, 228 ms | Alive, 250 ms |
| `/health/live` | Alive, 258 ms | Alive, 128 ms |
| `/health/ready` | Ready, 193 ms | Ready, 120 ms |
| `/auth/availability` | All five options false, 144 ms | All five options false, 141 ms |

The five options are email, Facebook, Google, phone and public registration. The canonical URL remains the application base URL. The Render hostname remains the troubleshooting fallback.

At 15:13:46.587Z, nine credential-free POSTs to the disabled `/auth/password` route alternated between the two hostnames in 1,811 ms. The first eight returned HTTP 404 `RESOURCE_NOT_FOUND`. The ninth returned HTTP 429 `RATE_LIMIT_EXCEEDED` with `Retry-After: 10`. All request IDs were distinct. This verifies that the application controller's coarse password-route budget was shared across both hosts in the observed window. It is a separate control from the per-client limiter and does not establish the effective client address or verify one steady process across restarts and deploys. [Controller budget](../apps/api/src/auth/auth-controller.ts)

## Ingress evidence and minimum diagnostic

The deployed candidate only constructs the authentication resolver and client limiter when the password policy is enabled. The disabled availability response exposes neither the effective client address nor the authentication counter. The reported concurrency setting is consistent with the intended topology. It does not prove one steady running process or the effect of its authentication limiter. Render documents that its public edge overwrites `CF-Connecting-IP` and that Free web services cannot receive private network traffic. The two-host checks establish reachability and fail-closed availability. They cannot establish effective header overwrite, spoof rejection or per-client throttling. The local runtime suite covers accepted and rejected header shapes, host scoping and per-client limiter behavior. [Candidate runtime](../apps/api/src/auth/runtime-authentication.ts) · [Render public edge](https://render.com/articles/host-pocketbase-on-render) · [Render Free limits](https://render.com/docs/free)

Keep ingress unset and preserve this deployment. First determine whether Render can provide the exact application-facing edge observations on both hostnames, including header cardinality, expected egress agreement and the absence of alternate paths. If the available provider and application evidence cannot cover those checks and exercise the actual resolver and limiter, the minimum additional diagnostic is a short-lived, separately approved operator probe. It should invoke the existing resolver and password/client limiter with a separate counter and leave the application authentication policy disabled. It should have no provider calls or database writes. An authenticated response or correlated operator record may include only request ID, field count, expected-address match, allow/deny and a process marker. Use the existing ten attribution and eight budget checks from two known networks, then remove the probe. In the successor candidate the reusable capability remains in source and is disabled by configuration outside approved windows. [Permanent diagnostic and probe matrix](P4_T007_OPERATIONAL_INGRESS_DIAGNOSTICS.md#coordinated-verification-and-activation)

Until both hostnames pass, leave `AUTH_TRUSTED_INGRESS` and `AUTH_TRUSTED_PROXY_CIDRS` empty. The candidate accepts only one validated edge address and only on the two scoped hosts. Do not select the mode based solely on the Host field, health responses or the concurrency value.

## Managed recovery and email-change follow-up

The bounded follow-up started after 15:55 UTC, following the cooldown for the earlier email rate limit. One temporary, preconfirmed Supabase identity was created under the authorized procedure. Its password sign-in was used only to authorize its email-change request. OTP, magic link, refresh rotation and other previously successful verification cases were left untouched.

| Managed check | Observed result |
| --- | --- |
| Password recovery | HTTP 403 with the installed Send Email hook's exact fixed denial and no token |
| Authenticated email change | HTTP 403 with the same hook denial and no token |
| Before and after each denial | Original email, sole email identity and provider user update timestamp unchanged |
| Cleanup | Global sign-out 204, identity deletion 200, admin lookup 404, captured refresh rejected with HTTP 400 `refresh_token_not_found` |
| Application database | Accounts, application sessions, provider associations, reservations, admission operations and legal receipts remained zero. Both Development admission flags remained false. |

The responses demonstrate rejection by the delivery hook for both requested flows. The provider user API did not expose pending email or recovery timestamps, and the inbox was not independently inspected. No stale-session reauthentication test or verification of hidden provider fields was part of this follow-up. That earlier limitation remains documented. [Prior managed evidence and limitations](P4_T007_EMAIL_AND_INGRESS_HANDOFF.md#managed-results-after-installation)

## Private environment verification

D189 revalidation found the approved SHA already pinned in the private Render profile. Both private profiles and applicable templates passed coverage and key parity checks. The 50-field Render profile passed the centralized configuration parser with the intended hosted listener, disabled auth composition, existing dedicated database connection, CA path, HTTP protections, issuer, audience `authenticated`, ES256 and preserved v1 keys. No file values needed changing. Both private files remain ignored and untracked. The example keeps its deploy SHA entry blank. The future activation combination below passed local composition in memory with synthetic Render metadata and zero network calls.

## Exact activation preparation

Apply only once live ingress and remaining provider acceptance criteria are satisfied and the owner authorizes activation. Keep `APPROVED_DEPLOY_SHA` on the current functional revision. Use the verified ingress mode in the two applicable private profiles and the Render service only after successful live verification. Preserve CA, runtime and HTTP settings. Keep CIDRs blank when using the verified edge mode.

```ini
LIMIT_USER=2
PUBLIC_REGISTRATION_ALLOWED=true
AUTH_EMAIL_AVAILABLE=true
AUTH_PASSWORD_SIGNIN_AVAILABLE=true
AUTH_OTP_SIGNIN_AVAILABLE=false
AUTH_GOOGLE_AVAILABLE=false
AUTH_FACEBOOK_AVAILABLE=false
AUTH_PHONE_AVAILABLE=false
PHONE_CONFIRMATION_AVAILABLE=false
```

With the existing D188 Development legal pointers confirmed, use the dedicated `ibeseech_migrator` maintenance connection and update only the approved singleton. In the same connection, use the guarded transaction below. Confirm exactly one returned row, a ceiling of 10,000, and unchanged required legal pointers before issuing `COMMIT`. Issue `ROLLBACK` on any mismatch. The application continues enforcing the lower effective cap of two. The exact statement passed a disposable PostgreSQL rehearsal using all three application migrations. It returned one row on first execution and zero on repetition, and rollback restored both disabled switches while preserving the ceiling and required policy keys. Run it only within the coordinated activation window, with service auth flags still false. Then apply the listed service settings on the same functional SHA.

```sql
BEGIN;

UPDATE ibeseech.admission_policy
SET enabled = true, password_enabled = true
WHERE id AND environment = 'development'
  AND operational_maximum = 10000
  AND NOT enabled AND NOT password_enabled
RETURNING environment, operational_maximum, enabled, password_enabled,
          required_policy_keys;
```

After enabling, verify both hostnames, install the approved Development APK and exercise registration, password sign-in and session lifecycle on the authorized device. If a checkpoint fails, close the three runtime switches and both admission switches, revoke affected sessions within scope, and restore the disabled rollback if needed. Preserve the existing legal references, receipts, and reconciliation evidence. [Approved legal references and APK](P4_T007_DEVELOPMENT_LEGAL_AND_ADMISSION_EVIDENCE.md) · [Consolidated lifecycle and rollback](P4_T007_EMAIL_AND_INGRESS_HANDOFF.md#consolidated-hosted-procedure)
