# P6.1-T000 Administration Center Foundation

## Review candidate

The final predeployment runtime candidate is `d9a89b3081669906e55fea6f70c04cd5bb5dcd1f`, Backend Version 1, Build 6. Use this exact revision for independent source and migration review. This exact revision is live in Development. The evidence below records the candidate, testing and rollout. T001 through T004 resume after T000 acceptance. The preserved T001 draft is outside the candidate. [Task group](Tasks/P6.1-T000.md)

| Task | Runtime implementation and scope |
| --- | --- |
| T000A | `8bc7ff83dea816c13b7f92bbf714968b0e77d1ee` and `8ba45c2781fd8b6bc38e23e18544edd236fc1499` add hosted staff authentication, exact HTTPS binding, HMAC signing, atomic nonce claims, key rotation and durable revocation. |
| T000B | `449afd7fef50ded7a5e45fe636c3e23e9cc86014` adds server-owned registration modes, role-bound single-use codes, durable redemption and revocation, and applications without administrative authority. |
| T000C | `394d58a03a806bbb8da621e86743218e5d9283fc` adds signup profiles, password changes, session management and the protected account UI. It reuses P5 MFA and recovery. |
| T000D | `1d7b7686e7b1bca7d88da05d8baeff2dddc345e2` adds the responsive Administration Center, effective-authority navigation, pending application review and system readiness. |
| Final T000 review | `d9a89b3081669906e55fea6f70c04cd5bb5dcd1f` adds a signed database entry point, revokes the former direct staff grants and validates the configured backend origin. |
| D252 reconciliation of T000B–E | `b766e5091327708ccecff3e7b4cd54e5dc67ba5a` adds serialized staff capacity, the Founder settings and invitation expiry controls, and MFA-first staff onboarding. Staff and member accounts keep separate email uniqueness, identities, sessions and authentication. |

The last verified hosted ledger contained 24 applied migrations, and the last verified live release was Version 1, Build 5 at `1486eed6f91743de55749c7b6b19d32b6e6dd1c0`. The earlier T000E read-only probes to `/version` and `/health/ready` returned an edge denial or challenge. The credential-free POST to `/internal/staff/v1` reached the custom domain and returned a JSON 404 without an edge challenge. Reconfirm the live revision, readiness and ledger at the approved maintenance window. [Previous hosted evidence](Tasks/Completed/P6-T006A.md)

## Final predeployment review

The review of `b766e5091327708ccecff3e7b4cd54e5dc67ba5a` found that the staff database login could directly call functions that trust proofs produced by the API, including verified staff credentials and configured registration codes. It could also set the PostgreSQL staff policy used by capacity checks. Migration 31 makes the signed dispatcher the sole application-schema entry point for that login. The dispatcher verifies a backend-only HMAC, freshness and atomic nonce use, and applies the signed environment policy before each operation. It keeps the HTTP HMAC key separate from the database proof key. The latter is derived from the existing backend custody key and provisioned through the dedicated migration role.

Invitations, configured authorization codes and protected Founder bootstrap all use the same guarded enrollment and transactional capacity checks. Profile completion and an authenticated staff session require verified MFA and acknowledgement of the current recovery-code set. Former authentication functions and protected tables are unavailable to the staff login. Current staff and member credentials remain separate, and authorization still enforces the existing Founder and delegated-role boundaries.

The Founder server selects the Development or future Production origin from matching private `STAFF_API_ENVIRONMENT` and `STAFF_API_BACKEND_URL`. The Development API binds signed requests to its configured origin. Production retains separate activation, listener and database approval gates and will use independent credentials.

## Validation results

- Node 24.22.3 and npm 11.19.1 ran lint, the production Founder build, Founder TypeScript checks, and 115 passing Node tests. Four opt-in Node fixtures were skipped. The scan of 18 browser assets found no values from the configured private staff signing, registration, custody, gateway or database inputs.
- The disposable PostgreSQL and Chromium suite recorded 33 passing checks after applying the 31 candidate migrations. New coverage includes separate staff and simulated member-provider identities using the same email, competing invitation redemptions, distinct total and role limits, role-change invalidation, pending and suspended occupancy, reactivation, operating modes, invitation expiry, migration upgrade with a live existing Founder session, interrupted MFA-first registration and Founder controls in Chromium.
- The same suite exercised signed-request replay protection, existing staff and member authorization and conflicts, profile drafts and media, member privacy and audit restoration. The browser fixture used an isolated loopback listener. No test wrote to hosted services.
- The final suite additionally checks effective PostgreSQL grants across the application schema, signed database command rejection and replay, cross-instance HTTPS nonce claims and revocation, and the same email through the real member registration and sign-in HTTP routes and the staff enrollment service. The local member provider fixture replaces Supabase network calls.
- The five staff ceiling settings were verified in both private profiles and tracked templates without printing private values. The staged staff database URL has a newly generated password for the dedicated role. That password and the derived database proof key require later provisioning on hosted Supabase.

```powershell
npm run lint
npm test
npm run build:api
npm run build --workspace @ibeseech/founder
npm run typecheck --workspace @ibeseech/founder
node --test apps/founder/test/foundation.test.mjs
$env:IB_TEST_LAST_MIGRATION = '20261201000690_staff_database_boundary'
npm run test:browser --workspace @ibeseech/founder
```

Independent review, owner acceptance and hosted verification remain pending. No hosted migration or Render change was performed.

## Database rollout

The exact candidate contains 31 tracked migrations. Relative to the last verified 24-entry hosted ledger, the seven pending artifacts and SHA-256 checksums are below. The checksums use the exact Git blob bytes.

| Entry | Migration | SHA-256 |
| ---: | --- | --- |
| 25 | `20261201000630_hosted_development_staff_api` | `87e4338e5ef3c9c3376a9adf6497b3fee60991d5f53434008d34f3576ec29eb3` |
| 26 | `20261201000640_founder_signed_requests` | `15b79e2c438391401e720e95a8a086fe0dc6a4904a7419bb47481d0598534755` |
| 27 | `20261201000650_staff_registration_policy` | `8a0b1ffdbab5dd51b82ddb6918e584c57fb1ffb6a3489f0cc30edbfa7dcb278d` |
| 28 | `20261201000660_staff_account_lifecycle` | `bef1e8bb9f3cc25096b3208468fd6294870e4c0d2761fe382ffa5ba5198555ec` |
| 29 | `20261201000670_staff_effective_navigation` | `c76f6978e9d376bf2ddcbd39628148481b1aa2033195e0b097a138160217f2b4` |
| 30 | `20261201000680_staff_capacity_mfa_onboarding` | `ef045b23d1221691dd6ffa236e5ff428ab5764a92cdbdc9f4d8b1a6c9b076e46` |
| 31 | `20261201000690_staff_database_boundary` | `26d0b794e2aa51b11963ae03a50c7fdef1c6c9da6b77898676ef88bc40734020` |

1. After review and hosted authorization, validate the existing ledger and refresh the encrypted backup. Verify the archive by restoring to the authorized disposable fixture. Record read-only counts for existing accounts, provider identities, answers, legal receipts, sessions, media and staff without emitting any personal data.
2. Use a clean checkout of the candidate and the dedicated migration role. Use the exact-byte scoped Prisma 7.10.1 workflow for `migrate status`, `migrate deploy`, then `migrate status`. Verify 31 matching ledger checksums, one applied step per row, and zero pending or rolled-back entries. [Dedicated Prisma procedure](P4_T005_HOSTED_MIGRATION_EVIDENCE.md#execution-and-history)
## Hosted Development database execution

The owner authorized the seven exact migrations and staff database provisioning under D253 and confirmed independent review clearance for runtime `d9a89b3081669906e55fea6f70c04cd5bb5dcd1f` and the runbook at `3b8a054cb42211dc9909ec5698a243e3151dab25`. The approved Development session pooler, dedicated roles, TLS verification and migration schema matched the private profiles. Before and after migration, the existing Render service returned Version 1, Build 5 at `1486eed6f91743de55749c7b6b19d32b6e6dd1c0` and readiness was HTTP 200. The custom hostname was unavailable to the preflight probe. The existing Render service hostname supplied the revision and readiness evidence.

- At 2026-12-01 15:06:58 CST, a consistent, read-only snapshot verified the 24-entry applied ledger and seven pending Git checksums. The Windows current-user encrypted archive has SHA-256 `24fd9a813c20dac00faf4a9e2d33e1ae62cd0a9bf165a4f5f32233d696fe0f3e` and is retained in the ignored private rollout directory. Its decryption round trip, isolated PostgreSQL/PostGIS restore, preserved ledger and row fingerprints passed. The restored fixture ran all seven exact migrations successfully. The dump is scoped to the application schema and excluded provider schemas and transient unlogged location data.
- Prisma 7.10.1 reported exactly seven pending migrations before the write. The dedicated migration login applied entries 25–31 from 15:09:03 to 15:09:11 CST in one Prisma deployment. Final status exited 0 with no pending migrations or Prisma errors. All 31 ledger checksums matched the exact Git blobs, with one applied step each and no failed or rolled-back entries.
- The snapshot recorded two member accounts, two provider associations, two member profiles, two onboarding drafts, two dating preference records, 99 onboarding writes, 12 member sessions, 13 media records, 13 media attempts, six legal receipts and three legal policy references. The final comparison matched every protected row fingerprint checked across accounts, provider identities, receipts, sessions, profiles, answers, preferences, media and media attempts. The capacity configuration retained an effective ceiling of two.
- The pre-login privilege check confirmed that the hosted staff role has no application table or column privileges and can execute only `ibeseech.staff_database_command(text,text)`. It retains no membership in the member or migration roles. The owner subsequently completed the interactive staff password and LOGIN step. The hosted postflight below verified that boundary with the actual login.
- The ignored local Render profile has `ADMIN_GATEWAY_ENABLED=true` and the exact Build 6 SHA staged. The remaining values, including `LIMIT_USER=2`, invitation-only registration and the approved capacity limits, were verified unchanged. Import and deployment remain owner actions. No Render dashboard settings changed.

## Hosted staff database postflight

On 2026-12-01, after the owner enabled the login, the reviewed installer at the Build 6 candidate installed and verified the Development proof key through the dedicated migration login. The staged staff credentials authenticated through the pinned TLS pooler as `ibeseech_staff_runtime`.

| Check | Hosted result |
| --- | --- |
| Signed command | Returned `invite_only` from the staff dispatcher. |
| Unsigned, tampered and replayed commands | All rejected. |
| Staff privilege boundary | The dispatcher is the only callable application routine. The staff role has schema USAGE without CREATE, no application table or column grants, and no membership in the member or migration roles. Direct reads of the member and staff tables and execution of the former staff function were denied. |
| Member privilege boundary | The existing member runtime login authenticated and was denied execution of the staff dispatcher even for a signed command. Its registration policy query succeeded and confirmed that capacity was full. The configured member limit remains two. |
| Existing application | The Render service still reported Version 1, Build 5 at `1486eed6f91743de55749c7b6b19d32b6e6dd1c0`. Readiness and member authentication availability returned HTTP 200, and email sign-in remained available. Authenticated member journeys were outside this postflight. [Version](https://ibeseech-api-dev.onrender.com/version) · [Readiness](https://ibeseech-api-dev.onrender.com/health/ready) · [Member authentication availability](https://ibeseech-api-dev.onrender.com/auth/availability) |
| Migration ledger and member records | All 31 entries matched the exact candidate checksums. No pending or failed migrations were recorded. The ten protected table fingerprints still matched the pre-rollout snapshot. |

The database, staff credential and staged profile checks passed before deployment of Version 1, Build 6. See the hosted application verification below for the separate live checks. T000 stays open, and T001–T004 remain paused.

## Hosted staff database credential provisioning

Perform these steps only after separate hosted authorization and the verified migration rollout.

1. Verify that `ibeseech_staff_runtime` is the dedicated role on the pinned Development project. Confirm `NOINHERIT`, `NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, `NOREPLICATION` and `NOBYPASSRLS`. Check both directions of membership against the application runtime and migration roles. Verify USAGE without CREATE on the application schema. Only `ibeseech.staff_database_command(text,text)` should be executable by this role in the application schema, and no application table privilege should be present.
2. In a private operator psql session authenticated as the database role administrator, enable LOGIN on the reviewed role. Set `password_encryption` to `scram-sha-256` and use psql's interactive `\password ibeseech_staff_runtime` with the private password already staged in `.env.render` under `ADMIN_STAFF_DATABASE_URL`. Keep the password out of shell arguments, SQL history and reports. Use the existing Oregon session pooler on port 5432 with the approved CA and `sslmode=verify-full`. The URL uses the project's pooler suffix and the `postgres` database.
3. Install and verify the database proof key as the dedicated migration role. The following command reads the migration URL from the ignored local profile and the Development custody settings from the ignored Render profile. It validates the target, uses a parameterized write and refuses to replace a different existing key. Use the already approved trusted CA configuration for Node.

```powershell
npm run build --workspace @ibeseech/database
$env:NODE_EXTRA_CA_CERTS = (Resolve-Path -LiteralPath '<approved local Supabase CA PEM>').Path
node --env-file=.env --env-file=.env.render database/dist/src/staff-install-database-key.js
```

4. Before activation, verify the staff login and database privileges, signed dispatch, and denial of unsigned, replayed and member-role requests. Verify the live Build 6 staff API after activation, including authenticated staff and member journeys.

## Existing Render service

The ignored Render profile stages the authorized Build 6 settings. Staff database provisioning and verification are complete. Keep Auto-Deploy Off and edit only the existing entries or listed new entries in `ibeseech-api-dev`. Choose **Save only** before the separate manual deployment. Keep the guarded Build Command, the existing `/health/ready` check, and the existing single-line FFmpeg and FFprobe Start Command. [Guarded build](RENDER_DEVELOPMENT_SETUP.md#settings-and-certificate) Â· [Single-line startup command](P6_DEVELOPMENT_PREFLIGHT.md#ffmpeg-and-ffprobe)

| Setting | Approved rollout target |
| --- | --- |
| `APPROVED_DEPLOY_SHA` | `d9a89b3081669906e55fea6f70c04cd5bb5dcd1f` after independent approval |
| `ADMIN_GATEWAY_ENABLED` | `true` only for the separately authorized staff activation |
| `ADMIN_GATEWAY_PATH`, `ADMIN_STAFF_DATABASE_URL`, `ADMIN_STAFF_CRYPTO_KEY` | Load the private staff values. Keep the database URL and staff custody key on Render. Mirror only the private entry path in the local Founder profile. |
| `STAFF_API_BACKEND_URL` | `https://api-dev.ibeseech.com`. The local Founder also sets `STAFF_API_ENVIRONMENT=development`. |
| `STAFF_API_CLIENT_ID`, `STAFF_API_SIGNING_KEY_ID`, `STAFF_API_SIGNING_KEY` | Match the private Founder profile. The ID is `founder-center`. Keep the signing credential server-only. |
| `STAFF_API_PREVIOUS_KEY_ID`, `STAFF_API_PREVIOUS_SIGNING_KEY` | Empty for initial activation. Populate together during authorized overlapping key rotation. |
| `STAFF_REGISTRATION_MODE` | `invite_only` for initial activation. Founder can set the effective mode to invitation only or closed under that ceiling. Use `open` only if authorized to allow the Founder to enable governed applications. Existing sign-in stays available in closed mode. |
| `STAFF_MAX_ACCOUNTS` | `100` |
| `STAFF_MAX_FOUNDERS` | `1` with existing protected Founder bootstrap and succession controls |
| `STAFF_MAX_ADMINISTRATORS` | `5` |
| `STAFF_MAX_MODERATORS` | `20` |
| `STAFF_MAX_REVIEWERS` | `30` |
| `FOUNDER_n`, `ADMINISTRATOR_n`, `MODERATOR_n`, `REVIEWER_n` | The generated `FOUNDER_1` is staged in the private Render profile for the first Founder bootstrap. The owner enters it through the private Founder page and removes it from Render after verified redemption through the authorized settings workflow. Governed staff invitations remain available. |

Preserve `LIMIT_USER=2`, the current worldwide catalog pin, private media storage, existing member custody and provider keys, legal references and the CA secret file. Select **Manual Deploy â†’ Deploy a specific commit** using the candidate SHA. If the edge presents an interactive challenge on the signed path, review that path under the existing approved server-to-server boundary. Keep public member protections in place. Verify the exact Live SHA, Build 6 readiness and the existing member sign-in, session and media behavior. Then verify staff sign-in with MFA, a scoped Reviewer, HMAC replay denial, and transactional audit events using authorized identities or synthetic fixtures as applicable.

The capacity migration stores operational settings in PostgreSQL and uses environment ceilings supplied by each trusted backend instance. Keep ceiling settings consistent across instances. Lowering a limit preserves occupied records and blocks admission into the affected capacity. New staff complete MFA, acknowledge recovery codes and complete the staff profile before the backend issues a workspace session. Verified existing staff keep their sessions.

If staff activation fails, disable `ADMIN_GATEWAY_ENABLED` or assert `EMERGENCY_ADMIN_OFF` through the approved incident path. If a rollback is necessary, use the last reviewed member-compatible artifact and its matching build guard. Preserve database history, accounts, staff records, redemptions, revocations and media. A database restore requires separately authorized reconciliation of new writes.

## Hosted Build 6 application verification

On 2026-12-01, both the custom API origin and the Render service hostname returned HTTP 200 for version, readiness and public member authentication availability. Both reported Version 1, Build 6 at `d9a89b3081669906e55fea6f70c04cd5bb5dcd1f`. Member email sign-in remained available. Authenticated member activity remains part of owner browser and application validation. [Version](https://api-dev.ibeseech.com/version) · [Readiness](https://api-dev.ibeseech.com/health/ready) · [Member authentication availability](https://api-dev.ibeseech.com/auth/availability)

- The read-only signed staff registration-mode command and the unsigned control returned the application's HTTP 404. The signed request did not claim its nonce. The live response lacked the route-specific referrer policy observed when the staff controller was mounted in a local fixture using the staged profile. Read-only inspection of the Render service Environment page confirmed that seven required keys were missing: `ADMIN_GATEWAY_PATH`, `ADMIN_STAFF_DATABASE_URL`, `ADMIN_STAFF_CRYPTO_KEY`, `STAFF_API_CLIENT_ID`, `STAFF_API_SIGNING_KEY_ID`, `STAFF_API_SIGNING_KEY` and `FOUNDER_1`. The service had no linked environment group supplying them. Only setting names were checked. The owner needs to apply the staged values privately and redeploy the same reviewed SHA before repeating the hosted signature and replay checks.
- The owner subsequently added the seven keys. A refreshed Render Environment page showed all seven saved, but Render still marked the original Build 6 deployment `dep-dc7jo9gm7kps739elh00` as live. The signed registration-mode probe still returned HTTP 404 and did not claim its nonce. At that point, a new live deployment of the same reviewed SHA with the saved settings was pending. The local proxy returned HTTP 503, and the Founder code remained unused.
- The private local sign-in page and its preflight both returned HTTP 200. Its registration-mode request returned HTTP 503 from the local proxy after the hosted staff request failed. The database dispatcher still returned `invite_only` using the staged staff credentials.
- The Founder code remains unused and no Founder account exists. The exact local entry was saved in the ignored operator file `local-config/founder-registration-url.txt`. The owner will personally register, enroll MFA, save the recovery codes and complete the profile after the live staff route is verified.

### Verification after the same-SHA redeploy

The live API reported Version 1, Build 6 at `d9a89b3081669906e55fea6f70c04cd5bb5dcd1f` and readiness returned HTTP 200. The signed registration-mode command returned HTTP 200 with `invite_only`, and the nonce was recorded. The same request without a signature and the replay of the accepted request both returned HTTP 404. The local Administration Center preflight and registration-mode request also returned HTTP 200 with `invite_only`.

The verification used no enrollment request. The hosted database confirmed the Founder code remained unused and no Founder account existed. Owner registration, MFA, recovery-code handling, profile completion and physical browser validation remain pending.

### Owner Founder registration and sign-in

The owner reported successful Founder registration and sign-in on 2026-12-01. A read-only hosted Development check confirmed one Founder account, MFA enrollment, recovery-code acknowledgement, profile completion, a staff session and an audited sign-in. The check returned only aggregate status flags. This records the owner browser evidence for enrollment and sign-in. T000 remains in progress pending explicit owner acceptance.

## Final T000 closure report

| Area | Verified result |
| --- | --- |
| Live deployment | Development readiness and member email availability returned HTTP 200. The API reported Version 1, Build 6 at `d9a89b3081669906e55fea6f70c04cd5bb5dcd1f`. Hosted history contains 31 applied migrations. |
| Founder onboarding and authorization | The hosted database confirmed one active Founder, enrolled MFA, acknowledged recovery codes, a completed profile, a live staff session and an audited sign-in. The persisted Development registration-code use matched the staged `FOUNDER_1` digest and belonged to the Founder. The authorization code and all credentials stayed private. |
| Hosted HMAC and isolation | A signed read-only staff command returned HTTP 200 with `invite_only` and wrote its nonce claim. Unsigned and replayed requests returned HTTP 404. The database confirmed the member role lacks the staff dispatcher grant and the staff role lacks direct reads of the member account and staff credential tables. |
| Signed-in local Administration Center | The owner's browser loaded Overview, the active Founder in Staff directory, Roles and permissions, Invitations and Audit history. Registration mode showed Invitation only. The displayed total, Founder, Administrator, Moderator and Reviewer limits were 100, 1, 5, 20 and 30, with one occupied seat. The Create invitation dialog offered only Reviewer, Moderator and Administrator and was closed without submitting. Audit history loaded rows. No settings, staff identities, invitations, credentials or profiles were changed during validation. |
| Mutation regression | All 33 local disposable PostgreSQL and Chromium checks passed. They covered invitation enrollment, role and permission management, capacity edits, session revocation and audit behavior without mutating the hosted environment. |
| Android member regression | The offline Development unit-test, Android Lint and ktlint targets passed. The connected Android devices were emulators, and neither presented an authenticated member dashboard. The hosted database retained two active members, two profiles, 13 media records, ten processed photos and six legal receipts. A fresh signed-in member check on a physical Android device remains pending. |

The Administration Center continues to run locally and connects to the existing Development backend over the signed HTTPS transport. Version 1, Build 6 and the deployment revision remain unchanged. T000 remains open for the physical Android smoke check and explicit owner acceptance.

The T001 draft remains untracked at `database/migrations/20261201000700_dynamic_onboarding_configuration/migration.sql` with SHA-256 `3106dc9de55c03c99e6983b7b9b624ce4a5c124774e3dc2de75fad0de558c625`. It was outside the Build 6 artifact inventory and was neither changed nor applied. Resume at that checkpoint after T000 acceptance, then follow T002 through T004 in dependency order under D247. [Original roadmap](P6_1_DYNAMIC_ONBOARDING_PLAN.md)

## Local startup

From the repository root, run:

```sh
npm run dev:founder
```

Open [localhost:3200](http://localhost:3200). Use the private entry and keep the terminal open. Hosted use relies on `https://api-dev.ibeseech.com` and requires no local member service or database. The manual launcher does not register Windows startup. The automated browser fixture uses its own disposable loopback listener and database, leaving the owner's live local site in place.

## T000 owner acceptance and closure

The owner confirmed successful physical Android validation on 2026-12-01 and explicitly accepted T000A–E for the current Development scope under D254. The targeted independent source review cleared the exact candidate and migrations 25–31, as confirmed by the owner under D253. Codex performed the local tests and hosted checks documented above. The final live baseline is Backend Version 1, Build 6 at `d9a89b3081669906e55fea6f70c04cd5bb5dcd1f`, with 31 applied hosted migrations and the Administration Center served locally. T000 is completed. The T001 working draft remains outside this hosted baseline.
