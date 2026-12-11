# Render Development Setup

P3-T011 prepared the repository under D123. Under D124 the owner approved the exact revision and manually created and deployed the service. D125 records the [canonical Development API](https://api-dev.ibeseech.com). The owner confirmed Free, Oregon, `main`, `/health/ready`, and Auto-Deploy Off. The Render project environment label remains Production and the application runtime is Development. [Hosted evidence and recovery](HOSTED_BACKEND_DEPLOYMENT.md).

## Dashboard configuration for the approved deployment

| Setting | Required value |
|---|---|
| Source | GitHub repository `XJOSCOX/iBeseech-A1Z19`, tracked branch `main` |
| Name and type | `ibeseech-api-dev`, Web Service |
| Runtime and region | Native Node, Oregon |
| Instance and root | Free, repository root with Root Directory left blank |
| Health check path | `/health/ready` |
| Auto-Deploy | Off. Verify before any subsequent push. |
| Build | Use the exact command below |
| Start | `npm start --workspace @ibeseech/api` |
| Canonical Development HTTPS | `https://api-dev.ibeseech.com` |
| Troubleshooting fallback | `https://ibeseech-api-dev.onrender.com` remains enabled |

The approved revision must be the checked `main` tip when creating the service. The build starts by checking Render's commit against the independently reviewed, owner-approved SHA. The check lives in the Dashboard build command so a different repository revision cannot replace it.

```sh
test -n "${APPROVED_DEPLOY_SHA:-}" && test "${RENDER_GIT_COMMIT:-}" = "$APPROVED_DEPLOY_SHA" || { echo 'Deploy revision is not approved.' >&2; exit 1; }; node --version && npm --version && npm ci --include=dev && npm run build:api
```

The pinned package and lockfile require Node 24.22.3 and npm 11.19.1. The build installs development tools from the root lockfile and builds configuration, generates Prisma, builds the database workspace, then compiles the API. The start command uses compiled JavaScript. Prisma generation performs no migration. The exact build ran successfully in WSL Ubuntu 24.04 against the checksum-verified official Linux distribution. The supplied first-deploy logs showed the same pinned versions and successful compilation and startup. [Render Node version selection](https://render.com/docs/node-version) · [Node 24.22.3 release](https://nodejs.org/en/blog/release/v24.22.3) · [Task evidence](Tasks/Completed/P3-T011.md#local-validation--2026-11-29)

## Settings and certificate

| Variable | Required value |
|---|---|
| `APP_NAME` | `iBeseech` |
| `APP_ENV` | `development` |
| `LOG_LEVEL` | `info` for routine validation. Successful health summaries are at trace. |
| `HOSTED_LISTENER_ENABLED` | `true` only on the separately authorized hosted Development service |
| `PORT`, `RENDER`, `RENDER_GIT_COMMIT` | Render supplies these. Leave them provider-managed. |
| `NODE_VERSION` | `24.22.3` |
| `APPROVED_DEPLOY_SHA` | The full SHA after independent review and explicit owner deployment approval |
| `DATABASE_URL` | Enter the existing restricted runtime connection directly in Render. Use the dedicated Development session pooler on 5432 and the approved TLS mode. |
| `NODE_EXTRA_CA_CERTS` | `/etc/secrets/supabase-ca.pem` |
| `DEVELOPMENT_DATABASE_STATEMENT_TIMEOUT_MS` | `4000` for the hosted member and signed staff database pools. The derived client query deadline is 4,750 ms. |

Once the deployment gate is satisfied, the owner adds a Render Secret File named `supabase-ca.pem` containing the existing Supabase project CA from the ignored local setup. The CA is public trust material. Render mounts it at the absolute path before startup. Enter only the runtime database URL through the provider Dashboard. Migration and bootstrap credentials, Supabase provider keys and the full local environment file stay outside this service. No registration capacity value is approved or needed. [Render environment and secret files](https://render.com/docs/configure-environment-variables) · [Supabase Development setup](SUPABASE_DEVELOPMENT_SETUP.md)

## Custom domain

The owner configured `api-dev.ibeseech.com` and reported that Render dashboard screenshots showed domain and CNAME verification, issuance of the HTTPS certificate and the enabled Render hostname. Use the custom domain in future Development variant configuration. Use the Render hostname only for manual troubleshooting. Reserve `api.ibeseech.com` for future Production. [Independent HTTPS evidence](HOSTED_BACKEND_DEPLOYMENT.md#custom-domain-evidence--2026-11-29).

## Listener and database boundaries

The default listener is `127.0.0.1`, with sample local port 3100. Explicit process inputs `HOSTED_LISTENER_ENABLED=true`, `APP_ENV=development` and `RENDER=true` are required for `0.0.0.0`. The flags cannot be populated from the local environment file. The decimal provider port is validated and the documented Render-reserved ports are rejected in hosted mode. The real process fails closed if Node has loaded no extra CA. The existing PostgreSQL driver verifies the certificate and hostname and requires the approved identity and schema before HTTP opens.

Render terminates public HTTPS at its edge and forwards HTTP to the service port. Leave Fastify proxy trust disabled. Forwarded headers do not establish identity, authority or client attribution. CORS remains disabled and the current public surface contains only health and standardized unknown-route responses, with noindex headers. User-facing activation remains gated, and D097's account restrictions remain in force. [Render network behavior](https://render.com/docs/web-services#connect-to-your-web-service) · [API health contracts](BACKEND_HEALTH_ENDPOINTS.md)

Each process has at most two database connections against the runtime role's four-connection limit. A local process plus a single hosted instance can consume all four. A replacement can temporarily overlap the old instance, so stop the local API and any runtime-role diagnostic connections before an authorized deploy or rollback. Allow graceful shutdown to release the prior pool before starting other runtime sessions. The dedicated migration role and existing connection, query and readiness limits retain their separate controls. [Database integration](BACKEND_DATABASE_INTEGRATION.md)

## Free service limitations

Render documents Free Web Services in Oregon with 0.1 CPU and 512 MB RAM. Free instances can spin down after 15 minutes without inbound traffic and take about a minute to wake. The workspace shares 750 free instance-hours per calendar month. Build and bandwidth allowances are separate. Confirm the Free compute and workspace billing conditions in the Dashboard before provisioning. Do not enable paid capacity or artificial keep-alive traffic. The filesystem is ephemeral, provider restarts are possible, and a single Free instance has no scale-out or available shell access. Application and deployment logs are available in the Dashboard. The Hobby workspace log period is seven days. [Free service limits](https://render.com/docs/free) · [Compute plans](https://render.com/docs/compute-plans) · [Regions](https://render.com/docs/regions) · [Render logs](https://render.com/docs/logging)

## D149 security rollout evidence

The original settings above record the D124/D125 foundation. The owner confirmed the approved configuration for D149. The complete supplied Render logs confirm checkout of the authorized candidate `bcaa8caad1a2a4de5d8a200d3cac737b25bc1ed2`, successful startup and the listener on port 10000. The rollout record preserves the exact provenance, bounded health checks and monitoring limitations. [D149 verification](P3_HOSTED_SECURITY_ROLLOUT.md#hosted-rollout-verification--2026-11-29-central).

## T006 disabled candidate

The earlier public surface and capacity above describe the P3 deployment. The prepared T006 candidate adds safe disabled availability. The intended disabled deployment includes `LIMIT_USER=2` and all authentication and public registration flags false, after exact separate approval. The current configuration has no changes from this preparation task. [Candidate and exact release procedure](P4_T006_DISABLED_RELEASE_CANDIDATE.md#render-inventory-and-release-procedure).

## T007 disabled startup preparation

The owner imported the reviewed profile and manually deployed the exact T007 functional candidate with authentication and registration disabled. The private Render profile retains the approved SHA. Live ingress selection and activation remain gated. [Deployment evidence](P4_T007_FUNCTIONAL_DEPLOYMENT_EVIDENCE.md) · [Render environment inventory](P4_T007_SUPABASE_EXECUTION_PLAN.md#render-environment-inventory)

## Dedicated Render environment profile

The staff environment policy is server-only. `STAFF_REGISTRATION_MODE` sets the maximum permitted operational registration mode. `STAFF_MAX_ACCOUNTS`, `STAFF_MAX_FOUNDERS`, `STAFF_MAX_ADMINISTRATORS`, `STAFF_MAX_MODERATORS` and `STAFF_MAX_REVIEWERS` default to 100, 1, 5, 20 and 30 respectively. Configure explicit values in the private Render profile. The local testing profile uses the same names. Founder operational changes cannot exceed the environment limits. [Administration rollout](P6_1_ADMINISTRATION_FOUNDATION_ROLLOUT.md#existing-render-service)

For the approved D192 functional deployment, use the [one functional deployment procedure](P4_T007_DEVELOPMENT_AUTH_ACTIVATION.md#one-functional-deployment). The initial disabled and diagnostic startup directions below remain historical for their respective revisions.

The private root `.env.render` is the local import profile for the existing Render Development API. The tracked [safe template](../.env.render.example) uses the same variable names. The root `.env` remains the private source for the verified Development runtime connection, Supabase settings, v1 keyring and existing operational values. Transfer only the hosted profile. Keep both private files ignored and untracked. D189 requires updating every applicable profile, template, schema and operating guide in the same task as an environment variable change.

The profile covers application identity and listener, HTTP protection, capacity, authentication flags, the runtime database and provider, session trust and custody, the staged and disabled administrative gateway, feature availability, emergency controls and deployment inputs. It excludes the Local port, Render-supplied process variables such as `PORT`, `RENDER` and `RENDER_GIT_COMMIT`, `DIRECT_DATABASE_URL`, all migration or bootstrap credentials, and unsupported or obsolete variables. The reviewed private staff entry path and session limits belong in the Render profile when staging the signed staff gateway. The local Founder profile carries its matching entry path, staff API environment, origin and HTTP signing credential. Leave the existing `supabase-ca.pem` mounted separately at `/etc/secrets/supabase-ca.pem`.

Only in an authorized change window, use the service's Environment page and choose **Add variable → Import from .env**. Review the staged rows privately. Leave blank entries unapplied so the import preserves existing service values. The Development audience is verified as `authenticated`. Trusted ingress still requires verification. Keep the approved deploy SHA in the private profile for this exact deployment, and leave the tracked template blank. Select only one approved ingress mode and leave the unused prior keyring unapplied. Keep all authentication and registration switches false for initial startup. Use **Save only** if the approved scope is configuration without deployment. Keep Auto-Deploy Off and use the exact-SHA guard for any separately authorized deployment. [Render bulk import and save options](https://render.com/docs/configure-environment-variables)

The profile was checked locally using documented dotenv syntax and the centralized configuration parser with simulated Render-supplied inputs. The check did not open a Render dashboard or upload configuration. [T007 validation](Tasks/Completed/P4-T007.md#dedicated-render-environment)

The new diagnostic profile fields stay disabled or blank by default. Transfer the dedicated operator key only for an approved diagnostic window and remove it from Render afterward. Both ingress values stay blank until the live matrix passes. [Operational diagnostic configuration](P4_T007_OPERATIONAL_INGRESS_DIAGNOSTICS.md#diagnostic-contract)

The separate D375 request-stage capture uses `PERFORMANCE_CAPTURE_ENABLED=false`, blank `PERFORMANCE_CAPTURE_EXPIRES_AT` and blank `PERFORMANCE_CAPTURE_ANDROID_BUILD` outside a separately authorized capture window. It is Development-only and automatically expires. Keep these defaults in the private profiles and Render outside the approved capture window. Under D377 the exact Build 22 diagnostic worker may start with capture armed only after independent review and separate owner authorization. [Build 22 capture runbook](audits/RT_4/HOSTED_BUILD22_CAPTURE_RUNBOOK.md)

## D293 Development capacity activation

D293 authorizes twenty total members through `LIMIT_USER=20` on the existing Build 12 artifact. The private Render profile is synchronized. The owner applies the single variable through the service Environment page using **Save and deploy** to reuse the existing build. Keep Auto-Deploy off and the approval SHA fixed. The Founder view reads the effective maximum from the hosted API. Revision 0 and operational maximum 10,000 require no update. [Exact steps and post-activation checks](Tasks/Completed/P8.2-T001.md#d293-approved-registration-and-capacity-activation)
