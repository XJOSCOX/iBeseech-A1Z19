# P3 Final Technical Baseline

## Revisions and repository

The current application and build inputs were tested at `7383b2230e5812998de26dcc1e2257fd78ac7927` on iBeseech `main`. That revision records the P3-T025A closure and includes all owner-directed Android source changes through `dc3545de985103ca1802022003d479cd7585467f`. The P3-T026 documentation evidence is a separate commit. The deployed backend is `bcaa8caad1a2a4de5d8a200d3cac737b25bc1ed2`, as established by the D149 owner-supplied logs.

The [iBeseech repository](https://github.com/XJOSCOX/iBeseech-A1Z19) has a private root npm workspace and one authoritative root npm lockfile. Source areas are `apps/api`, `packages/configuration`, `database`, `apps/android` and `apps/founder`. The root workspace includes a future website path and has no tracked website implementation. Node and Android tooling use their existing separate build systems. The working root brand kit is untracked and outside the test and release inputs.

## Backend and database

The repository pins Node.js 24.22.3, npm 11.19.1, TypeScript 6.0.3, NestJS 11.2.12, Fastify 5.12.8, Zod 4.6.7, Prisma and Prisma PostgreSQL adapter 7.10.1, and pg 8.23.1. Versions come from the root and workspace manifests and lockfile. Shared config validates server-owned settings and restricts browser exports. Fastify uses fixed safe errors, server-generated request IDs, JSON structured logs and graceful shutdown. Health and liveness are independent of the readiness database query. Readiness caches briefly, admits one in-flight DB probe and fails closed during dependency errors or shutdown. Local API binding is loopback. Hosted binding requires the authorized Render Development environment and extra CA trust.

| Runtime control | Implemented default |
|---|---:|
| HTTP receipt / route execution | 5,000 ms / 7,000 ms |
| Socket inactivity / keep-alive | 12,000 ms / 3,000 ms |
| Entire URL / body | 2,048 bytes / 16,384 bytes |
| General quota / concurrent admissions | 120 per 10 seconds / 32 |
| Readiness quota / concurrent admissions | 30 per 10 seconds / 24 |
| PostgreSQL statement / lock / idle in transaction | 750 ms / 250 ms / 2,000 ms |
| Client query / connection acquisition / idle pool | 1,500 ms / 5,000 ms / 10,000 ms |
| Per-process runtime pool / runtime role / migration role | 2 / 4 / 2 connections |

Proxy trust remains disabled. The quotas are process-local general and readiness buckets without per-client state. Keep provider-edge and trusted attribution requirements, and define authentication endpoint throttles before live use. Actual receipt, normalization and cleanup were tested with local fixtures. [HTTP protection](HTTP_RESOURCE_PROTECTION.md).

The dedicated Supabase Development project is `ibeseech-dev`. Historical authorized checks recorded PostgreSQL 17.12. Its `ibeseech` schema is owned by `ibeseech_migrator`. The distinct `ibeseech_runtime` role has schema USAGE without CREATE. The guarded runtime checks identity and `pg_catalog, ibeseech, pg_temp` search path. Migration credentials remain outside the API and Android artifact. Reviewed migration boundaries maintain one authoritative schema history. The last catalog inventory in P3-T024 recorded no checked application tables, views, sequences or `_prisma_migrations` relation. The tracked repository contains a migration directory guide and no application migration. No new hosted query independently refreshed the relation inventory.

Client-to-pooler TLS and validated runtime settings were directly verified during D149 preflight on two simultaneous connections and a replacement. The fail-closed startup initializer is in the exact deployed candidate. Successful deployed initialization indicates the guarded startup connection completed verification. The deployed sessions were not directly queried. Internal provider TLS and privileged migration behavior remain unresolved. Fresh server-side cancellation, lock timeout, idle-transaction termination and replacement recovery ran only in the disposable local PostgreSQL 17.12 fixture. [Database foundation](PRISMA_DATABASE_SETUP.md) · [Database deadlines](DATABASE_RESOURCE_PROTECTION.md) · [Hosted rollout](P3_HOSTED_SECURITY_ROLLOUT.md).

## Native Android

The native application uses Kotlin and the Compose compiler 2.2.10, AGP 9.5.3, Gradle 9.6.0, Compose BOM 2026.02.01, resolved Compose UI/runtime 1.10.4 and Material 3 1.4.0. The approved JBR 21 daemon criteria and API 29 minimum, API 36 compile and target baselines are in force. The Gradle wrapper JAR and distribution pin match publisher checksums. The launcher JVM reported JBR 25.0.4.1 on this workstation. The project preserves JetBrains Java 21 criteria for the daemon. Only `developmentDebug` is enabled, with debug-signed `com.ibeseech.app.dev` version 1 and build 1. Production and the removed local variant are disabled.

Appearance supports System, Light and Dark with local persistence. Language follows a supported system locale by default and has persistent overrides. The eight languages are English, French, Haitian Creole, Spanish, Portuguese, German, Italian and Dutch. Welcome is installation-scoped and the three draft legal policies are bundled and viewable with integrity checks and English fallback. The four authentication method previews, email and six-digit code screens and recovery placeholder provide no actual account creation, verification or sessions. Development navigation includes Discover, Likes, Chats, Events and Profile with explicit preview and tools. Health networking uses the single canonical HTTPS origin with standard TLS trust, bounded response and deadlines, no fallback or redirect, and safe localized errors.

The manifest disables cleartext, backup and device transfer. Only the launcher and the system-permission-guarded AndroidX profile receiver are exported. AndroidX initialization and preview components are private. No deep links or public application service are declared. Debug signing and diagnostics are Development-only. The reviewed build packages three draft policies and font licenses. Qualified legal, linguistic and distribution-rights review remain separate. [Android setup](ANDROID_FOUNDATION_SETUP.md) · [Entry experience](ANDROID_ENTRY_EXPERIENCE.md).

### Owner-directed Android changes after the hardening baseline

| Revision | Scope |
|---|---|
| `e76b767f233beb63952db269eb0d32bd02455279` | Shared version and build footer on Welcome and login, sourced from Gradle metadata. |
| `df90b9054aa1e2b8a111dd3bfd18563cf3277460` | Welcome brand-kit logo and light/dark variants. |
| `402329da4231c0b411c56272ff1ac9a9fb72fda3` | Entry header title removed with display controls preserved. |
| `efb5f46c65fd740131201b432e3109f6c0a3f51a` | Responsive logo enlargement. |
| `08cb63943b17f833de19c2ea39af2112016d8d01` | Shared login logo and installed round, adaptive and themed launcher icons. |
| `dc3545de985103ca1802022003d479cd7585467f` | Platform splash colors and logo, italic footer and smaller inline legal notice. |

These revisions were not part of the previous 164-case baseline. The current test revision includes them. Brand kit source files remain untouched and untracked. No public artwork clearance is implied.

## Founder Center

The local app uses Next.js 16.4.6, React and React DOM 19.3.1, TypeScript 6.0.3, Tailwind CSS 4.3.5 and Lucide 1.84.0. D140 requires 127.0.0.1:3200 only. Responsive navigation exposes Overview, Members, Verification, Moderation, Events, Subscriptions, Legal, Configuration, Audit Logs and Settings. The reusable component library supplies surface, field, overlay and display controls, including local Light, Dark and System appearance. Administrative pages are placeholders. No staff sessions, privileged mutations, direct database access, or Render Founder Center deployment exist.

Browser safeguards include CSP, frame denial, MIME protection, no-referrer, opener isolation, device permission denial and disabled Next.js telemetry. Development has restricted hot reload allowances. Inline script/style and host/origin controls still need review before any hosting. Keep AUD-001 and D140. [Founder Center design system](FOUNDER_CENTER_DESIGN_SYSTEM.md) · [Security findings](P3_SECURITY_FINDINGS_REGISTER.md).

## Hosted Development

The Development API is at [api-dev.ibeseech.com](https://api-dev.ibeseech.com), with [the Render hostname](https://ibeseech-api-dev.onrender.com) reserved for troubleshooting. Owner confirmation covers Render Free, Oregon, Auto-Deploy Off, the root build, `main`, `/health/ready` and the approved runtime database and CA setting categories. The exact-SHA gate requires manual owner-controlled release. Owner-supplied Render logs established current revision `bcaa8caad1a2a4de5d8a200d3cac737b25bc1ed2`, successful guarded Development initialization, listener on 10000 and Live status. The previous known-good deployment `1bb6910bfe6b6b690555d4f8e5cef9c29ae3b5b1` remains historical. The controlled rollout requires exact revision approval, deployment verification and rollback to the recorded known-good artifact with corresponding SHA gate.

The previous independent point-in-time checks were HTTP 200 for `/health` alive in 259 ms, `/health/live` alive in 147 ms and `/health/ready` ready in 138 ms. All used validated TLS 1.3, distinct server request IDs, JSON, no-store and noindex, with no cookies or redirects. The supplied operational log interval was about 78 seconds. No continuous 15-minute window or new hosted probe was performed during final review. [Hosted rollout and rollback](P3_HOSTED_SECURITY_ROLLOUT.md).
