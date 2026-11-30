# P4-T006 — Hosted Disabled Deployment Evidence

On 2026-11-30 the owner approved deployment of the exact candidate under D183, manually deployed it to Render, and confirmed that Render showed it live. The canonical Development API is [api-dev.ibeseech.com](https://api-dev.ibeseech.com). [Decision register](DECISION_REGISTER.md) · [Task record](Tasks/Completed/P4-T006.md)

| Revision | Full SHA |
|---|---|
| Owner-confirmed live D183 deployment | `db83d02835e4fc000638c6266355962ab177e7d1` |
| Previous known-good D149 rollback | `bcaa8caad1a2a4de5d8a200d3cac737b25bc1ed2` |

## Owner-supplied Render evidence

- npm reported zero vulnerabilities. TypeScript compiled, Prisma Client 7.10.1 generated, and Render completed the build and upload.
- Application startup at `2026-11-30T07:10:52.464Z`, database connection at `2026-11-30T07:10:55.382Z`, and HTTP listener startup at `2026-11-30T07:10:55.454Z`. Render reported the service live.
- The supplied logs showed two unmatched HTTP 404 responses. The owner confirmed the exact live revision in Render.

## Independent HTTPS verification

One bounded read-only GET per route ran on 2026-11-30 UTC. Each request used normal certificate validation and canonical hostname verification over TLS 1.3. All returned JSON with `Cache-Control: no-store` and `X-Robots-Tag: noindex`. The four server-generated request IDs were distinct and differed from the supplied client test ID. No response set a cookie or redirected.

| Path | Start (UTC) | HTTP | JSON result | Elapsed | Server request ID |
|---|---|---:|---|---:|---|
| `/health` | 07:15:55.917 | 200 | alive | 209 ms | `94b3d7f7-cb64-4ca8-a6f8-72fa8422b46e` |
| `/health/live` | 07:15:56.126 | 200 | alive | 134 ms | `76395fb7-bbac-4e4c-a2b1-427a05492350` |
| `/health/ready` | 07:15:56.260 | 200 | ready | 130 ms | `fb504a4b-456d-4982-901a-d62deba3dbf6` |
| `/auth/availability` | 07:15:56.390 | 200 | Exactly five disabled flags | 132 ms | `a2660a45-909e-4a0f-942b-31ead8ed532f` |

```json
{
  "email": false,
  "facebook": false,
  "google": false,
  "phone": false,
  "publicRegistrationAvailable": false
}
```

## Android visual evidence

After reopening Android, the owner observed the message change from “This service is temporarily unavailable.” to “No sign-in methods are available right now.” The owner confirmed that all authentication buttons were automatically hidden and that the existing login design, legal links, language and appearance controls, and version/build footer remained visible. This is visual evidence of the disabled response handling under D172. Actual registration, sign-in and session lifecycle remain untested in the hosted environment.

## Approved disabled configuration

```ini
LIMIT_USER=2
PUBLIC_REGISTRATION_ALLOWED=false
AUTH_EMAIL_AVAILABLE=false
AUTH_PASSWORD_SIGNIN_AVAILABLE=false
AUTH_OTP_SIGNIN_AVAILABLE=false
AUTH_GOOGLE_AVAILABLE=false
AUTH_FACEBOOK_AVAILABLE=false
AUTH_PHONE_AVAILABLE=false
PHONE_CONFIRMATION_AVAILABLE=false
```

These are the approved deployment settings. The hosted candidate also hard-gates operational authentication and registration. The public endpoint verifies the effective availability response. Dashboard settings and revision were not independently inspected, the endpoints do not identify the revision, and four requests provide point-in-time evidence only. Provider-internal TLS, effective direct-provider enforcement, and live lifecycle behavior remain unverified. No authentication or registration requests were sent and no provider configuration, database state or runtime revision was changed during verification.

P4-T006 is **Completed** under D184. ChatGPT accepted the repository evidence at `f5294973537962ac7f634dec8b4d06caeb328e0a` within the documented disabled deployment scope, and the owner explicitly accepted on 2026-11-30. D185 separately authorizes [T007 preparation](Tasks/In%20Progress/P4-T007.md). [Activation gates](P4_ACTIVATION_GATES.md) · [T007 handoff](P4_T007_ACTIVATION_HANDOFF.md)
