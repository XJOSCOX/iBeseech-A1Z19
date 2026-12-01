# Founder Center Foundation

D140 keeps the private Founder Center in the existing iBeseech repository. The local Development preview is at **http://127.0.0.1:3200**. Port 3200 was free before startup. Local development and production-style local start both bound exclusively to IPv4 loopback. Hosting requires a separate security review and owner authorization. The hosted Android Development API and Supabase architecture remain independent.

## Workspace and commands

D203 and D204 add the local staff gateway alongside the existing navigation and appearance system. Only the approved loopback address serves this runtime. Protected pages require a current staff session. D206 and D207 authorize local staff, packages, audit, members and registration administration. [T002 scope and controls](Tasks/Completed/P5-T002.md)

### Standing local service operation

D248 applies in every development phase. When you need Founder Center, run this from the repository root in the VS Code terminal:

```sh
npm run dev:founder
```

Open [Founder Center](http://localhost:3200). The localhost alias forwards browser navigation to `127.0.0.1:3200` so saved bookmarks and existing staff sessions use the same origin. The normal private entry is still required for staff sign-in. Keep approved staff credentials and PostgreSQL settings in the private Local profile.

Keep the terminal open while you use Founder Center. Press Ctrl+C to stop the services started by that command. Leave the owner's terminal running after development tasks and use separate fixtures for tests. The supervisor allows one instance, leaves occupied ports to their existing owners and retries. Founder source edits use Next.js reloading. Changes to the Local profile, API or shared dependencies trigger a rebuild and managed restart. When the approved Local profile configures a loopback member database, the member API also runs on its configured loopback port. Founder staff routes run in the Founder Center web process.

The supervisor shows startup, health, build and conflict events in the terminal and records them in `.tmp/founder-service/service.log` with one rotated copy. It omits request paths and private settings. Use the workspace launch commands below for separate diagnostics when the managed port is free.

Local validation passed the Founder production build and three foundation tests. The manual startup revision passed the npm command help check and lint for the changed launcher.

### Hosted Development staff API

D249 keeps the website on the owner's loopback workstation and directs staff operations to the existing Render service. Configure `STAFF_API_BACKEND_URL=https://api-dev.ibeseech.com` and the private `STAFF_API_TRANSPORT_KEY` in the Founder launcher profile. Configure `ADMIN_GATEWAY_PATH` for the private loopback entry. Founder Center sends commands from its Next.js server and retains the local Host, Origin, CSRF and cookie checks. The browser receives neither the transport key nor a database credential. The API rejects browser Origin and Cookie headers and requires the separate transport credential before invoking staff operations. Staff and member sessions and database roles remain separate.

On the existing Render service, configure `ADMIN_GATEWAY_ENABLED`, `ADMIN_GATEWAY_PATH`, `ADMIN_STAFF_DATABASE_URL`, `ADMIN_STAFF_CRYPTO_KEY` and the matching `STAFF_API_TRANSPORT_KEY` through private configuration after deployment approval. Generate the transport and staff custody keys independently as canonical base64url encodings of 32 random bytes. The staff database URL uses `ibeseech_staff_runtime` on the same pinned Supabase project as Android, with verified TLS. Enable LOGIN on that dedicated role through the authorized database maintenance path. Keep the member and migration credentials separate. Provision the initial hosted Founder only if one does not already exist, using the dedicated migration role and the `staff-bootstrap.js` standard-input procedure with `APP_ENV=development` and the verified TLS migration URL. The Founder accepts the invitation privately and enrolls MFA. Local test fixtures retain the direct loopback staff gateway when no hosted URL is specified.

The Version 1, Build 6 staff integration adds migration `20261201000630_hosted_development_staff_api`. In disposable PostgreSQL, the migration applied after the 24 prior migrations, preserved the synthetic account, and kept member and staff grants separate. A Development invitation could be looked up only in Development. The local HTTP test denied missing server authorization, member bearer authorization, browser Origin and Cookie headers, and unexpected action names before reaching the staff service. `npm test` passed with 108 cases and four opt-in fixture skips. The Founder build, type check and three foundation tests passed. The local Founder page, private entry and hosted readiness returned 200. The credential-free probe to the planned staff path returned JSON 404 at the current release. Hosted staff login and MFA acceptance remain pending the reviewed, authorized P6.1 rollout and staff credentials.

### Local staff setup

1. Use authorized disposable local PostgreSQL. Provision the [dedicated staff executor role](../database/security/staff-runtime.sql) locally, assign its unique login password privately, and apply the reviewed migration through the dedicated migration role. Keep staff, member runtime and migration connections separate.
2. Configure the private Local profile with the existing `ADMIN_GATEWAY_ENABLED` and `ADMIN_GATEWAY_PATH` and the local-only `ADMIN_STAFF_DATABASE_URL` and `ADMIN_STAFF_CRYPTO_KEY`. Use a loopback connection for `ibeseech_staff_runtime` and an independently generated canonical unpadded 32-byte base64url key. The safe template uses empty credential placeholders and leaves the gateway disabled.
3. Build from the repository root. The local operator invokes `node --env-file=.env database/dist/src/staff-bootstrap.js` with private standard input containing the Founder email and a CSPRNG-generated 32-byte base64url invitation in the fields `email` and `invitation`. Keep this input outside Git, shell history and logs. Bootstrap requires the dedicated loopback migration connection. It returns status only.
4. Start Founder Center through the managed launcher, privately navigate to the configured entry and accept the invitation. Establish TOTP before attempting to redeem the gateway entry. The UI displays recovery codes once. Founder continuity and emergency recovery remain separately gated. To reestablish recent authentication for an authorized action, reopen the private entry and complete sign-in again.
5. In the same Local profile, use the existing `LIMIT_USER` and `PUBLIC_REGISTRATION_ALLOWED` settings for the member API and Founder Center. The ceiling and environment gate are read-only in Founder Center. Configuration publishes separately approved changes to the existing operational policy row. Protected publication requires a distinct reviewer, recent MFA and an up-to-date policy revision. Test proposed changes only against the disposable Local database.

Staff includes the directory, invitations, role and session actions, grants and effective access. Packages includes the fifteen predefined packages plus custom drafts, review, publication and version history. Audit Logs displays scoped records and integrity verification. Members provides an ID-based directory and minimum necessary account details. Configuration shows registration counts, the environment ceiling, operational capacity and policy history.

Run these from the repository root using Node.js 24.22.3 and npm 11.19.1.

| Action | Command |
|---|---|
| Install pinned dependencies | `npm ci --ignore-scripts` |
| Development startup | `npm run dev --workspace @ibeseech/founder` |
| Production-style local build | `npm run build --workspace @ibeseech/founder` |
| Start a built preview | `npm start --workspace @ibeseech/founder` |
| Stop either server | Press **Ctrl+C** in its terminal. |
| Type check | `npm run typecheck --workspace @ibeseech/founder` |
| Lint | `npm run lint --workspace @ibeseech/founder` |
| Automated tests | `npm test --workspace @ibeseech/founder` |

The private workspace owns an App Router shell in `src/app`, layout under `src/components/layout`, typed local identity and security policy under `src/config`, centralized CSS in `src/styles`, and the explicit host/port wrapper in `scripts`. The authoritative lockfile is at the repository root. Framework pins are Next.js 16.4.6, React and React DOM 19.3.1, Tailwind and its PostCSS plugin 4.3.5, Lucide 1.84.0 and the root TypeScript 6.0.3. Local build outputs, `next-env.d.ts`, machine-specific configuration and credentials are ignored.

## Security boundaries

The unauthenticated local view requires staff access. Staff identity, MFA, session and authorization checks are enforced through the local gateway and the dedicated staff database role. The lifecycle wrapper disables Next.js telemetry in all supported modes. The application imports local assets.

Local responses carry a CSP, frame denial, MIME-sniffing protections, no-referrer policy, same-origin opener isolation and camera, microphone, geolocation and payment denial. The local build permits Next.js inline hydration and styles. Only Development permits eval and the explicit loopback WebSocket for hot reload. Future hosting must review a nonce or comparable stricter CSP, HTTPS, origin isolation, cookies, exposure and operational logging.

Hosted privileged access requires staff authentication, MFA, protected role boundaries, scoped packages, recent authentication, expiry and revocation, independent audit logging and the private administration gateway. [Founder Center architecture](FOUNDER_CENTER_ARCHITECTURE.md) · [Gateway requirements](PRIVATE_ADMINISTRATION_GATEWAY.md).

## T022 evidence

Root dependency installation with scripts disabled passed. Founder build, TypeScript check, lint and two configuration/security tests passed. Development mode and start mode each returned HTTP 200 for Overview and 404 for an unknown route. Both listening sockets were observed at 127.0.0.1:3200 only. The HTTP smoke runs confirmed the CSP, frame, referrer and MIME protections, including the Development-only eval difference. Generated-file and sensitive-data checks passed. The processes used by smoke checks were stopped after validation.
