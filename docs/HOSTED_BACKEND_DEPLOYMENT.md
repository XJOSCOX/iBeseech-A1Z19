# Hosted Backend Deployment

P3-T012 is blocked at the exact-commit deployment approval gate. The deployed SHA, actual HTTPS URL, provider build results and owner phone evidence are pending. This runbook describes the later authorized execution. [Task record](Tasks/In%20Progress/P3-T012.md)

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

## Evidence still required

Record actual provider configuration and deployed revision, hosted TLS and readiness, redacted endpoint and log evidence, dashboard confirmation and owner phone results in separate entries. The initial scope uses only the restricted Development database and approved health surface. Provider-internal TLS and RISK-025 remain open.
