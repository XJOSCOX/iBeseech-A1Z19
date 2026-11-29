# Hosted Backend Deployment

P3-T012 is Awaiting Review. Under D124 the owner approved commit `1bb6910bfe6b6b690555d4f8e5cef9c29ae3b5b1` and manually created and deployed the service at [ibeseech-api-dev.onrender.com](https://ibeseech-api-dev.onrender.com). Independent repository review and explicit task acceptance remain pending. [Task record](Tasks/In%20Progress/P3-T012.md)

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

## Exact-commit approval and execution

1. Review the pushed P3-T011 candidate and its local evidence. Record independent repository review and explicit owner approval for the full commit SHA before service creation.
2. Confirm the reviewed SHA is still the tip of remote `main` and coordinate a stable branch until Render selects the revision. Configure the provider-side build guard with the approved SHA. Stop if the branch tip or the announced revision differs.
3. The owner performs Render and GitHub authentication and supplies the values and CA through the Dashboard. Use the authorized Free configuration and disable Auto-Deploy. Service creation triggers the initial deploy. Review the recorded revision in Deploys before accepting any evidence. [Render setup](RENDER_DEVELOPMENT_SETUP.md) · [Render deployment behavior](https://render.com/docs/deploys)
4. In Deploys, record the exact deployed SHA and build outcome. In Logs, check the pinned runtime output, verified database connection event, listener startup and safe diagnostics. Keep private settings, project credentials and any provider authentication data out of screenshots and chat.
5. Record the actual HTTPS hostname assigned by Render. Verify `GET /health` and `GET /health/live` return 200 and alive, `GET /health/ready` returns 200 and ready and `GET /` returns the standardized 404. Check request IDs, no-store on health responses and safe bodies. Product and staff paths must have no handler. The new origin remains subject to the existing activation gates.
6. Give the owner the actual HTTPS health URL and record separate Android browser checks on Wi-Fi and mobile data. The Windows development computer should be unnecessary. Android application work remains separately gated.

## Recovery

Save the safe diagnostic event name, reviewed SHA and provider deploy status. When startup fails, check the pinned versions, validated platform port and hosted flags first. For missing CA or a failed verified connection, check the Secret File name, certificate and loaded path and the restricted connection settings. Preserve both certificate and hostname verification. Use the provider's save-only option for environment corrections until a reviewed deployment is ready.

If the service must be stopped, use Render's suspension control in the Dashboard. For an existing successful compatible deploy, either roll back to that independently reviewed artifact or deploy its exact approved SHA using the provider's specific-commit control. Review the prior deploy's effective configuration before rollback because Render can reuse it. On an unsuccessful first deployment, there is no prior hosted artifact to restore. Leave exposure stopped and document the failure before attempting another approved revision. Keep Auto-Deploy off and leave the database untouched. [Render Dashboard](https://render.com/docs/render-dashboard) · [Render rollbacks](https://render.com/docs/rollbacks) · [Deployment troubleshooting](https://render.com/docs/troubleshooting-deploys)

## Review and remaining evidence

Independent repository review and explicit acceptance of P3-T011 and P3-T012 remain pending. The owner confirmed dashboard settings and the deployment revision through the supplied evidence. Independent checks were limited to the public HTTPS surface. D097, D098, D109 and D118 remain in force. This documentation commit uses Render's skip marker as a safeguard alongside the owner-confirmed Auto-Deploy Off setting. [Render skip directive](https://render.com/docs/deploys#skipping-an-auto-deploy)
