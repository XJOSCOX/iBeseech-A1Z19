# Hosted Backend Deployment

P3-T012 is Completed under D126. Under D124 the owner approved commit `1bb6910bfe6b6b690555d4f8e5cef9c29ae3b5b1` and manually created and deployed the service, initially verified at its [Render hostname](https://ibeseech-api-dev.onrender.com). The canonical Development API is now [api-dev.ibeseech.com](https://api-dev.ibeseech.com) under D125. The owner explicitly accepted the hosted work after scoped independent repository review. [Task record](Tasks/Completed/P3-T012.md)

## Accepted Development baseline — D336

Backend Version 1, Build 17 at `7c85330423a29f6213ffb4c05f755a1eda1cb1e9` is accepted on both Development origins with all 59 applied migration checksums verified. The accepted scope retains authentication, protected member data, US-only market authorization, `LIMIT_USER=20`, and the shared one-minute Free refresh allowance on existing infrastructure. The original provisioning evidence below remains historical. [R1 closure](Tasks/Completed/P8.2-R1.4.md#d336-final-d092-acceptance-and-r1-closure) · [Credential-safe rollback](audits/P8_2_R1_1/r14/RUNBOOK.md)

## Hosted evidence — 2026-11-29

The supplied Render log results showed exact commit checkout, Node.js 24.22.3, npm 11.19.1, successful dependency installation with zero reported vulnerabilities, Prisma Client 7.10.1 generation, successful compilation, Development runtime, successful database initialization and connection, listener startup and a live service.

The owner confirmed Render Free, Oregon, branch `main`, health check path `/health/ready`, and Auto-Deploy Off. The Render project environment label remains **Production** because the owner could not change it during provisioning. The application runs with `APP_ENV=development` according to the supplied logs. D097 continues to govern this restricted Development deployment.

Codex made unauthenticated HTTPS GET requests with Node's default certificate and hostname verification and no redirect following. The table shows response status fields or error codes.

| Request | HTTP status | Response | `X-Request-Id` | Cache behavior |
|---|---:|---|---|---|
| `GET /health` | 200 | `alive` | `5baf4792-467a-4ccb-bbe6-885dd7b3486c` | `no-store` |
| `GET /health/live` | 200 | `alive` | `cc2a0e64-58c3-471f-a1fc-e51d1ee2726e` | `no-store` |
| `GET /health/ready` | 200 | `ready` | `348a4840-f98b-42f3-bef9-1860c802398b` | `no-store` |
| `GET /` | 404 | `RESOURCE_NOT_FOUND` | `5a0638b2-6989-4858-8198-88b5366a2584` | No `no-store` header observed |

The three health bodies were exactly `{"status":"alive"}`, `{"status":"alive"}` and `{"status":"ready"}` respectively. The root returned the standardized JSON 404 with a body `requestId` matching its response header. Seven requests returned distinct server-generated UUIDs and ignored a synthetic client request ID. All returned `X-Robots-Tag: noindex, nofollow` and omitted CORS allow-origin and Set-Cookie headers even with an Origin header. Representative GET requests to `/api/v1/auth/session`, `/api/v1/register` and `/api/v1/admin` returned standardized 404s with matching body and header IDs.

The owner confirmed [readiness](https://ibeseech-api-dev.onrender.com/health/ready) worked in the Android browser on Wi-Fi and on mobile data with Wi-Fi off. Independent HTTPS verification covered the Render edge. Supplied startup logs and readiness are evidence that the deployed application completed its guarded database connection path. Provider-internal TLS and RISK-025 remain open.

## Custom domain evidence — 2026-11-29

The owner configured [api-dev.ibeseech.com](https://api-dev.ibeseech.com) and reported Render dashboard verification of the custom domain, CNAME and issued HTTPS certificate. The original [Render hostname](https://ibeseech-api-dev.onrender.com) remains enabled for troubleshooting only. Under D125 the custom domain is the canonical Development API base URL for future Android configuration. `api.ibeseech.com` is reserved for separately authorized Production use.

Independent unauthenticated Node HTTPS GET requests used certificate-chain verification and explicit hostname matching. All seven connections negotiated TLS 1.3. The observed certificate's SAN contained `DNS:api-dev.ibeseech.com` and its validity ended on `2027-02-27T20:08:11.000Z`. The checks reached the custom hostname directly without following redirects.

| Request | HTTP status | Response | `X-Request-Id` | Cache behavior |
|---|---:|---|---|---|
| `GET /health` | 200 | `alive` | `a7348c71-f992-4b5d-8d27-8da089f0a7fa` | `no-store` |
| `GET /health/live` | 200 | `alive` | `7a0e7fc3-08dd-4a02-9502-d1db2a325e96` | `no-store` |
| `GET /health/ready` | 200 | `ready` | `83b355da-7a37-4677-b1e7-6c2e3d1eb7f9` | `no-store` |
| `GET /` | 404 | `RESOURCE_NOT_FOUND` | `99aebbeb-8eeb-4dbd-8c52-e1c41ed01a68` | No `no-store` header observed |

All seven requests ignored a synthetic client request ID and returned distinct server-generated UUIDs. The root and representative auth, registration and administration GET requests returned standardized JSON 404s with matching body and header request IDs. All responses carried `X-Robots-Tag: noindex, nofollow` and omitted CORS allow-origin and Set-Cookie headers. These checks cover the public edge. Provider-internal TLS and RISK-025 remain open. Earlier Android browser checks used the Render hostname. Android application connectivity to the custom domain remains future work.

## Exact-commit approval and execution

1. Review the pushed P3-T011 candidate and its local evidence. Record independent repository review and explicit owner approval for the full commit SHA before service creation.
2. Confirm the reviewed SHA is still the tip of remote `main` and coordinate a stable branch until Render selects the revision. Configure the provider-side build guard with the approved SHA. Stop if the branch tip or the announced revision differs.
3. The owner performs Render and GitHub authentication and supplies the values and CA through the Dashboard. Use the authorized Free configuration and disable Auto-Deploy. Service creation triggers the initial deploy. Review the recorded revision in Deploys before accepting any evidence. [Render setup](RENDER_DEVELOPMENT_SETUP.md) · [Render deployment behavior](https://render.com/docs/deploys)
4. In Deploys, record the exact deployed SHA and build outcome. In Logs, check the pinned runtime output, verified database connection event, listener startup and safe diagnostics. Keep private settings, project credentials and any provider authentication data out of screenshots and chat.
5. Record the actual HTTPS hostname assigned by Render. Verify `GET /health` and `GET /health/live` return 200 and alive, `GET /health/ready` returns 200 and ready and `GET /` returns the standardized 404. Check request IDs, no-store on health responses and safe bodies. Product and staff paths must have no handler. The new origin remains subject to the existing activation gates.
6. Give the owner the canonical Development HTTPS health URL and record separate Android browser checks on Wi-Fi and mobile data. The Windows development computer should be unnecessary. Android application work remains separately gated.

## Recovery

Save the safe diagnostic event name, reviewed SHA and provider deploy status. When startup fails, check the pinned versions, validated platform port and hosted flags first. For missing CA or a failed verified connection, check the Secret File name, certificate and loaded path and the restricted connection settings. Preserve both certificate and hostname verification. Use the provider's save-only option for environment corrections until a reviewed deployment is ready.

If the service must be stopped, use Render's suspension control in the Dashboard. For an existing successful compatible deploy, either roll back to that independently reviewed artifact or deploy its exact approved SHA using the provider's specific-commit control. Review the prior deploy's effective configuration before rollback because Render can reuse it. On an unsuccessful first deployment, there is no prior hosted artifact to restore. Leave exposure stopped and document the failure before attempting another approved revision. Keep Auto-Deploy off and leave the database untouched. [Render Dashboard](https://render.com/docs/render-dashboard) · [Render rollbacks](https://render.com/docs/rollbacks) · [Deployment troubleshooting](https://render.com/docs/troubleshooting-deploys)

## Review and remaining evidence

Both tasks were accepted under D126. The owner confirmed dashboard settings and the deployment revision through the supplied evidence. Independent checks were limited to the public HTTPS surface. D097, D098, D109 and D118 remain in force. This documentation commit uses Render's skip marker as a safeguard alongside the owner-confirmed Auto-Deploy Off setting. [Render skip directive](https://render.com/docs/deploys#skipping-an-auto-deploy)

## D149 security rollout follow-up

The earlier D124 deployment `1bb6910bfe6b6b690555d4f8e5cef9c29ae3b5b1` and its checks remain historical known-good evidence. The D149 Development deployment `bcaa8caad1a2a4de5d8a200d3cac737b25bc1ed2` is the previous known-good rollback. Complete Render logs supplied by the owner show exact checkout, guarded build, successful Development startup and listener on port 10000, and service live. Independent HTTPS checks on the canonical hostname returned HTTP 200 for all three health endpoints over TLS 1.3. The supplied monitoring period is approximately 78 seconds. A continuous 15-minute interval and independent dashboard telemetry were unavailable. [D149 verification](P3_HOSTED_SECURITY_ROLLOUT.md#hosted-rollout-verification--2026-11-29-central).

P3-T026 carried forward the D149 hosted revision and independent point-in-time results without repeating hosted requests. The final technical baseline distinguishes tested application inputs, documentation and deployed backend revisions. [Final hosted baseline](P3_FINAL_TECHNICAL_BASELINE.md#hosted-development).

## T006 handoff after P4-T005

The owner-confirmed Render revision `bcaa8caad1a2a4de5d8a200d3cac737b25bc1ed2` passed all three canonical health probes before and after the D180 database migration. This revision remains the known-good rollback point for D183. Hosted composition and provider transport, issuer/audience and JWKS verification, refresh compatibility, secure key custody, attribution and authentication-specific limits remain pending. [Evidence and remaining gates](P4_T005_HOSTED_MIGRATION_EVIDENCE.md#validation-retries-and-t006-handoff).

D182 authorized T006 candidate preparation. Under D183 the owner approved, manually deployed and confirmed `db83d02835e4fc000638c6266355962ab177e7d1` live in Development. Independent HTTPS checks passed all three canonical health probes and confirmed all five availability flags were false. T006 is Completed under D184 within the documented disabled scope. Preserve the previous known-good rollback and current Render settings until separately authorized. [Hosted evidence](P4_T006_HOSTED_DEPLOYMENT_EVIDENCE.md) · [Candidate environment inventory and rollback](P4_T006_DISABLED_RELEASE_CANDIDATE.md#render-inventory-and-release-procedure)

## P8.1 Development database transition

On December 2, 2026, D288 recorded both devices passing the Build 12 APK compatibility checks with Build 11 live. The dedicated migration role applied exact migrations 45–47. All 47 checksums and protected data preservation passed postflight. Build 11 at `81ffe8ab2ab0b58cd7e8492bcf7fb7bf5e4a320c` remains live on both origins with the two-member cap. The reviewed Build 12 SHA is `21c68a96ef3bf13e053db786a2dfae73f34e7049`. Manual cutover requires separate authorization. [T006 execution evidence and Render steps](Tasks/Completed/P8.1-T006.md#d288-owner-device-checks-and-database-execution)

### D289 Build 12 cutover

The owner manually deployed `21c68a96ef3bf13e053db786a2dfae73f34e7049`. Both origins reported Version 1, Build 12 at that SHA and passed readiness and authentication availability. All 47 checksums, protected data, signed Founder access and the two-member capacity were verified. Android acceptance remains pending. [Hosted verification and checklist](Tasks/Completed/P8.1-T006.md#d289-hosted-build-12-cutover-verification)

D291 records final owner acceptance of Build 12 on both physical Android devices, including ordinary reciprocal Level 0 Discovery after both Development photo revocations. P8.1 is Completed for Development. [Final acceptance](Tasks/Completed/P8.1-T006.md#d291-final-owner-acceptance-and-closure)

### D294 Development registration capacity

The owner applied `LIMIT_USER=20` using the existing Build 12 artifact. Both API origins, all 47 migration checksums, two existing members, and 18 available slots were verified. Natural registration and Discovery acceptance remains a separate device step. [P8.2 hosted evidence](Tasks/Completed/P8.2-T001.md#d294-hosted-activation-verification)

### D296 Discovery default preferences

Reviewed migration 48 was applied under the dedicated migration role after the encrypted backup restored successfully. All 48 checksums matched. Both origins still serve exact Build 12 with capacity 20. The existing APK passed the targeted onboarding persistence check. [Execution and acceptance evidence](Tasks/Completed/P8.2-T001.md#d296-onboarding-persistence-and-hosted-migration-48)
