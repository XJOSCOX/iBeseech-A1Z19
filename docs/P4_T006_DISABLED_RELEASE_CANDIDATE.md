# P4-T006 Hosted Disabled Release Candidate

[D182](DECISION_REGISTER.md) authorizes candidate preparation, isolated validation and documentation. D183 records the later exact disabled deployment. The [task](Tasks/Completed/P4-T006.md) is Completed under D184. The previous known-good rollback revision remains `bcaa8caad1a2a4de5d8a200d3cac737b25bc1ed2`. [Hosted verification](P4_T006_HOSTED_DEPLOYMENT_EVIDENCE.md)

## Normal runtime and disabled boundary

Normal NestJS startup mounts the authentication controller and uses the same database service and pool as health. The full validated composition connects the provider-independent password and registration interfaces to the Supabase adapter, atomic registration and legal discovery, durable PostgreSQL sessions, eligibility, restoration, serialized rotation, revocation and reconciliation. Provider and application operations stay separate. The process loads explicit server inputs, leaving private dotenv activation and custody outside the API loader. Lazy services add no startup database connection or network polling.

The T006 externally bound listener cannot activate authentication with environment flags, including when all provider inputs are present. A separately reviewed release must open a hosted activation boundary. Local and Development loopback composition requires matching explicit environment, implemented method settings, exact provider trust policy and independent keys. Production password remains prohibited. Missing or malformed prerequisites close the affected capability. Missing registration credentials close registration without blocking otherwise authorized existing sign-in. Legal discovery requires a current approved policy set in the exact locale.

A healthy disabled service responds to `GET /auth/availability` with HTTP 200, `Cache-Control: no-store`, and:

```json
{"email":false,"facebook":false,"google":false,"phone":false,"publicRegistrationAvailable":false}
```

Email entry returns the neutral unavailable continuation. Legal discovery, password, registration, restore, status, refresh and both sign-out operations deny access while disabled. No startup path creates identities, sessions, admissions or policies, fetches JWKS, provisions provider settings, initializes a ceiling or applies migrations. Existing health, liveness and readiness remain separate. Android keeps its existing boolean contract without a client change or presentation override.

## Provider transport and trust

The server uses the configured Supabase origin and fixed Auth routes. The publishable key is sent in the API key header for password and refresh grants, project JWKS and per-provider-session sign-out. The privileged key is usable only for controlled administrative user creation in the transport. Registration binds the operation reference in administrative metadata, requires the provider's returned user and the signed password grant to agree on the immutable subject, and revokes that temporary provider session before application admission. Administrative confirmation supports the controlled password grant and gives no application email-ownership credit. Application sign-out revokes current or all applicable application sessions durably and requests local revocation of each known provider session. Uncertain provisioning, token or revocation results use the existing audit and reconciliation paths. The transport validates response types and bounded JSON, denies redirects, and neither retries writes nor sends error details to the client. [Supabase admin create-user](https://supabase.com/docs/reference/javascript/auth-admin-createuser) · [Supabase API key headers](https://supabase.com/docs/guides/getting-started/api-keys) · [Supabase Auth REST contract](https://github.com/supabase/auth/blob/master/openapi.yaml).

Verification accepts only the exact configured issuer and audience, explicit ES256 or RS256 allowlist, trusted project JWKS over authenticated HTTPS, a valid signature, expiration, expected role, non-anonymous UUID subject and session ID, signed environment and password method claims. Key cache is five minutes with single-flight refresh and a three-second lower bound between fetches. Each provider stage has a 1,200 ms deadline and at most four in-flight stages per process. Release testing exercised mocked HTTP only. The owner must confirm the actual issuer, audience, active asymmetric algorithms, key provenance, method/environment claim and refresh/revocation behavior before T007. [Supabase JWT verification](https://supabase.com/docs/guides/auth/jwts).

## Runtime inputs and key custody

The parser preserves the previous 43 centralized variables and adds nine optional server-only inputs. The disabled Render release needs none of the nine. Public responses, client projection and logs contain no values.

| New variable | Format and purpose |
|---|---|
| `AUTH_SUPABASE_ISSUER` | Exact approved provider origin plus `/auth/v1`. Matches `SUPABASE_URL`. |
| `AUTH_SUPABASE_AUDIENCE` | Explicit owner-confirmed token audience, up to 100 allowed ASCII characters. |
| `AUTH_SUPABASE_SIGNING_ALGORITHMS` | Comma-separated `ES256` or `RS256`, with no spaces or duplicates. |
| `AUTH_SUPABASE_ENVIRONMENT_CLAIM` | Approved top-level signed claim name beginning with `ibeseech_`. It must carry the matching environment and be issued by a trusted source. |
| `AUTH_SESSION_KEY_VERSION` | One to 24 ASCII letters, digits, underscores or hyphens. |
| `AUTH_SESSION_DIGEST_KEY` | Independent nonzero 32-byte key in canonical unpadded base64url for the access and refresh HMACs, with separate purpose labels. |
| `AUTH_SESSION_CUSTODY_KEY` | Independent nonzero 32-byte key in the same encoding for AES-256-GCM provider custody. |
| `AUTH_SESSION_PREVIOUS_KEYS` | Optional private JSON array of up to three objects with exact keys `version`, `digestKey` and `custodyKey`. Versions and key bytes must be unique. |
| `AUTH_REGISTRATION_BINDING_KEY` | Independent nonzero 32-byte key in the same encoding for registration intent binding. Required only to offer registration. |

For a separately approved activation, generate each 32-byte key independently from the operating system CSPRNG and encode it as unpadded base64url directly into approved private storage. Use independent keys per environment. Transfer values through the owner-controlled Render secret settings after approval. Keep all values out of source, console output, build logs and chat. Rotation assigns a new unique active version, retains explicit previous keys for existing records and uses the new keys for new custody. Recovery reinstates only reviewed required prior versions or revokes affected sessions if custody is unrecoverable. Retire old versions after the last session and approved rollback window end. Settle outstanding registration reservations and reconciliation before rotating the binding key because retries with the old binding may conflict. Never use the application keys as Supabase signing keys.

## Request protection and managed-provider gates

Keep the existing HTTP receipt, body, URL, handler and global concurrency protections. The existing authentication operation budgets remain process-wide by route per ten-second window. Availability 60/8, legal 30/4, email 20/4, password 8/2, registration 10/2, restore 30/4, refresh 20/4, status 30/4, sign-out 15/4 and account-wide revocation 6/2 list requests and concurrent work. Admission reservations serialize capacity in PostgreSQL, and refresh rotation remains durable and coordinated across processes. Saturation produces bounded failures with no hidden retry. The disabled candidate requires no new service or distributed state.

Render forwards traffic through proxy infrastructure. Keep Fastify proxy trust disabled until a separately approved procedure proves the actual ingress chain strips or overwrites untrusted forwarding input. For activation, verify stable trusted attribution, then approve limits scoped by route and trusted client, with authenticated account limits where applicable and a distributed design matching the number of replicas. If attribution or shared enforcement is unavailable, keep public sensitive auth unavailable. Local budgets and fixtures do not prove managed edge effectiveness. [Render ingress background](https://render.com/articles/how-render-handles-ddos-attacks).

Supabase Free remains conditional. For a separately approved verification window, confirm the effective anonymous and public signup denials and restricted password path in the dedicated project. Verify public provider requests cannot create or change unauthorized identities, credentials or links, issue disabled-method sessions or trigger unapproved OTP/recovery delivery. Audit hooks and issuer claims for the exact provider operations they enforce. Token issuance policy alone does not prove that mutations or delivery were blocked. Verify that a provider session without a linked eligible application principal never gains member access. Stop activation on any gap in provider-side enforcement, credential scope, direct-flow containment, signed environment provenance or attribution. No verification plan grants authority to change provider settings.

After separate approval and verified policy content, use the dedicated migration operator to create immutable legal references for the approved exact-language bytes, verify SHA-256 and receipt kind, then set the current required pointers in one reviewed transaction. Rehearse stale or missing evidence before opening registration. For D167 bootstrap, verify the singleton admission policy is absent, then as the separately approved migration operator insert the singleton with `environment='development'`, `operational_maximum=10000`, both enabled flags false, and only the approved required policy keys. Verify the inserted state and zero unexpected admissions. A later separately approved activation enables the applicable controls. With `LIMIT_USER=2`, capacity remains the lower of the two ceilings. No bootstrap or policy publication occurs in T006.

## Render inventory and release procedure

| Setting | Exact candidate deployment preparation |
|---|---|
| Service, region and plan | Existing `ibeseech-api-dev`, Oregon Free, Auto-Deploy Off. Confirm the actual dashboard values as part of separate approval. |
| Existing runtime settings | `APP_NAME=iBeseech`, `APP_ENV=development`, `LOG_LEVEL=info`, `HOSTED_LISTENER_ENABLED=true`. Render provides `RENDER=true`, `PORT` (previously observed as 10000) and build metadata `RENDER_GIT_COMMIT`. Retain the accepted Node 24.22.3 and npm 11.19.1 pins. |
| Exact SHA guard | After separate approval, set `APPROVED_DEPLOY_SHA` to the exact candidate SHA in the task record. |
| Protected settings for the disabled release | `LIMIT_USER=2`. Set `PUBLIC_REGISTRATION_ALLOWED`, `AUTH_EMAIL_AVAILABLE`, `AUTH_PASSWORD_SIGNIN_AVAILABLE`, `AUTH_OTP_SIGNIN_AVAILABLE`, `AUTH_GOOGLE_AVAILABLE`, `AUTH_FACEBOOK_AVAILABLE`, `AUTH_PHONE_AVAILABLE` and `PHONE_CONFIRMATION_AVAILABLE` to `false`. |
| Required existing runtime credential and CA | Retain the dedicated `DATABASE_URL` on verified session-pooler TLS. Retain the mounted Supabase CA secret file and `NODE_EXTRA_CA_CERTS=/etc/secrets/supabase-ca.pem`. This release requires no new secret values. |
| Excluded inputs | Migration and bootstrap credentials, `DIRECT_DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, the nine future trust and custody inputs, private dotenv, Founder Center secrets and unsupported presentation inputs stay outside this disabled deployment. |
| Start and probe | `npm start --workspace @ibeseech/api`. Readiness path `/health/ready`. Canonical origin `https://api-dev.ibeseech.com`. |

Existing build command:

```sh
test -n "${APPROVED_DEPLOY_SHA:-}" && test "${RENDER_GIT_COMMIT:-}" = "$APPROVED_DEPLOY_SHA" || { echo 'Deploy revision is not approved.' >&2; exit 1; }; node --version && npm --version && npm ci --include=dev && npm run build:api
```

Only after separate owner approval, confirm the live rollback revision and approved environment, save exact SHA and disabled settings without triggering an automatic deploy, then select the exact approved commit in Render. Verify checkout and guard output, versions, successful build, verified database initialization and listening service. Use bounded checks of `/health`, `/health/live`, `/health/ready` and `/auth/availability`. Require expected status, JSON, no-store, verified HTTPS and distinct request IDs. If availability is unexpectedly enabled, stop and restore the known-good disabled release without exercising public auth. [Render deploy and rollback controls](https://render.com/docs/deploys) · [Existing Render setup](RENDER_DEVELOPMENT_SETUP.md).

On wrong SHA, startup or readiness failure, invalid configuration, unapproved auth capability, dependency/secret failure or security regression, preserve sanitized evidence and stop the rollout. After authorized rollback, restore the last known-good environment and exact revision `bcaa8caad1a2a4de5d8a200d3cac737b25bc1ed2`. If a rebuild is needed, set the approved guard to that exact rollback SHA first. Repeat bounded health and readiness probes and verify the restored revision. Preserve the T005 database schema and backup. Database recovery requires separate authority. D185 subsequently authorizes [T007 preparation](Tasks/In%20Progress/P4-T007.md).
