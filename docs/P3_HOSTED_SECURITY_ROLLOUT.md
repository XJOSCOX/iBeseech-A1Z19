# P3 Hosted Security Rollout

D149 records the owner's acceptance of the local P3-T025A implementation and authorization for the owner-controlled rollout of one exact candidate. D150 completes P3-T025A for restricted Development after independent review and explicit owner acceptance. No deployment, Render setting change, public probe or hosted PostgreSQL privilege or schema change was performed in the original preparation. The later verification and complete owner-supplied Render evidence appear below. [Task record](Tasks/Completed/P3-T025A.md) · [Local hardening evidence](P3_FOUNDATION_SECURITY_HARDENING.md).

| Revision | Role |
|---|---|
| `bcaa8caad1a2a4de5d8a200d3cac737b25bc1ed2` | Only approved deployment candidate |
| `2c141eaa9d2d3e39bac6aed307478bc5a9be1a99` | Independent ChatGPT repository documentation review |
| `1bb6910bfe6b6b690555d4f8e5cef9c29ae3b5b1` | Historically recorded known-good deployment. Confirm the actual live SHA and available rollback artifact before changing settings. |

## Exact revision verification

On 2026-11-29, `git ls-remote --exit-code origin refs/heads/main` returned `dc3545de985103ca1802022003d479cd7585467f` before the evidence push. `git cat-file -e <candidate>^{commit}` and `git merge-base --is-ancestor <candidate> <remote-main-tip>` both exited 0. The source inspection at the candidate confirmed the bounded HTTP adapter, PostgreSQL pool onConnect initializer and verification, health and readiness contracts, guarded Render Development listener, configured exact-SHA build check in the runbook and dedicated runtime role, approved target and search-path checks. The live dashboard build command remains subject to manual confirmation.

The diff from the candidate to the review revision contains only documentation. Later changes before verification are Android UI, launcher and splash work. The backend, shared configuration, database and lockfile match the candidate. Build and deploy the exact candidate SHA even though later revisions are on main.

## Hosted PostgreSQL preflight

The ignored local evidence copy was built using `git archive <candidate>`, the existing lockfile-matched dependencies, the archived configuration TypeScript build, `node scripts/generate-client.mjs` and the archived database TypeScript build. All exited 0. Node loaded the pre-existing ignored project CA through process-scoped `NODE_EXTRA_CA_CERTS`. The bounded probe ran `node .tmp/p3-hosted-rollout-candidate/verify-hosted.mjs` after syntax checking it. Both exited 0. The probe only selected the existing runtime connection setting from the private root environment. No credential or provider-specific connection value was printed.

The probe imported the exact candidate's database URL parser, approved-target guard and `poolOptions`, then used `pg.Pool` with the same onConnect verification used by the Prisma adapter. It checked each authorized TLS socket and verified the peer hostname. Checks used bounded SELECTs for session settings, identity, approved search path and schema privileges. Session initialization used only the three candidate `set_config` calls. No role changes, DDL, persistent writes, lock contention, deliberate long-duration queries or resource-exhaustion tests were performed.

| Check | Actual result |
|---|---|
| First and second simultaneous runtime checkouts | Both verified 750 ms statement, 250 ms lock and 2,000 ms idle-in-transaction deadlines. Distinct concurrent PostgreSQL backend sessions were observed. The first connection was rechecked with the second held. |
| Replacement checkout | Closed only the probe's second connection and created a new client connection and TLS socket. All three values were verified again while the first connection was held. Supavisor reused the second connection's previous backend PID. This verifies a new client connection through the pooler, with underlying backend reuse observed. |
| Runtime identity and privilege boundary | Both initial connections and the replacement used `ibeseech_runtime` as current and session user in the intended database. Search path matched `pg_catalog, ibeseech, pg_temp`. The role had USAGE and lacked CREATE on the application schema. Bounded fixture readback passed. |
| Capacity | Runtime role limit was four. Observed role sessions were one before the second checkout and two before the replacement checkout. The probe capped client concurrency at two and required room for the next connection plus a spare slot. These observations do not establish current Render process occupancy. |
| TLS and shutdown | Client-to-pooler certificate chain and hostname verified on all three client connections. The pool ended cleanly with zero active, idle or waiting probe clients. Provider-internal TLS remains unverified. |

Local documentation validation passed for 2,931 links and anchors in 212 Markdown files. The register validation confirmed 149 unique primary decisions, 27 completed tasks, one active task and 56 outstanding decisions.

The existing hosted Render process was outside this preflight. SEC-P3-001 and SEC-P3-002 still require evidence from the deployed candidate. The recorded local PostgreSQL cancellation, lock, idle-session termination and retry evidence remain in the hardening report.

## Owner dashboard confirmation

Before changing anything, confirm these settings for the existing `ibeseech-api-dev` service. The prior deployment records supply the expected settings below. This preparation did not independently verify the current dashboard. Share non-secret names, settings and SHAs only. Do not show or paste connection strings, passwords, tokens, secret contents or deploy-hook URLs.

| Check | Expected or required evidence |
|---|---|
| Deploys and rollback target | Exact current live SHA, recent healthy status, prior deployment with a usable Rollback action or confirmed exact-SHA rebuild path. Reconcile any difference from historical `1bb6910bfe6b6b690555d4f8e5cef9c29ae3b5b1` before proceeding. |
| Service details | Auto-Deploy Off, Free, Oregon, Node native runtime, `main` and repository root. |
| Node and npm | Node 24.22.3 and npm 11.19.1 from settings and safe version log lines. |
| Build command | Exact approved-SHA guard with `RENDER_GIT_COMMIT` comparison, followed by version checks, `npm ci --include=dev` and `npm run build:api`. See the reference runbook for the full command. |
| Start and health | `npm start --workspace @ibeseech/api` and `/health/ready`. |
| Runtime settings | `APP_ENV=development`, `HOSTED_LISTENER_ENABLED=true`, and the existing non-secret `APPROVED_DEPLOY_SHA` value. The Render project label can differ from the application environment. |
| Public hosts | Canonical `api-dev.ibeseech.com` and fallback `ibeseech-api-dev.onrender.com` for troubleshooting. |
| Runtime database and CA | Confirm only the restricted runtime session-pool connection is configured, with `NODE_EXTRA_CA_CERTS` pointing to the existing mounted CA. Confirm bootstrap and migration credentials are absent. Do not reveal values or file contents. |

[Render setup reference](RENDER_DEVELOPMENT_SETUP.md) · [Render dashboard deploy documentation](https://render.com/docs/deploys).

## Owner-only deployment after confirmation

1. Confirm the baseline above and record the actual live, known-good rollback SHA and artifact availability. Keep Auto-Deploy Off. If the build/start commands differ, current service is unhealthy or exact-SHA controls cannot be preserved, stop for reconciliation.
2. In the approved rollout window, set only `APPROVED_DEPLOY_SHA` to `bcaa8caad1a2a4de5d8a200d3cac737b25bc1ed2`. Choose **Save only**. A save option that deploys can start the wrong revision. If Save only is unavailable, stop. The candidate defaults need no new HTTP environment values, database changes or CA changes. [Render environment settings](https://render.com/docs/configure-environment-variables).
3. Open **Deploys → Manual Deploy → Deploy a specific commit** and paste the full candidate SHA. Confirm it before clicking **Deploy Commit**. If Render cannot select the exact candidate, stop and seek separate authorization. Keep the exact-SHA guard active. [Render specific-commit deployment](https://render.com/docs/deploys#deploying-a-specific-commit).
4. Confirm checkout of the approved SHA, version checks and successful compile, runtime database initialization and verified identity, a listening Development process and healthy readiness. After rollout, issue one bounded HTTPS GET to each canonical endpoint. Expect `/health` and `/health/live` to return HTTP 200 with `alive`, and `/health/ready` to return HTTP 200 with `ready`. Check TLS, no-store, hosted noindex and distinct server request IDs. Use existing monitoring to verify stable readiness. Avoid saturation tests or deliberate DB failures. Capture only sanitized evidence.
5. Cancel or roll back promptly if the wrong SHA starts, the guard fails, runtime identity or deadlines fail, the service cannot become healthy, repeated unexpected 429/503 responses impair normal monitoring, or a protected capability becomes available. Preserve sanitized evidence and keep authentication and real-user operations disabled.

## Rollback

From **Deploys**, select the previously confirmed known-good successful deploy and choose **Rollback → Rollback to this deploy**. Render can reuse the retained build with the target deploy's applicable settings. Dashboard service configuration persists independently. Restore the prior non-secret `APPROVED_DEPLOY_SHA` via **Save only** and keep Auto-Deploy Off. If the retained artifact is unavailable, use an exact manual rebuild of the confirmed previously approved SHA only with its corresponding restored gate. If exact rollback cannot be verified, stop and escalate to the owner. After recovery, verify the live SHA and the same bounded canonical health endpoints. No database rollback is required for connection-local settings. [Render rollback behavior](https://render.com/docs/rollbacks).

## Progression

At the preparation checkpoint, owner dashboard confirmation, actual deployment evidence, post-deployment verification and final review were pending. The rollout evidence below supersedes the preparation status. Preserve D129, D132, D137, D138, D140, the two approved testers, twelve Disabled markets, all 56 outstanding decisions, AUD-001–003 and RISK-025. P3-T026 and P4 remain unstarted.

## Hosted rollout verification — 2026-11-29 Central

The owner confirmed that the Render configuration matched the approved settings and that they manually deployed the D149 candidate. The complete available Render Events and Logs output supplied by the owner connects checkout of that exact revision to the successful build, Development startup and the service becoming live. ChatGPT reviewed that evidence and reported no blocking deployment issue within its scope. The dashboard and provider telemetry were not independently accessed.

> Checking out commit bcaa8caad1a2a4de5d8a200d3cac737b25bc1ed2 in branch main

The exact-SHA build guard passed. The logs show Node.js 24.22.3, npm 11.19.1, 364 packages installed and 375 packages audited with zero reported vulnerabilities. Configuration and database compilation and Prisma Client 7.10.1 generation passed. Render reported a successful build, the service live and a listener on port 10000. The canonical domain remains `https://api-dev.ibeseech.com`. The Prisma 8 release-candidate notice was informational. Prisma remained pinned. The earlier deployed revision `1bb6910bfe6b6b690555d4f8e5cef9c29ae3b5b1` remains historical known-good evidence.

| Supplied startup event | Render log timestamp (UTC) |
|---|---|
| Database initialization started | 2026-11-30T02:48:11.339Z |
| Database connection established | 2026-11-30T02:48:12.473Z |
| HTTP listener started | 2026-11-30T02:48:12.541Z |

The initial excerpt omitted the checkout SHA. The complete owner-supplied log resolves that gap. The checkout and service-live evidence identify the currently deployed revision as `bcaa8caad1a2a4de5d8a200d3cac737b25bc1ed2`. The independent HTTPS requests verify public behavior separately.

### Independent HTTPS results

`node --check .tmp/p3-hosted-rollout-candidate/verify-canonical-health.mjs` and `node .tmp/p3-hosted-rollout-candidate/verify-canonical-health.mjs` both exited 0. The ignored verification script sent one unauthenticated Node HTTPS GET per canonical path with standard certificate-chain and hostname validation, a 55-second end-to-end budget, a 2 KiB response limit and no automatic retry or redirect handling. Elapsed time ran from dispatch to complete body receipt. It supplied a synthetic request ID to confirm the server returned its own.

| Canonical GET | Request started (UTC) | HTTP | Exact JSON | Elapsed | Server request ID |
|---|---|---:|---|---:|---|
| `/health` | 2026-11-30T02:50:52.777Z | 200 | `{"status":"alive"}` | 259 ms | `5c332d69-8074-40d3-9916-9a262fa2c6bd` |
| `/health/live` | 2026-11-30T02:50:53.036Z | 200 | `{"status":"alive"}` | 147 ms | `b1a8902d-d7a1-41d2-9ef0-1ca039f371e8` |
| `/health/ready` | 2026-11-30T02:50:53.183Z | 200 | `{"status":"ready"}` | 138 ms | `f4051ed5-099d-4d5b-a51c-a7c9971f84d2` |

All three established hostname- and certificate-verified TLS 1.3, returned JSON, sent `Cache-Control: no-store` and `X-Robots-Tag: noindex, nofollow`, and emitted distinct server UUIDs in place of the supplied ID. No cookie, redirect, 429 or 503 was observed among these requests. Exactly three requests were sent and all passed. The unmatched route evidence comes from the owner. No fallback, extra public path, load, artificial keepalive, or post-rollout PostgreSQL probe was executed.

### Candidate startup and effective controls

Source inspection used `git show <candidate>:<path>` on the API entry point, main process, bootstrap, database service, PostgreSQL runtime, pool options and deadline initializer. At this revision, the normal API entrypoint calls `openDevelopmentRuntime`. The startup identity SELECT checks out a runtime connection through the Prisma PostgreSQL adapter using the configured pg pool. pg awaits the candidate's `onConnect` initializer, which installs and verifies the three values before returning the client. Failed verification blocks successful checkout and therefore blocks successful guarded startup. The identity probe must finish before `database.connection.established` is emitted. Nest initialization completes before the HTTP listener starts.

The exact checkout and successful startup sequence support effective enforcement on the deployed process's startup connection. The logs contain no direct session settings readback and do not enumerate additional live sessions. The separate D149 preflight directly verified 750 ms statement timeout, 250 ms lock timeout and 2,000 ms idle-in-transaction timeout on two simultaneous restricted connections and a replacement, with scoped privileges, search path, standard certificate and hostname checks, and clean pool shutdown. Those preflight connections belonged to the probe process. Provider-internal TLS remains unknown.

The exact candidate passes its validated server configuration into Fastify and includes the receipt, handler, body, whole target and socket limits and two bounded process-local admission buckets. Proxy trust stays off. Public health observations confirm response compatibility, request correlation and noindex behavior. They do not demonstrate enforcement at threshold, provider-edge limits or reliable per-client attribution. No hosted threshold test was performed.

### Monitoring and disposition

The owner-supplied timestamped application logs cover 2026-11-30T02:48:09.948Z through 2026-11-30T02:49:27.717Z, approximately 78 seconds. The supplied output shows no unexpected HTTP 429 or 503 responses, database initialization failure, readiness failure or unexpected application restart. It contains twelve unmatched HTTP 404 responses. All used `RESOURCE_NOT_FOUND` and took zero to four milliseconds. These observations apply to the supplied interval. A continuous 15-minute observation window and independent provider telemetry were unavailable. The three previously executed canonical GETs were retained without repeating hosted requests.

- **SEC-P3-001.** Recommend closing the remediated foundation finding at final acceptance. The local remediation is accepted, exact implementation deployment is verified through the supplied provider logs, and normal public operation passed the independent health checks. Provider-edge limits, reliable client attribution and endpoint-specific per-client authentication rate limits remain tracked activation requirements. Hosted quota exhaustion was outside scope.
- **SEC-P3-002.** Recommend closing the remediated startup deadline finding at final acceptance. Local server-side cancellation, direct hosted session-pooler preflight and exact candidate startup provide the evidence. Direct deployed-session inspection was outside scope. Provider-internal TLS and the existing activation gates remain open.
- **SEC-P3-004.** Closed. SEC-P3-003 and SEC-P3-005 through SEC-P3-008 retain their existing dispositions and gates. RISK-025, AUD-001–003, 56 outstanding decisions, the two approved testers and twelve Disabled markets remain in effect.

**Readiness recommendation.** The restricted Development foundation can proceed to final P3 acceptance review with the documented monitoring and transport limitations. At evidence delivery, P3-T025A remained Awaiting Review. The owner accepted it under D150. P3-T026 remains unregistered and P4 remains Planned. Both require separate authorization. No application code, dependency, deployment setting, provider configuration or database state changed.

D150 closed SEC-P3-001 and SEC-P3-002 for their original remediations. Preserve the supplied monitoring limits, provider-internal TLS uncertainty, RISK-025 and authentication activation gates. [Residual requirements](P3_SECURITY_FINDINGS_REGISTER.md#residual-requirements-after-d150-closure).
