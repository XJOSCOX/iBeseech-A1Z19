# P4-T007 operational ingress diagnostics

The owner accepted the previously recorded functional deployment and managed Supabase evidence within its documented scope. The current deployed Development revision remains `d425094c27128fdc5703db3f78cdb5884be367d5`. P4-T007 remains In Progress. This checkpoint authorizes local implementation and validation. Hosted deployment, diagnostic configuration and application activation still require their applicable approvals. [Accepted verification evidence](P4_T007_FUNCTIONAL_DEPLOYMENT_EVIDENCE.md)

D192 later deferred the live client IP and two-network matrix to Production readiness. This record preserves the diagnostic procedure and historical evidence. Use the [current Development activation procedure](P4_T007_DEVELOPMENT_AUTH_ACTIVATION.md#one-functional-deployment).

## Provider residuals for restricted Development acceptance

Preserve the managed password and password-derived refresh, verified issuer and audience, ES256, JWT hook, OTP, magic-link, recovery and email-change denials, current-password enforcement and disposable identity cleanup. No successful provider tests were repeated for this checkpoint.

| Residual | Restricted Development acceptance proposal | Production obligation |
| --- | --- | --- |
| Hidden provider credential state | Accept the observed delivery denials and unchanged visible email, identity and update timestamp within the two-account, password-only scope. The provider API omitted internal recovery and pending email state. Keep the email hook and password-only token hook in place. Escalate unexpected mail, tokens or identity changes. | Obtain provider assurance or independent verification of credential and challenge effects, including recovery and email-change handling, before enabling comparable flows. Never rely on delivery denial alone. |
| Older-session reauthentication | Accept fresh-session current-password evidence. The managed greater-than-24-hour enforcement branch remains untested. The application does not offer provider password recovery or credential-management flows in this scope. Preserve the provider setting and document interrupted or denied operations. | Verify recent authentication and recovery, rotation, revocation and security notifications with the approved Production methods before enabling credential management. |
| Automatic identity linking | Manual linking was denied. Automatic linking remains a separate provider behavior, and no OAuth provider is authorized for this restricted activation. Keep all other methods disabled. | Define and independently verify automatic-linking and takeover protections before enabling federated sign-in. Preserve iBeseech-owned identity binding, admission and sessions under D187. |

D191 accepts these residual dispositions solely for restricted Development. The underlying gaps remain open. Production OTP adoption, password retirement, and applicable independent security, privacy and release gates remain in force. [Activation gates](P4_ACTIVATION_GATES.md)

## Diagnostic contract

Render documents managed `CF-Connecting-IP` overwrite for public web services. Its request logs require a Pro workspace and would not, by themselves, run the application's resolver and per-client budget. The current Free service has demonstrated both hostname routes and the shared route-wide limit. Its disabled runtime cannot supply the app-facing header and budget evidence. [Render public ingress](https://render.com/articles/host-pocketbase-on-render) · [Render request logs](https://render.com/docs/logging#http-request-logs)

The configured API can temporarily expose `POST /operations/ingress-diagnostics` on the exact Development Render web service. Only the canonical and fallback Host values are accepted. The route is absent by default. A malformed configuration, an expired configuration, the wrong deployment, an unexpected host or missing, incorrect or duplicate authorization fails closed. The publicly visible denial is 404. Protection is independent of iBeseech membership, Supabase and all authentication availability flags.

| Configuration | Rule |
| --- | --- |
| `INGRESS_DIAGNOSTICS_ENABLED` | Defaults to `false`. Enable only in an approved operator window. |
| `INGRESS_DIAGNOSTICS_EXPIRES_AT` | Absolute RFC 3339 UTC timestamp with whole seconds and a trailing `Z`. At process startup it must be in the future and no more than 15 minutes away. Wall and monotonic time both enforce the deadline. |
| `INGRESS_DIAGNOSTICS_OPERATOR_KEY` | Dedicated 32 random bytes from the OS, canonical unpadded base64url. Never reuse an application session key. Use the existing ignored private profile to transfer it to the approved service. |

The route accepts at most 18 authenticated requests per process before it closes. Existing HTTP resource protections continue to apply to every request. A restart resets process-local counters and changes the process marker. Treat the entire run as invalid if that marker changes. An absolute expiration prevents an expired window from rearming on restart. Diagnostic rate checks use the actual `AuthRequestLimits` class and password client budget in a separate in-memory namespace. The diagnostic uses the actual Render edge resolver and no database or provider client. It creates no accounts or sessions and cannot access protected application data.

Send the operator key only as a Bearer credential over direct TLS. The JSON object must contain exactly `operation` (`attribution` or `rate`) and `expectedClientProof`. Compute the proof locally as unpadded base64url HMAC-SHA256, keyed by the decoded operator key, over UTF-8 `ibeseech.ingress-diagnostics.v1` followed by one NUL byte and the independently confirmed egress address in canonical numeric form. For an IPv4-mapped IPv6 address use the IPv4 form. Do not send the expected address itself. Use a protected local client that loads the key privately, and keep Authorization, proof and raw address values out of command output, browser history and logs.

An authorized observation returns only `edgeFieldCount`, `attributionAccepted` and `expectedAddressMatched`. Response headers contain a server request ID and a random per-process marker. The rate operation counts only successfully attributed requests whose expected-address proof matches. Its quota denial is the same standardized 429 contract with `Retry-After`. Responses are marked `no-store`. The application logs contain standard redacted request summaries. A valid marker and a 200 alone do not prove a valid address.

## Coordinated verification and activation

**Exact diagnostic candidate approved by the owner under D191:** `4e1d8e0264e8a5276704429da567d3a06fd027ce`. See the authorized rollout below for the current execution checkpoint.

1. **Approve the exact candidate and window.** Confirm Render Free, Oregon, the native one-process start command, both domains and absence of alternate ingress or Workers that can bypass the trusted edge. Keep Auto-Deploy Off. Use the reviewed candidate SHA in the private Render SHA guard only after exact deployment approval. Install no additional service. Import configuration with all application auth and admission flags still off. For the approved verification window only, transfer the dedicated operator key and set an absolute expiry within 15 minutes of startup. Deploy the exact revision. Verify health, readiness, disabled app availability and the exact checkout.
2. **Run the ten attribution requests.** On each approved hostname, use direct HTTP/1.1 over TLS from two approved networks with independently verified distinct egress addresses. On network A send a clean observation, then three controlled variations with reserved documentation addresses in the supplied fields. Cover conflicting caller-supplied forwarding values, repeated edge-attribution fields and a list-valued field. Network B sends one clean observation. A request that arrives with an accepted address must report one edge field matching the expected proof. Duplicate or ambiguous fields that reach the resolver must be rejected. An edge-level rejection also requires attributable, bounded evidence. Stop on spoof acceptance, unexplained mismatches or inability to correlate rejected probes.
3. **Run the eight budget requests.** In one steady-process window of less than 60 seconds, network A sends five clean rate requests across both hosts and a sixth that must return 429 with `Retry-After`. Network B sends one clean rate request to each host and both must pass. Check request IDs and the same process marker across successful probe responses and the limiter response. Preserve status, field count and match outcomes only. A restart requires an approved new window instead of silently extending the old one.
4. **Close diagnostics before enabling application authentication.** Set diagnostics false, clear the expiry and remove the operator key from Render. Reapply or restart the same source SHA as needed and verify the route is closed on both hosts. After successful ingress evidence, record `AUTH_TRUSTED_INGRESS=render-free-edge` under D189 in the applicable profiles. Leave proxy CIDRs blank. If the verification fails, keep all application flags and ingress blank, preserve the disabled deployment or use the existing approved rollback when needed, and record the failure.
5. **Activate only within the approved application window.** Apply the owner’s D191 Development residual acceptance and conditional activation authorization after the live ingress checks pass. Use the already rehearsed D188 transaction against the existing singleton. Preserve the legal pointers and existing operational ceiling of 10,000. Use the same functional source SHA and `LIMIT_USER=2`. Enable only `PUBLIC_REGISTRATION_ALLOWED`, `AUTH_EMAIL_AVAILABLE` and `AUTH_PASSWORD_SIGNIN_AVAILABLE`. Leave OTP, Google, Facebook, phone and phone confirmation disabled. Follow the approved Development APK registration, sign-in, lifecycle and rollback procedure. [Exact admission update and rollout limits](P4_T007_FUNCTIONAL_DEPLOYMENT_EVIDENCE.md#exact-activation-preparation)

## Local evidence

The focused local suite exercised disabled route absence, protected process-only configuration, exact service and environment scope, malformed and missing inputs, credential and Host ambiguity, expiration against both clocks, spoofed and malformed inputs on both hostnames, two client buckets, shared throttling, capped requests, redacted logs and outputs, and no diagnostic database or provider calls. Eight existing authentication runtime tests passed alongside the three new diagnostic tests. The disposable PostgreSQL suite passed 21 configuration, 24 database and 79 API tests with zero failures. Clean migration, dump and restore checks passed, and the fixture was removed. Lint and formatting passed.

The private Local profile has all new controls disabled or empty. The 53-field private Render profile has a separately generated and validated operator key, diagnostics disabled and blank expiry. Revalidation checked that both private profiles match their tracked templates, retain existing runtime and custody values, remain ignored and untracked, and leave the ingress selectors empty. No operator credential appears in a tracked template.


## Authorized rollout

The owner approved the exact diagnostic revision, the two-network verification and conditional activation under D191. The owner performs the import and manual Render deployment. Once the exact revision is live, verify health and disabled availability on both hostnames, then run the bounded diagnostic matrix. Application authentication and registration, both admission switches, and trusted ingress selection stay closed through the entire diagnostic. The owner also authorized actual registration and session lifecycle testing in the existing two-account scope after the verification passes.

The private 53-field Render profile was validated against the schema and staged for the initial operator window ending 2026-11-30T17:56:45Z. It pins the approved SHA and enables only the diagnostic with the previously generated operator key. The local profile and all existing private values were preserved. Both private profiles are ignored and untracked. The tracked templates remain disabled. Owner confirmation of the exact revision going live is pending. No hosted settings, admission or app availability changed during this preparation checkpoint.

Use **Environment → Add variable → Import from .env** for the private Render profile, review the rows privately, leave blanks unapplied, and choose **Save only**. Keep Auto-Deploy Off. Use **Manual Deploy → Deploy a specific commit** to select the approved SHA. If the window expires before startup, coordinate a refreshed deadline before making any diagnostic request. After the verified matrix passes, disable the diagnostic, explicitly delete its secret and expiration settings from Render, and verify both routes closed. Then use the prepared D188 transaction and activation profile under the same D191 approval. No new source revision is required. [Render runbook](RENDER_DEVELOPMENT_SETUP.md#dedicated-render-environment-profile)


### Owner-reported startup and initial diagnostic deadline

The owner reported that the manual deployment completed successfully. The supplied application and listener timestamps were 2026-11-30T17:54:56.867Z and 2026-11-30T17:55:00.079Z. The verified private profile pins the approved candidate and carries the initial diagnostic deadline of 2026-11-30T17:56:45Z. That left about 105 seconds from listener startup and about 45 seconds when the completion message was checked. The owner report establishes startup timing. The exact deployed checkout and effective dashboard expiry still require evidence from the same deployment.

No diagnostic probes were sent in the initial window. The remaining time did not allow the required Wi-Fi and cellular matrix, including the single-process budget check. Keep application availability and both admission flags disabled, and both ingress selectors unset. Obtain the exact checkout line, confirm the two networks are ready, and stage a coordinated fresh deadline for the same D191-approved SHA. The initial request budget remains unused. Resume only after the owner confirms the exact checkout and effective expiry.


### Environment-only refresh

The owner supplied logs showing a successful TypeScript build, Prisma Client 7.10.1 generation, `WEB_CONCURRENCY=1`, Development startup, database connection and a live listener. The excerpt contains no checkout line. The owner confirmed the Windows workstation is on Wi-Fi and the cellular hotspot is ready. The refreshed private profile preserves the exact approved SHA and all existing values except the diagnostic deadline, now 2026-11-30T18:14:28Z. Application flags and ingress remain disabled. The previous window consumed zero probes.

For this refresh, edit only `INGRESS_DIAGNOSTICS_EXPIRES_AT` on the existing service and select **Save and deploy**. This applies the environment update using the existing build. **Restart service** preserves the currently deployed environment, even after **Save only**. Verify the exact deploy card and refreshed deadline before releasing the staged runner. No Render environment change or live diagnostic result was independently observed at this checkpoint. [Render environment save options](https://render.com/docs/configure-environment-variables#setting-environment-variables) · [Render service restart semantics](https://render.com/docs/deploys#restarting-a-service)


### Live result and containment

The owner confirmed that the environment-only deployment showed the exact approved SHA and refreshed expiry. The supplied logs showed `WEB_CONCURRENCY=1`, Development startup at 18:03:08.436 UTC, database connected at 18:03:11.459 UTC, HTTP listening at 18:03:11.528 UTC, and a Live service. Independent HTTPS health, liveness, readiness and disabled availability checks passed on both approved hostnames.

| Diagnostic request | Actual result |
| --- | --- |
| Wi-Fi, canonical hostname, clean request | HTTP 200 with one trusted edge field, accepted attribution and a match to independently checked Wi-Fi egress. |
| Wi-Fi, canonical hostname, conflicting caller-supplied forwarding fields | HTTP 403 with no application request ID or process marker. The runner could not independently attribute the rejection to the managed edge. |

The runner stopped after two of the 18 authorized requests, as required for an uncorrelated rejection. No fallback attribution, duplicate or list-header checks, cellular probes or shared per-client rate-limit checks ran. Treat the 403 as an unresolved correlation result. Live verification of managed overwrite and fail-closed handling remains incomplete.

The private Render profile was returned to diagnostics disabled with the expiry cleared. Its protected credentials, approved revision and disabled application flags were preserved. The operator credential remains private locally. The owner was asked to set diagnostics false, explicitly remove the hosted expiry and operator credential, then use **Save and deploy** on the same build. The absolute expiration remained the automatic shutdown boundary while the owner applied the change. No ingress selector, hosted admission flag or application activation flag was changed. P4-T007 remains In Progress.

A subsequent bounded verification should retain non-sensitive provider correlation identifiers for an upstream rejection and corroborate that it did not reach the application. Continue only with a fully attributable test matrix. The earlier clean result is useful evidence for one hostname and one network.


The first closure check returned HTTP 400 while the owner confirmed deployment was still in progress. The owner then supplied the successful containment startup, with database connectivity and the listener live at 18:06:38.402 UTC. At 18:07:31 UTC, the previously authorized operator key received standardized HTTP 404 on both diagnostic routes and neither response exposed a process marker. Both hostnames independently returned readiness 200 and availability 200 with all five options disabled. The six responses carried distinct application request IDs. This verifies the diagnostic is closed, and does not change the incomplete ingress matrix. No admission or activation step followed.
