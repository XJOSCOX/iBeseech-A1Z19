# P6 Development rollout preflight

Status as of November 30, 2026 (America/Chicago). This records read-only hosted verification and disposable local rehearsal under D219, D221 and D223. Final independent implementation review and hosted execution approval remain pending. No migration, provider setting, media activation, deploy or purchase took place in the hosted environment.

## Exact revisions and hosted state

| Check | Result |
| --- | --- |
| T005 and functional candidate | `4c7a6fd3601cf2cec412ab6313d6cf2669373a48`, iBeseech backend Version 1, Build 1. Authenticated GitHub lookup succeeded. [T005 commit](https://github.com/XJOSCOX/iBeseech-A1Z19/commit/4c7a6fd3601cf2cec412ab6313d6cf2669373a48) |
| T006 evidence | `3e114bc75e1e1a83c5f6847a79154e27c99fda7e`. Authenticated GitHub lookup succeeded, and the remote main reference matched this revision at preflight. The evidence commit carries documentation. [T006 commit](https://github.com/XJOSCOX/iBeseech-A1Z19/commit/3e114bc75e1e1a83c5f6847a79154e27c99fda7e) |
| Render | The authenticated Deploys dashboard showed `c4ce501e0863cddbd91307412ffe9e222844e141` Live, on Node Free. Canonical health, liveness, readiness and auth availability returned HTTP 200. `/version` returned HTTP 404 on the existing revision. Email was enabled and Google, Facebook and phone were disabled. [Render deployments](https://render.com/docs/deploys) |
| Capacity | The private Render profile has `LIMIT_USER=2` and matches the verified runtime connection and Live deploy guard. The hosted admission row is Development with registration and password switches enabled and an operational maximum of 10,000. The effective cap is two with the intended Render value, and both slots are occupied. The live dashboard contained a masked `LIMIT_USER` entry. Its value remains to be confirmed by the owner. |
| Accounts, associations and legal receipts | Two active accounts and two provider associations. Both associations matched existing Auth users in the expected project through two read-only Auth responses. Six legal receipts and three required references were present, with all current required receipts covered for both accounts. |
| Session custody | Eleven session records, eight revoked and three marked active with sealed custody. One met all application and provider expiry bounds at the snapshot. A certificate-verified read-only runtime connection worked and was denied access to sealed custody. No password, session refresh, credential change, account operation or protected values were needed. |
| Migration ledger | SHA-256 was recomputed from the exact tracked candidate bytes for all 13 migrations. The live ledger contained exactly the first three entries, all completed with one applied step each and matching hashes. Ten entries remain pending. [Full checksum inventory](P6_DEVELOPMENT_DEPLOYMENT_PROPOSAL.md#preflight-and-migrations) |
| Database prerequisites | Certificate and hostname verification succeeded with the existing trusted Supabase CA on both dedicated connections. The migrator owns the application schema and lacks superuser, RLS bypass and provider-data access. The runtime is separate, cannot create app objects or read sealed custody, and uses the approved search path. The staff runtime role is absent. PostGIS 3.3.7 is available and is currently uninstalled. The migrator currently has no `extensions` schema usage. |

## Encrypted backup and migration rehearsal

The read-only, repeatable-read application snapshot was exported at **9:14:38 PM CST** on November 30, 2026. PostgreSQL 17 used `pg_dump --format=custom --schema=ibeseech --strict-names --enable-row-security --no-unlogged-table-data` with the same exported snapshot as the counts. Windows DPAPI CurrentUser encrypted the archive before disk write. The retained protected file is `ibeseech-development-p6-20261201T031438893Z.dump.dpapi` in the existing private iBeseech backup directory, outside Git. The encrypted file is 86,630 bytes. SHA-256 is `da54c60d771704d44739e33ac0a788b606a7dc62291f9a368f5f661c966f6c4e`.

The archive lists 146 objects and contains the application ledger and custody records. Provider schemas, provider credentials, unlogged device-location data and unlogged challenge data were excluded. No plaintext backup file was retained. The encrypted round trip and a network-isolated disposable restore passed with matching ledger and durable aggregate counts. DPAPI recovery requires the same Windows user context. Take a new snapshot before the approved migration window so later session rotation and other intervening state are represented.

A second network-isolated, memory-backed PostgreSQL rehearsal restored that snapshot, provisioned the local NOLOGIN staff role and PostGIS 3.3.7 in `extensions`, and applied all ten pending candidate SQL files in order. Counts remained two accounts, two identity links, six receipts and eleven sessions. Both new unlogged relations existed with no rows. This rehearsal applied the candidate's raw SQL and left the restored Prisma ledger intact. The hosted execution will use the approved Prisma workflow to record the ledger entries.

## Catalog and geographic boundary

The [Austin catalog](../database/reference-data/p6-austin/README.md) includes 61 GeoNames places, including Pflugerville, Austin, Round Rock, Cedar Park, Georgetown and the surrounding metro. It uses Census CBSA 12420, ACS 2025 vintage, and the pinned GeoNames CC BY 4.0 input. The candidate loader imported the staged catalog locally. PostGIS confirmed valid geometry and full containment of the Austin and Pflugerville reference cells. The [manifest](../database/reference-data/p6-austin/manifest.json) records the source and prepared asset SHA-256 values. Use catalog version `austin-cbsa12420-acs2025-r1` after owner approval of this statistical test coverage. Its `US-TX` reference key applies only to this pilot polygon. This reference data grants no market eligibility.

## FFmpeg and FFprobe

Both tools run in the local validation environment. The Render dashboard confirms the target uses the native Node Free runtime. The current deployment does not publish codec diagnostics, and Render Free does not offer a runtime shell or SSH. **Availability on the intended Render instance is unverified.** Obtain same-runtime proof before enabling media and resolve the media prerequisite before authorizing this consolidated rollout. If the approved mechanism is a fail-fast check on the exact release artifact, confirm both programs and the `libx264`, `mjpeg` and `aac` encoders before the app process can start. A failed check must keep the previous artifact serving and media disabled. A verified binary installation, if needed, is a separate reviewed functional dependency. D221 retains the documented near-limit video timeout as a temporary constraint and does not require additional Free-tier tuning. [Render shell support](https://render.com/docs/ssh)

## Owner actions and exact order

### Read-only confirmation now

1. In Render, open **ibeseech-api-dev → Environment** and confirm the single existing `LIMIT_USER` entry is `2`. Leave all entries unchanged. In **Settings → Build & Deploy**, confirm Auto-Deploy is Off. Share only the non-secret status. Confirm the FFmpeg/FFprobe prerequisite through approved runtime evidence.
2. Review the exact T005 and T006 revisions and the Austin coverage. Complete the independent implementation review and authorize the exact rollout before proceeding with the steps below.

### Supabase after review and explicit rollout authorization

1. Open **ibeseech-dev → Database → Extensions**, search for `postgis`, enable it, and select the existing `extensions` schema. If the UI cannot target that schema, the maintenance operator uses the SQL Editor with the exact `CREATE EXTENSION postgis WITH SCHEMA extensions;` command. Do not relocate an already-installed extension without review. Verify installed schema, version and enumerated privileges. The maintenance operator grants only `USAGE ON SCHEMA extensions TO ibeseech_migrator` if still absent. The member runtime uses the protected database functions. [Supabase PostGIS](https://supabase.com/docs/guides/database/extensions/postgis)
2. The authorized maintenance operator creates `ibeseech_staff_runtime` using the NOLOGIN declaration in the [role prerequisite](../database/security/staff-runtime.sql). Leave its login, passwords, memberships and hosted Founder Center access disabled. Supply no staff or migration credential to Render.
3. Open **Storage → Files → New bucket**. Use the proposed name `ibeseech-profile-media-dev`, leave Public off, set the bucket size ceiling to 25 MB and allow only `image/jpeg`, `image/png`, `image/webp`, `video/mp4` and `video/quicktime`. The application imposes its separate 15 MB photo and 25 MB video byte limits. Do not add anonymous or member list, read or write policies. Confirm the project contains only authorized test storage before accepting project-wide server custody. Only then use **Storage → S3 configuration → Generate new access key** and transfer its settings privately. Supabase project S3 keys bypass Storage RLS and can reach all buckets. If this scope cannot be accepted, keep media disabled until an approved isolation mechanism is available. [Private buckets](https://supabase.com/docs/guides/storage/buckets/fundamentals) · [S3 credential scope](https://supabase.com/docs/guides/storage/s3/authentication)
4. Freeze unrelated operations, refresh the encrypted backup and compare the live role checks, counts, and ledger against this record. Use the [scoped Prisma procedure](P4_T005_HOSTED_MIGRATION_EVIDENCE.md#execution-and-history) from the maintenance context with the dedicated migration connection, trusted TLS and exact LF files from candidate `4c7a6fd3601cf2cec412ab6313d6cf2669373a48`. Run `migrate status`, verify exactly ten pending, run `migrate deploy` once, and verify status and all 13 ledger checksums. Recheck accounts, associations, legal receipts, custody, forced RLS and denied privileged reads. Import the pinned catalog as inactive. Select the catalog for use only after its scope is approved and the environment pin may be applied.

### Render configuration and verification after prerequisites pass

Edit individual entries in **Environment**. Use **Save only**, where available, and keep one entry per name. Preserve all current auth flags, legal policy references, session keys, runtime connection, CA secret file and existing risk controls.

| Entry | Change in the authorized window |
| --- | --- |
| `APPROVED_DEPLOY_SHA` | Set the existing entry to `4c7a6fd3601cf2cec412ab6313d6cf2669373a48`. |
| `DATING_LOCATION_CATALOG_VERSION` | Set `austin-cbsa12420-acs2025-r1` only when the same database catalog is approved and active. |
| `PROFILE_MEDIA_STORAGE` | Set `supabase` only when the private bucket, runtime toolchain and credential boundaries are verified. Retain `disabled` while unresolved. |
| `PROFILE_MEDIA_S3_ENDPOINT`, `PROFILE_MEDIA_S3_REGION`, `PROFILE_MEDIA_S3_BUCKET` | Use the provider-issued direct storage S3 endpoint and its region. Use `ibeseech-profile-media-dev` if approved. |
| `PROFILE_MEDIA_S3_ACCESS_KEY_ID`, `PROFILE_MEDIA_S3_SECRET_ACCESS_KEY` | Transfer only through existing private approved channels. |
| `LIMIT_USER`, `ADMIN_GATEWAY_ENABLED`, ingress diagnostics | Retain two, disabled and disabled respectively. Keep existing credentials and CA mount. |

Select **Deploys → Manual Deploy → Deploy a specific commit** with the same full SHA after the gates pass. Verify the new version/build and revision, health, protected account and media behavior, and physical Android scenarios in the [consolidated rollout checklist](P6_DEVELOPMENT_DEPLOYMENT_PROPOSAL.md#verification-window-and-handoff). If verification fails, clear the location pin, disable media and use the previous approved revision with its matching guard. Rehearse and separately authorize any restore that would rewind application state. [Render Environment](https://render.com/docs/configure-environment-variables) · [Specific-commit deploys](https://render.com/docs/deploys#deploying-a-specific-commit)
