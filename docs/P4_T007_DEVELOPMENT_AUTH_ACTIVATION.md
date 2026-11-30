# P4-T007 Development authentication activation

D192 distinguishes restricted Development functional testing from Production infrastructure readiness. It supersedes the D191 live client IP and two-network prerequisites solely for the two-account Development deployment. The existing diagnostic closure evidence at `d7aaa8b6b5c557fbec678bb2b7c4af3a9ddc402e` and accepted Supabase evidence carry forward. P4-T007 is Completed under D193. [Prior ingress and containment evidence](P4_T007_OPERATIONAL_INGRESS_DIAGNOSTICS.md#live-result-and-containment)

## Development rate controls

The explicit `AUTH_DEVELOPMENT_SHARED_RATE_LIMIT=true` mode applies only to the approved public Render Development service and its two hostnames. It is off by default and fails closed for an invalid control, either trusted-ingress selector combined with it, mismatched Render service metadata, or an ineligible environment. The mode does not construct a client-address resolver or read forwarding headers. Fastify proxy trust remains disabled.

Existing HTTP resource protection, per-endpoint ten-second and concurrency limits, global per-operation minute budgets and identity limits remain in force. In the shared mode all callers on either hostname count against the same minute budget for each operation. Examples are five password attempts, two registration attempts and twelve email discovery requests per minute. Submitted emails and verified account identities retain their existing, separate budgets where applicable. The shared budget can throttle both testers when one consumes it. Process restart resets its in-memory counters. This is confined to restricted Development; Production readiness still requires verified client attribution on all allowed paths, provider-edge controls, anti-spoofing and ambiguity evidence from two networks, and topology-appropriate limits.

Supabase authority, the iBeseech account/session boundary, existing permissions and RLS, opaque sessions with encrypted custody and rotation, password validation, legal receipts, atomic admission, eligibility restrictions and immediate revocation remain under the existing implementations. Production password authentication remains prohibited.

## One functional deployment

**Original functional candidate:** `69c3742c70d0bad4e6a1b54a70e4996369ed71e0`. The private Render profile now pins the separately approved five-second signup candidate recorded below.

1. Use the private `.env.render` on **ibeseech-api-dev → Environment → Add variable → Import from .env**. Review privately. Keep `AUTH_TRUSTED_INGRESS` and `AUTH_TRUSTED_PROXY_CIDRS` absent. Leave diagnostic expiry and the operator secret absent, with diagnostics false. Keep the correctly mounted CA and Auto-Deploy Off. Select **Save only** so the currently running disabled build does not restart with the new settings.
2. Select **Manual Deploy → Deploy a specific commit** and use the exact candidate SHA recorded below. Its private `APPROVED_DEPLOY_SHA` matches the candidate. After the exact release is Live, verify readiness and email and registration availability. OTP, Google, Facebook and phone stay disabled. This deploy starts with the intended Development functionality. No additional source revision or intermediate disabled deployment is part of the procedure.
3. Use the previously approved signed Development APK on the authorized physical phone. The approved APK hash remains `ce1827c8ca3b8d7daef20bb74566dccf2198f2a03353a49acc0cd6462d211d0e`. For registration, select English so the app requests the exact D188 legal references. Use only the authorized two-account scope. Enter credentials on-device and record outcomes without sharing them. Verify Continue with email, password creation and confirmation, exact legal receipts, a neutral registration response without a session, then password sign-in and restricted onboarding. Verify restart restoration, refresh rotation, current-session sign-out, account-wide revocation, capacity at two, and existing-account sign-in when registration is full or closed. [Approved legal references and APK](P4_T007_DEVELOPMENT_LEGAL_AND_ADMISSION_EVIDENCE.md)
4. If a security or data-integrity checkpoint fails, close the two admission switches and the enabled runtime flags, or restore the known disabled release `4e1d8e0264e8a5276704429da567d3a06fd027ce` with disabled settings as needed. Revoke affected sessions within scope and preserve reconciliation evidence. Do not remove the approved legal references or change the ceiling.

```ini
AUTH_DEVELOPMENT_SHARED_RATE_LIMIT=true
LIMIT_USER=2
PUBLIC_REGISTRATION_ALLOWED=true
AUTH_EMAIL_AVAILABLE=true
AUTH_PASSWORD_SIGNIN_AVAILABLE=true
AUTH_OTP_SIGNIN_AVAILABLE=false
AUTH_GOOGLE_AVAILABLE=false
AUTH_FACEBOOK_AVAILABLE=false
AUTH_PHONE_AVAILABLE=false
PHONE_CONFIRMATION_AVAILABLE=false
INGRESS_DIAGNOSTICS_ENABLED=false
```

The private local profile and tracked templates preserve their disabled defaults. The functional Render profile carries the enabled Development settings. D189 preserves the existing v1 keys, provider and database credentials, and uses no new secret. The existing Development singleton keeps its 10,000 operational ceiling and all three D188 legal references. The runtime cap remains two.

## Release evidence

The local suite passed 21 configuration, 24 database and 80 API tests. The new coverage proved exact service scoping, rejection of conflicting configuration, shared quotas across both hosts despite changed forwarding headers, and independent identity quotas. The disposable PostgreSQL and mocked-provider test exercised shared-mode legal discovery, registration, capacity, sign-in at capacity, rotation and revocation. Migration and recovery fixture checks, lint and formatting passed. No successful managed Supabase test was repeated.


The D189 private profile validation confirmed 54 hosted fields, template parity, valid shared-mode runtime composition, unchanged provider and database credentials and v1 keys, and disabled Local authentication. The private diagnostic operator value was cleared in the functional profile. Both profiles remain ignored and untracked.

The authorized Development admission transaction enabled only the existing `enabled` and `password_enabled` switches. A separate read-only connection verified both switches, the unchanged 10,000 ceiling and unchanged D188 legal references. There were zero accounts, app sessions or capacity reservations at readback. The runtime cap remains two. The owner must deploy the exact candidate before actual registration or lifecycle testing can start.


### Live functional deployment and device baseline

The owner confirmed that the exact approved candidate `69c3742c70d0bad4e6a1b54a70e4996369ed71e0` is Live at Render. Independent checks on both the canonical and fallback hostnames returned HTTP 200 for health, liveness, readiness, auth availability and English legal discovery. Both hosts reported email and public registration enabled, with Google, Facebook and phone disabled. All three English v0.1 policy identifiers, references, exact digests and receipt kinds matched the D188 approval. Request IDs were distinct, with no redirects or cookies. The first comparison used the wrong JSON property for the policy identifier. The source-confirmed `policyId` comparison passed on both hosts.

The approved Development APK still matches its recorded SHA-256. The hosted read-only baseline confirmed both admission switches on, the 10,000 ceiling and zero app accounts, provider associations, legal receipts, sessions or reservations. The owner was asked to register the first authorized account through the physical Android app, accepting the approved English legal items and keeping credentials on the device. Actual registration, sign-in and session lifecycle evidence remain pending.


The physical Android phone initially had different APK bytes. The approved signed Development APK was installed in place with app data preserved and the installed bytes were verified against the approved hash. The separately requested login separator uses the shared Android divider in source commit `8b3c238b221acb1f7cbf507dffa619831343c363`. All 74 Development JVM tests passed and the approved device-test artifact remains byte-identical. The email step retains its neutral sign-in and create-account choices to protect membership privacy. The create-account page enforces the existing password requirements.


### First physical registration attempt

After the corrected signed Android build was installed, the owner reported the neutral registration receipt and return-to-sign-in option. A Development reservation was recorded at 2026-11-30T19:01:22.128Z and transitioned to `reconcile` at 19:01:23.412Z. The read-only check found one `registration-reconcile` event and zero iBeseech accounts, provider associations or legal receipts. A bounded, complete read-only check of the provider user list found no provisional identity carrying this attempt's operation marker. No provider or app records were changed during the correlation.

The receipt confirms the request was received. The application counts showed no admitted account. The supplied Supabase log view had no account-creation request around the first attempt. A later password grant returned HTTP 400. The first attempt reached reconciliation in 1.284 seconds, consistent with the 1.2-second provider-operation deadline. The cause remains unconfirmed.

### Second physical registration attempt

The owner retried registration and saw a Supabase user, then reported that sign-in failed. The supplied Supabase logs showed HTTP 200 for the administrative create request at 19:10:03 UTC and HTTP 200 for two later password grants. Separate read-only checks found two attempts in reconciliation, zero iBeseech accounts, zero application-to-provider associations and zero legal receipts. The second attempt reached reconciliation at 19:10:05.028 UTC. A bounded provider read linked one confirmed, non-anonymous Supabase identity to the latest reservation. The affected identity and both reservations were preserved. iBeseech requires an admitted account before it issues a session.

The local candidate adds a [safe registration failure event](BACKEND_STRUCTURED_LOGGING.md#registration-failures). It preserves the neutral receipt, existing provider deadline, identity checks and reconciliation behavior. The candidate requires explicit owner approval before deployment. The existing deployment cannot provide the original failure category. Account admission, sign-in and session lifecycle testing remain open.

### Hosted registration timeout isolated

The owner approved and confirmed `e6a676fd121de9c70f7f39af3d34b12bab7a54f1` live. Both Development hostnames passed health, liveness, readiness and availability checks. The owner removed the unbound test identity and retried from Android. The provider returned HTTP 200 when creating the new identity at 19:21:42 UTC. Render recorded `auth.registration.failed` with `stage=provider-password-grant`, `category=timeout` and `elapsedMs=1251` at 19:21:43.331 UTC. The API returned the neutral 202 receipt and the subsequent sign-in returned 401. Read-only database evidence showed three reconciled attempts and zero application accounts, provider associations and legal receipts. A bounded provider read matched one confirmed, non-anonymous identity to the latest failed attempt.

The corrective candidate gives provider provisioning and the initial password grant separate 1.2-second deadlines. The combined operation had previously used a single deadline for both calls. The candidate still requires the signed password grant to match the provisioned subject and requires provider session revocation before admission. The existing concurrency limit, durable reservation, reconciliation and neutral client response remain in effect. The candidate requires separate exact-revision deployment approval. The existing provider-only test identity remains subject to read-only linkage verification before another owner cleanup and retry.

### Hosted provisioning exceeded its own deadline

The owner confirmed `10ac3759aa8828961c1760579f44292e12d40a15` live and retried after removing the previous unbound test identity. Supabase logged HTTP 200 for administrative user creation at 19:34:08 UTC. Render recorded `provider-provisioning`, `timeout` and `elapsedMs=1253` at 19:34:09.004 UTC. The registration response was HTTP 202 at 19:34:10.636 UTC. The subsequent provider password grant returned HTTP 200 and the app returned 401. Read-only application and provider checks found four attempts in reconciliation, zero admitted accounts, provider associations and legal receipts, and one confirmed test identity linked by the latest attempt marker.

The follow-up candidate uses a separate five-second deadline per call for registration provisioning and the initial password grant. Ordinary sign-in, refresh, public key lookup and provider-session revocation keep the existing 1.2-second deadline. This change preserves the four-operation provider limit, 30-second database reservation, signed identity proof and neutral receipt. If the provision call reaches its deadline, the backend cancels the local wait and reconciles the attempt without sending a second create request. A remote write can complete despite local cancellation. The neutral receipt can arrive while admission work is still in progress. Owner approval of the exact follow-up revision is required for deployment.

### Hosted Android signup and first sign-in

The owner approved `5da887481860b6a5dc1674214b191064ab152af9` for Development, and the private deployment profile was validated against that SHA. The owner supplied Render build and startup evidence and confirmed successful Android sign-in. The excerpt shows the Development listener at 19:41:09.771 UTC and omits the Git checkout line. Read-only HTTPS checks on both Development domains returned HTTP 200 for health, liveness, readiness and authentication availability. Email and registration were available while Google, Facebook and phone remained unavailable.

The owner-supplied provider logs show successful administrative user creation, the initial password grant, key retrieval and local provider logout with HTTP 204. iBeseech completed the reservation at 19:41:55.221 UTC, before the neutral signup receipt at 19:41:56.586 UTC. Read-only checks found one completed reservation, one app account, one provider association and one current receipt for each of the three English policies. Four earlier reconciled attempts were preserved. The subsequent password sign-in created one active Development app session at 19:42:09.772 UTC with durable custody and refresh version zero. The effective ceiling remained two. Restart restoration, refresh rotation, current-session sign-out, account-wide revocation, hosted capacity and closed/full admission behavior remain pending.

### Android restart and password denial

The owner confirmed the session survived both reopening and force-stopping the Android app. Android displayed the verified session and incomplete-onboarding destination without a new password prompt. The owner used Sign out on this device to return to login. A subsequent wrong password produced the generic sign-in denial. A correct password then succeeded. Read-only evidence showed the original Development session revoked and one new active password session created at 19:48:27.503 UTC. The new session had refresh version zero and an access expiry of 20:03:27.503 UTC. Refresh rotation remains pending until the device reopens the app after the replacement session's access expiry.

### Hosted capacity checkpoint

The owner reconfirmed successful registration, correct password sign-in, reopening and force-stop restoration, incorrect password denial and successful sign-in after that denial. Independent read-only checks found one admitted account, one linked password identity from the configured provider, the three current English legal receipts, one active session, one revoked session and zero pending registrations. The live capacity function allowed one more account at the configured ceiling of two and denied additional capacity when evaluated with an input of one or zero. These were read-only function calls using different inputs. The deployed ceiling remained two and the operational ceiling remained 10,000. Filling the second authorized slot and verifying existing-account sign-in at actual capacity remain pending. Public method availability describes policy availability and does not disclose the registration census.

After the active access credential expires, reopen Android while still signed in and verify that the backend increments the existing session's refresh version. Verify rotation before testing Sign out on all devices. Use two sessions for the same test account when a second Development client is available, and verify that the other session loses access. Use only the two authorized Development accounts. No temporary deployment or admission policy changes are needed for these checks.

### Hosted registration at the two-account limit

The owner confirmed that the second authorized tester registered and signed in. Independent readback found two completed registrations, two admitted accounts, two linked provider password identities, six current English legal receipts, two active password sessions issued with durable custody and zero pending reservations. The second registration completed at 19:54:27.925 UTC, and the new password session was issued at 19:54:38.887 UTC. This confirms sign-in succeeded at the deployed capacity of two.

The hosted headroom function returned false at the configured limit. A separate transaction using the actual runtime role exercised the hosted reservation function with a synthetic operation and empty legal evidence. It returned `capacity` while registration policy was open. The transaction was rolled back and made no provider calls. No third account was submitted through the public registration flow. The existing Development configuration, operational ceiling of 10,000 and four earlier reconciliation records were preserved. Existing-account sign-in with registration explicitly closed is covered by the local PostgreSQL suite. No hosted admission switch was changed to repeat that case. Android refresh rotation and account-wide revocation remain pending.

### Hosted refresh rotation

Read-only Development evidence confirmed a session at refresh version one for each of the two authorized test accounts. The same session records retained their original creation times and had renewed access expiries. Both rotated sessions were later revoked, their encrypted provider custody was cleared and neither session had a recorded pending provider revocation. One more recently issued session remained active. The available evidence does not identify which control initiated the earlier revocations. Account-wide sign-out still needs a coordinated physical check with the same account on two clients.

### Hosted sign-out on all devices

Before the test, hosted readback showed two active sessions for the same authorized Development account and one active session for the other account. The owner confirmed that Sign out on all devices signed out both devices. Read-only evidence shows both target sessions were revoked at 21:19:59 UTC, both had cleared encrypted provider custody, and neither had a pending provider revocation event. The other Development account retained its active session. No session or account identifiers were recorded.

Independent HTTPS checks on the canonical and fallback Development hostnames returned 200 ready and 409 `REGISTRATION_CAPACITY_REACHED` from the signup precheck, with `Cache-Control: no-store`. The owner approved capacity candidate `c3ccea1637f8c7f49af286c33fd72e1c55a823a9` and confirmed the corresponding physical Android behavior. Public endpoint responses identify the behavior and carry no checkout SHA. The owner separately confirmed the exact deployed revision on the live Render deploy card. The working deployment, registration ceiling and Production readiness requirements remain in force. The final repository-level review found no blocker within restricted Development. Explicit owner acceptance remains pending. P4-T008 remains unregistered.

The owner explicitly accepted the verified restricted Development lifecycle on 2026-11-30 under D193. The [completed task](Tasks/Completed/P4-T007.md#owner-acceptance) preserves the accepted scope and remaining Production gates.
