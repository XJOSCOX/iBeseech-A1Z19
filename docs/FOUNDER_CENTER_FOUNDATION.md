# Founder Center Foundation

D140 keeps the private Founder Center in the existing iBeseech repository. The local Development preview is at **http://127.0.0.1:3200**. Port 3200 was free before startup. Local development and production-style local start both bound exclusively to IPv4 loopback. Hosting requires a separate security review and owner authorization. The hosted Android Development API and Supabase architecture remain independent.

## Workspace and commands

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

The unauthenticated local preview identifies the environment as Local and contains static scope information. The backend is disconnected. No staff identity, session, role, permission, privileged endpoint, database client, public signup or operational action exists in this workspace. Future administrative operations must use authenticated and server-authorized NestJS endpoints. The lifecycle wrapper disables Next.js telemetry in all supported modes. The application imports local assets and makes no third-party requests.

Local responses carry a CSP, frame denial, MIME-sniffing protections, no-referrer policy, same-origin opener isolation and camera, microphone, geolocation and payment denial. The local build permits Next.js inline hydration and styles. Only Development permits eval and the explicit loopback WebSocket for hot reload. Future hosting must review a nonce or comparable stricter CSP, HTTPS, origin isolation, cookies, exposure and operational logging.

Hosted privileged access requires staff authentication, MFA, protected role boundaries, scoped packages, recent authentication, expiry and revocation, independent audit logging and the private administration gateway. [Founder Center architecture](FOUNDER_CENTER_ARCHITECTURE.md) · [Gateway requirements](PRIVATE_ADMINISTRATION_GATEWAY.md).

## T022 evidence

Root dependency installation with scripts disabled passed. Founder build, TypeScript check, lint and two configuration/security tests passed. Development mode and start mode each returned HTTP 200 for Overview and 404 for an unknown route. Both listening sockets were observed at 127.0.0.1:3200 only. The HTTP smoke runs confirmed the CSP, frame, referrer and MIME protections, including the Development-only eval difference. Generated-file and sensitive-data checks passed. The processes used by smoke checks were stopped after validation.
