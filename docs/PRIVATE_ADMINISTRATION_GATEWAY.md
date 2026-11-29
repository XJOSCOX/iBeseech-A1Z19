# Private Administration Gateway

D087 approves a privately configured entry path under `ibeseech.com` with no public links and no predictable administrative subdomain, including `admin.ibeseech.com`. The real path is supplied through private environment configuration. Route unpredictability supplies no authentication or isolation. Host an independent Next.js application behind a deny-by-default reverse proxy. The staff origin service is private and accepts only authenticated proxy traffic through the approved deployment boundary. Strip and regenerate trusted forwarding headers. Every administrative page/data route, action, API and subscription revalidates current staff identity, session and scope.

## Access and session contract

1. The gateway verifies environment availability and authenticates a separate provisioned staff identity. Require eligible staff status and mandatory MFA, excluding SMS-only MFA. Bind the flow to a pre-authentication nonce and the initiating authenticated session.
2. Generate at least 256 bits from the system CSPRNG. Store only a keyed digest plus staff ID, initiating session ID, issue/expiry, revoked/redeemed state, and key version. Keep account information and permissions outside the temporary URL. Validity is five minutes. A same-origin redemption page uses no third-party assets or analytics and never redeems on GET. Its first-party submission validates Origin and a CSRF token. Prefer carrying the temporary value in a fragment for immediate removal before exchange by POST, subject to browser/proxy validation. Do not log URL, navigation or request bodies for this flow.
3. Atomically consume exactly one unexpired, unrevoked matching token and create the new staff session in the same transaction. Validate staff and initiating session again at redemption. Duplicate redemption fails generically. Rotate the session identifier on exchange. Replace the browser URL/history with a token-free route. Return no-store and no-referrer throughout. Record safe reason codes and a correlation ID.
4. Store only a digest of the opaque administrative session identifier server-side. Prefer a host-only Secure, HttpOnly, SameSite=Strict cookie with no Domain. A path can reduce accidental cookie attachment but is no security boundary. Read web session authority from the server on every request, not solely from an access token or cache. Mutations and subscriptions require explicit audience/origin and authorization checks. Require recent authentication within five minutes for sensitive actions. A 15-minute inactivity timeout and eight-hour hard session maximum are enforced by server time. Background events do not reset useful activity.

| Actor | Session revocation |
|---|---|
| Founder | All administrative sessions within protected authority. |
| Administrator | Own and explicitly authorized subordinate staff sessions. No implied subordinate authority. |
| Moderator | Own sessions. |
| Reviewer | Own sessions. |
| Member | No administrative session. |

Revoke access atomically, increment the session/permission generation and trigger termination of associated authenticated sockets across instances. Each request and dispatch checks fresh authority. When revocation propagation or authoritative access is unavailable, stop privileged delivery. Terminate current and pending tokens on emergency lockdown, drain administrative connections and audit the actor, reason, affected scope and timestamps. Recovery uses approved, independently controlled access, verified authority, key rotation and a recorded reopen. Recovery authority and custody remain OD-027/028.

## Same-origin release gate

Serving separate applications on the same browser origin still allows same-origin scripts to initiate credentialed requests. Cookie paths, CSRF tokens, hidden paths and CSP on the admin page alone cannot protect against a compromised public page under that origin. Public service workers, user uploads, redirects, analytics and shared assets expand exposure. Under the approved direction, keep untrusted media and script out of the origin, prohibit public service workers for launch, enforce separate build/deploy principals, distinct asset namespaces, no shared mutable bundles, restrictive CSP on both apps, no external public scripts unless reviewed, no privileged CORS and no administrative response caching. Reject unexpected service-worker routes and scope headers at the edge. Evaluate review bypass, direct-origin routing, cache keys, public-origin script compromise and browser history locally. This residual risk blocks privileged hosted activation until independently reviewed and accepted. If the assurance cannot be demonstrated, bring back a separate privately access-controlled origin or private access service for owner approval. Cloudflare Zero Trust is optional and separately gated.

[Browser cookie security](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie) · [Service worker scope](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerContainer/register) · [OWASP session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).
