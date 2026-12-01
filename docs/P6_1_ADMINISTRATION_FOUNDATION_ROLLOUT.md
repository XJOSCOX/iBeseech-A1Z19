# P6.1-T000 Administration Center Foundation

## Review candidate

The T000 runtime candidate is `1d7b7686e7b1bca7d88da05d8baeff2dddc345e2`, Backend Version 1, Build 6. Use this exact revision for independent source and migration review. The T000E evidence commit adds the isolated test harness and this rollout record. It does not change the runtime. T001 through T004 resume after acceptance. The uncommitted T001 draft is outside the T000 candidate. [Task group](Tasks/P6.1-T000.md)

| Task | Runtime implementation and scope |
| --- | --- |
| T000A | `8bc7ff83dea816c13b7f92bbf714968b0e77d1ee` and `8ba45c2781fd8b6bc38e23e18544edd236fc1499` add hosted staff authentication, exact HTTPS binding, HMAC signing, atomic nonce claims, key rotation and durable revocation. |
| T000B | `449afd7fef50ded7a5e45fe636c3e23e9cc86014` adds server-owned registration modes, role-bound single-use codes, durable redemption and revocation, and applications without administrative authority. |
| T000C | `394d58a03a806bbb8da621e86743218e5d9283fc` adds signup profiles, password changes, session management and the protected account UI. It reuses P5 MFA and recovery. |
| T000D | `1d7b7686e7b1bca7d88da05d8baeff2dddc345e2` adds the responsive Administration Center, effective-authority navigation, pending application review and system readiness. |

The last verified hosted ledger contained 24 applied migrations, and the last verified live release was Version 1, Build 5 at `1486eed6f91743de55749c7b6b19d32b6e6dd1c0`. The current read-only probes to `/version` and `/health/ready` returned an edge denial or challenge. The credential-free POST to `/internal/staff/v1` reached the custom domain and returned a JSON 404 without an edge challenge. Reconfirm the live revision, readiness and ledger at the approved maintenance window. [Previous hosted evidence](Tasks/Completed/P6-T006A.md)

## Validation results

- The production Founder build and TypeScript checks passed. Across configuration, API, database and Founder Node tests, 114 passed and four opt-in fixture cases were skipped. Eighteen browser assets were checked for the configured private database, signing, registration and custody values. No private values appeared in the assets.
- The isolated Chromium and PostgreSQL suite passed all 28 checks. It applied all 29 candidate migrations and exercised staff enrollment in all supported modes, four roles, concurrent code redemption, revocation and reuse denial, MFA and recovery, password rotation, session restoration and revocation, role escalation denial, transactional audit and audit restore. Existing member admission, onboarding, media, account isolation and privacy regressions passed in the same suite.
- The browser fixture used a separate loopback listener while `localhost:3200` remained available. Desktop and mobile navigation, theme switching, staff sign-in and protected workflows passed. The signed-request HTTP and PostgreSQL tests separately verified wrong transport credentials, tampered signatures, nonce replay and key revocation.

```powershell
npm run build --workspace @ibeseech/founder
$env:IB_TEST_LAST_MIGRATION = '20261201000670_staff_effective_navigation'
npm run test:browser --workspace @ibeseech/founder
```

Independent review, owner acceptance and hosted verification remain pending. No hosted migration or Render change was performed.

## Database rollout

The exact candidate contains 29 tracked migrations. Relative to the last verified 24-entry hosted ledger, the five pending artifacts and SHA-256 checksums are below. The checksums use the exact Git blob bytes.

| Entry | Migration | SHA-256 |
| ---: | --- | --- |
| 25 | `20261201000630_hosted_development_staff_api` | `87e4338e5ef3c9c3376a9adf6497b3fee60991d5f53434008d34f3576ec29eb3` |
| 26 | `20261201000640_founder_signed_requests` | `15b79e2c438391401e720e95a8a086fe0dc6a4904a7419bb47481d0598534755` |
| 27 | `20261201000650_staff_registration_policy` | `8a0b1ffdbab5dd51b82ddb6918e584c57fb1ffb6a3489f0cc30edbfa7dcb278d` |
| 28 | `20261201000660_staff_account_lifecycle` | `bef1e8bb9f3cc25096b3208468fd6294870e4c0d2761fe382ffa5ba5198555ec` |
| 29 | `20261201000670_staff_effective_navigation` | `c76f6978e9d376bf2ddcbd39628148481b1aa2033195e0b097a138160217f2b4` |

1. After review and hosted authorization, validate the existing ledger and refresh the encrypted backup. Verify the archive by restoring to the authorized disposable fixture. Record read-only counts for existing accounts, provider identities, answers, legal receipts, sessions, media and staff without emitting any personal data.
2. Use a clean checkout of the candidate and the dedicated migration role. Use the exact-byte scoped Prisma 7.10.1 workflow for `migrate status`, `migrate deploy`, then `migrate status`. Verify 29 matching ledger checksums, one applied step per row, and zero pending or rolled-back entries. [Dedicated Prisma procedure](P4_T005_HOSTED_MIGRATION_EVIDENCE.md#execution-and-history)
3. Confirm the least-privilege `ibeseech_staff_runtime` role on the existing Supabase project. Grant it LOGIN with a private unique password only in the authorized rollout. Keep it separate from the member executor and the migration owner. Set its dedicated verified-TLS session-pooler URL in the private Render environment. This URL is still unset in the local Render profile.

## Existing Render service

Keep Auto-Deploy Off and edit only the existing entries or listed new entries in `ibeseech-api-dev`. Choose **Save only** before the separate manual deployment. Keep the guarded Build Command, the existing `/health/ready` check, and the existing single-line FFmpeg and FFprobe Start Command. [Guarded build](RENDER_DEVELOPMENT_SETUP.md#settings-and-certificate) · [Single-line startup command](P6_DEVELOPMENT_PREFLIGHT.md#ffmpeg-and-ffprobe)

| Setting | Approved rollout target |
| --- | --- |
| `APPROVED_DEPLOY_SHA` | `1d7b7686e7b1bca7d88da05d8baeff2dddc345e2` after independent approval |
| `ADMIN_GATEWAY_ENABLED` | `true` only for the separately authorized staff activation |
| `ADMIN_GATEWAY_PATH`, `ADMIN_STAFF_DATABASE_URL`, `ADMIN_STAFF_CRYPTO_KEY` | Load the private staff values. Keep the database URL and staff custody key on Render. Mirror only the private entry path in the local Founder profile. |
| `STAFF_API_CLIENT_ID`, `STAFF_API_SIGNING_KEY_ID`, `STAFF_API_SIGNING_KEY` | Match the private Founder profile. The ID is `founder-center`. Keep the signing credential server-only. |
| `STAFF_API_PREVIOUS_KEY_ID`, `STAFF_API_PREVIOUS_SIGNING_KEY` | Empty for initial activation. Populate together during authorized overlapping key rotation. |
| `STAFF_REGISTRATION_MODE` | `invite_only` for initial activation. `closed` preserves existing sign-in, and `open` accepts applications for governed review. |
| `FOUNDER_n`, `ADMINISTRATOR_n`, `MODERATOR_n`, `REVIEWER_n` | Apply intended, privately generated codes only. A Founder code remains eligible only for the first Founder bootstrap. Governed staff invitations remain available. |

Preserve `LIMIT_USER=2`, the current worldwide catalog pin, private media storage, existing member custody and provider keys, legal references and the CA secret file. Select **Manual Deploy → Deploy a specific commit** using the candidate SHA. If the edge presents an interactive challenge on the signed path, review that path under the existing approved server-to-server boundary. Keep public member protections in place. Verify the exact Live SHA, Build 6 readiness and the existing member sign-in, session and media behavior. Then verify staff sign-in with MFA, a scoped Reviewer, HMAC replay denial, and transactional audit events using authorized identities or synthetic fixtures as applicable.

If staff activation fails, disable `ADMIN_GATEWAY_ENABLED` or assert `EMERGENCY_ADMIN_OFF` through the approved incident path. If a rollback is necessary, use the last reviewed member-compatible artifact and its matching build guard. Preserve database history, accounts, staff records, redemptions, revocations and media. A database restore requires separately authorized reconciliation of new writes.

## Local startup

From the repository root, run:

```sh
npm run dev:founder
```

Open [localhost:3200](http://localhost:3200). Use the private entry and keep the terminal open. Hosted use relies on `https://api-dev.ibeseech.com` and requires no local member service or database. The manual launcher does not register Windows startup. The automated browser fixture uses its own disposable loopback listener and database, leaving the owner's live local site in place.
