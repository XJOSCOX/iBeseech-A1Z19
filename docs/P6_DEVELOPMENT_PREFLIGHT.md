# P6 Development rollout preflight

Status as of November 30, 2026 (America/Chicago). The historical preflight evidence below records the review baseline. The [D227 execution record](#d227-database-rollout-results) records the completed database rollout. The [post-deployment record](#hosted-post-deployment-validation) documents the successful Render deployment. Physical-device verification remains pending.

## Exact revisions and hosted state

| Check | Result |
| --- | --- |
| T005 and functional candidate | `4c7a6fd3601cf2cec412ab6313d6cf2669373a48`, iBeseech backend Version 1, Build 1. Authenticated GitHub lookup succeeded. [T005 commit](https://github.com/XJOSCOX/iBeseech-A1Z19/commit/4c7a6fd3601cf2cec412ab6313d6cf2669373a48) |
| T006 evidence | `3e114bc75e1e1a83c5f6847a79154e27c99fda7e`. Authenticated GitHub lookup succeeded, and the remote main reference matched this revision at preflight. The evidence commit carries documentation. [T006 commit](https://github.com/XJOSCOX/iBeseech-A1Z19/commit/3e114bc75e1e1a83c5f6847a79154e27c99fda7e) |
| Render | The authenticated Deploys dashboard showed `c4ce501e0863cddbd91307412ffe9e222844e141` Live, on Node Free. Canonical health, liveness, readiness and auth availability returned HTTP 200. `/version` returned HTTP 404 on the existing revision. Email was enabled and Google, Facebook and phone were disabled. [Render deployments](https://render.com/docs/deploys) |
| Capacity and deploy policy | The owner directly confirmed `LIMIT_USER=2` and Auto-Deploy **Off** in the Render dashboard. The private profile matches the verified runtime connection and Live deploy guard. The hosted admission row enables Development registration and passwords with an operational maximum of 10,000. The effective cap is two, and both slots are occupied. |
| Accounts, associations and legal receipts | Two active accounts and two provider associations. Both associations matched existing Auth users in the expected project through two read-only Auth responses. Six legal receipts and three required references were present, with all current required receipts covered for both accounts. |
| Session custody | Eleven session records, eight revoked and three marked active with sealed custody. One met all application and provider expiry bounds at the snapshot. A certificate-verified read-only runtime connection worked and was denied access to sealed custody. No password, session refresh, credential change, account operation or protected values were needed. |
| Migration ledger | SHA-256 was recomputed from the exact tracked candidate bytes for all 13 migrations. The live ledger contained exactly the first three entries, all completed with one applied step each and matching hashes. Ten entries remain pending. [Full checksum inventory](P6_DEVELOPMENT_DEPLOYMENT_PROPOSAL.md#preflight-and-migrations) |
| Database prerequisites | Certificate and hostname verification succeeded with the existing trusted Supabase CA on both dedicated connections. The migrator owns the application schema and lacks superuser, RLS bypass and provider-data access. The runtime is separate, cannot create app objects or read sealed custody, and uses the approved search path. The staff runtime role is absent. PostGIS 3.3.7 is available and is currently uninstalled. The migrator currently has no `extensions` schema usage. |

## Independent Group C review

ChatGPT accepted T005 at `4c7a6fd3601cf2cec412ab6313d6cf2669373a48` and T006 at `3e114bc75e1e1a83c5f6847a79154e27c99fda7e` within their approved local implementation scope. No new blocking findings were identified in the reviewed areas. Review covered the relevant database migrations, API authorization, Android location and privacy, session binding, Founder Center projection, integrated validation evidence and rollout runbook. The review was a source and evidence review, without an independent test rerun or exhaustive security audit.

The original **304 passing checks** remain recorded as 140 backend, configuration and database tests, 11 authorization checks, 25 database/browser checks, 92 Android JVM tests and 36 emulator checks. Physical-device evidence, owner acceptance and hosted execution retain their respective gates.

## Encrypted backup and migration rehearsal

The read-only, repeatable-read application snapshot was exported at **9:14:38 PM CST** on November 30, 2026. PostgreSQL 17 used `pg_dump --format=custom --schema=ibeseech --strict-names --enable-row-security --no-unlogged-table-data` with the same exported snapshot as the counts. Windows DPAPI CurrentUser encrypted the archive before disk write. The retained protected file is `ibeseech-development-p6-20261201T031438893Z.dump.dpapi` in the existing private iBeseech backup directory, outside Git. The encrypted file is 86,630 bytes. SHA-256 is `da54c60d771704d44739e33ac0a788b606a7dc62291f9a368f5f661c966f6c4e`.

The archive lists 146 objects and contains the application ledger and custody records. Provider schemas, provider credentials, unlogged device-location data and unlogged challenge data were excluded. No plaintext backup file was retained. The encrypted round trip and a network-isolated disposable restore passed with matching ledger and durable aggregate counts. DPAPI recovery requires the same Windows user context. Take a new snapshot before the approved migration window so later session rotation and other intervening state are represented.

A second network-isolated, memory-backed PostgreSQL rehearsal restored that snapshot, provisioned the local NOLOGIN staff role and PostGIS 3.3.7 in `extensions`, and applied all ten pending candidate SQL files in order. Counts remained two accounts, two identity links, six receipts and eleven sessions. Both new unlogged relations existed with no rows. This rehearsal applied the candidate's raw SQL and left the restored Prisma ledger intact. The hosted execution will use the approved Prisma workflow to record the ledger entries.

## Catalog and geographic boundary

D226 rejects the Austin-only rollout artifact. The [worldwide catalog](../database/reference-data/p6-world/README.md) preserves Austin metro coverage and adds 237,572 populated places across 246 geographic codes. Its [manifest](../database/reference-data/p6-world/manifest.json) pins 250 Natural Earth geographic boundaries and the GeoNames data. The [D226 validation record](Tasks/Completed/P6-T006A.md#candidate-and-validation) contains the current proof.

The first preflight ledger and backup describe the observed baseline. The D226 candidate adds migration 14, so eleven entries are pending against that baseline. Refresh the ledger and backup before authorized execution. The worldwide reference catalog is staged and selected independently of operational market status.

## FFmpeg and FFprobe

Render documents FFmpeg as available during builds and at runtime on its native Debian 12 stack. Debian's FFmpeg package ships FFprobe alongside FFmpeg. Use the existing native Node service and the startup check below. It runs against the exact candidate in Render's runtime environment before handing off to the existing API start command. No application source, build command, dependencies, environment-variable schema or version/build metadata change is required. The media startup check also applies to the updated D226 candidate at Version 1, Build 1. [Render native runtime tools](https://render.com/docs/native-runtimes#tools-and-utilities) · [Debian FFmpeg package contents](https://packages.debian.org/bookworm/amd64/ffmpeg/filelist)

Paste this **Start Command** as a single line. Render flattened the initial multiline entry without adding separators. The explicit semicolons keep each command separate. Keep the existing guarded **Build Command** and the `/health/ready` health check. The startup check runs in all configurations of this P6 release so the same revision can support authorized media enablement later.

```sh
set -eu; ffmpeg_version="$(ffmpeg -version)"; ffprobe_version="$(ffprobe -version)"; encoders="$(ffmpeg -hide_banner -encoders)"; printf '%s\n' "$encoders" | awk '$2 == "libx264" { video = 1 } $2 == "mjpeg" { photo = 1 } $2 == "aac" { audio = 1 } END { exit !(video && photo && audio) }' || { printf '%s\n' 'P6 media runtime is missing a required encoder.' >&2; exit 1; }; printf '%s\n' "$ffmpeg_version" "$ffprobe_version" | awk '/^ff(mpeg|probe) version /'; printf '%s\n' 'P6 media runtime checks passed.'; exec npm start --workspace @ibeseech/api
```

The authorized deploy must show both versions and the success line in the start logs before the new API can pass readiness. A missing binary, failing probe or missing encoder stops startup. The current instance remains the rollback baseline. Once private storage is verified and activation is approved, the guarded launch can receive `PROFILE_MEDIA_STORAGE=supabase` within the same deploy. It cannot serve media until the runtime check passes. Until that authorized launch, retain the existing disabled state. D221 preserves the existing near-limit timeout as a temporary Development resource constraint. [Render deploy failure and readiness behavior](https://render.com/docs/deploys) · [Render Free shell availability](https://render.com/docs/ssh#compatible-service-types)

A disposable Debian 12 amd64 container installed Debian FFmpeg `7:5.1.9-0+deb12u1`. Both programs reported version `5.1.9-0+deb12u1`. The exact shell check handed off to the expected API command with the three encoders present. Controlled runs with FFprobe missing and with AAC removed both stopped before the handoff. The API command was stubbed for these shell checks. The actual processor then passed both existing tests via `node --test apps/api/tests/profile-media.test.mjs`, including photo and video encoding and metadata removal, using the same binaries. This rehearses the native package and guard locally. The actual Render process check happens only at authorized startup.

## Owner actions and exact order

### Before hosted changes

ChatGPT completed the independent implementation review of `96251561a0160144d09cc89fc71f15eb9e3607d9` and recommended acceptance within its reviewed scope. The owner completed the Supabase dashboard setup before the D227 database rollout. The Render dashboard changes are prepared for the deployment window. Retain the owner-confirmed Render settings. [Review scope](Tasks/Completed/P6-T006A.md#independent-implementation-review)

### Supabase procedure executed under D227

1. Open **ibeseech-dev → Database → Extensions**, search for `postgis`, enable it, and select the existing `extensions` schema. If the UI cannot target that schema, the maintenance operator uses the SQL Editor with the exact `CREATE EXTENSION postgis WITH SCHEMA extensions;` command. Do not relocate an already-installed extension without review. Verify installed schema, version and enumerated privileges. The maintenance operator grants only `USAGE ON SCHEMA extensions TO ibeseech_migrator` if still absent. The member runtime uses the protected database functions. [Supabase PostGIS](https://supabase.com/docs/guides/database/extensions/postgis)
2. The authorized maintenance operator creates `ibeseech_staff_runtime` using the NOLOGIN declaration in the [role prerequisite](../database/security/staff-runtime.sql). Leave its login, passwords, memberships and hosted Founder Center access disabled. Supply no staff or migration credential to Render.
3. Open **Storage → Files → New bucket**. Use the proposed name `ibeseech-profile-media-dev`, leave Public off, set the bucket size ceiling to 25 MB and allow only `image/jpeg`, `image/png`, `image/webp`, `video/mp4` and `video/quicktime`. The application imposes its separate 15 MB photo and 25 MB video byte limits. In **Storage → Policies**, verify that neither bucket-specific policies nor broader `storage.objects` policies give anonymous or member clients list, read or write access to this bucket. Confirm the project contains only authorized test storage before accepting project-wide server custody. Only then open **Storage → S3 configuration**, enable the S3 protocol if it is off, and select **Generate new access key**. Transfer the endpoint, region and key pair privately. Supabase project S3 keys bypass Storage RLS and can reach all buckets. If this scope cannot be accepted, keep media disabled until an approved isolation mechanism is available. [Private buckets](https://supabase.com/docs/guides/storage/buckets/fundamentals) · [Storage access control](https://supabase.com/docs/guides/storage/security/access-control) · [S3 credential scope](https://supabase.com/docs/guides/storage/s3/authentication)
4. Freeze unrelated operations, refresh the encrypted backup and compare the live role checks, counts, and ledger against this record. Use the [scoped Prisma procedure](P4_T005_HOSTED_MIGRATION_EVIDENCE.md#execution-and-history) from the maintenance context with the dedicated migration connection, trusted TLS and LF migration files from the [exact D226 candidate](Tasks/Completed/P6-T006A.md#candidate-and-validation). Run `migrate status`, verify exactly eleven pending against the last observed ledger, run `migrate deploy` once, and verify status and all 14 ledger checksums. Recheck accounts, associations, legal receipts, custody, forced RLS and denied privileged reads. Import and activate the reviewed worldwide catalog using the [separate catalog procedure](P6_DEVELOPMENT_DEPLOYMENT_PROPOSAL.md#pinned-city-catalog).

The maintenance operator can verify the role and PostGIS setup with these read-only checks before starting the migration:

```sql
SELECT n.nspname AS installed_schema,
       e.extversion,
       has_schema_privilege('ibeseech_migrator', n.oid, 'USAGE') AS migrator_usage
FROM pg_extension AS e
JOIN pg_namespace AS n ON n.oid = e.extnamespace
WHERE e.extname = 'postgis';

SELECT has_database_privilege('ibeseech_migrator', current_database(), 'TEMP')
       AS migrator_can_stage_catalog;

SELECT rolname, rolcanlogin, rolsuper, rolcreatedb, rolcreaterole,
       rolinherit, rolreplication, rolbypassrls
FROM pg_roles
WHERE rolname = 'ibeseech_staff_runtime';
```

Expect one PostGIS row in `extensions` with migrator usage true, TEMP on the Development database for transaction-local catalog staging, and one staff runtime role row with each listed attribute false. The operator keeps the existing application migration and runtime logins separate.

### Render configuration and verification after prerequisites pass

Edit individual entries in **Environment**. Use **Save only**, where available, and keep one entry per name. Preserve all current auth flags, legal policy references, session keys, runtime connection, CA secret file and existing risk controls.

| Entry | Change in the authorized window |
| --- | --- |
| `APPROVED_DEPLOY_SHA` | Set the existing entry to the [exact D226 candidate](Tasks/Completed/P6-T006A.md#candidate-and-validation). |
| `DATING_LOCATION_CATALOG_VERSION` | Set `world-geonames-ne512-r1` only when the same database catalog is approved and active. |
| `PROFILE_MEDIA_STORAGE` | In the approved guarded launch, set `supabase` only with the verified private bucket and credential boundaries. The startup check verifies the runtime toolchain before the API starts. Otherwise retain `disabled`. |
| `PROFILE_MEDIA_S3_ENDPOINT`, `PROFILE_MEDIA_S3_REGION`, `PROFILE_MEDIA_S3_BUCKET` | Use the provider-issued direct storage S3 endpoint and its region. Use `ibeseech-profile-media-dev` if approved. |
| `PROFILE_MEDIA_S3_ACCESS_KEY_ID`, `PROFILE_MEDIA_S3_SECRET_ACCESS_KEY` | Transfer only through existing private approved channels. |
| `LIMIT_USER`, `ADMIN_GATEWAY_ENABLED`, ingress diagnostics | Retain two, disabled and disabled respectively. Keep existing credentials and CA mount. |

Set the Start Command to the [native media startup check](#ffmpeg-and-ffprobe) once configuration changes are authorized. Follow the [specific-commit rollout order](P6_DEVELOPMENT_DEPLOYMENT_PROPOSAL.md#verification-window-and-handoff) and check the deploy logs for both versions and the success line. Verify the new version/build and revision, health, protected account and media behavior, and physical Android scenarios in the consolidated checklist. If verification fails, clear the location pin, disable media and use the previous approved revision with its matching build guard and original Start Command. Rehearse and separately authorize any restore that would rewind application state. [Render Environment](https://render.com/docs/configure-environment-variables) · [Specific-commit deploys](https://render.com/docs/deploys#deploying-a-specific-commit)

## D227 database rollout results

Owner acceptance applies to exact candidate `96251561a0160144d09cc89fc71f15eb9e3607d9`, Version 1, Build 1. The following execution evidence is dated November 30, 2026 in America/Chicago. The machine timestamps below are UTC.

| Check | Result |
| --- | --- |
| Supabase prerequisites | PostGIS 3.3.7 in `extensions`. Verified migration role ownership, TLS, schema usage and temporary table permission. The separate runtime role cannot read sealed custody or catalog tables directly. The NOLOGIN staff role has no usable role membership or direct account reads. Its only membership record is the automatic admin-only grant to `postgres`, with no inheritance or `SET ROLE`. The migration role can read the default extension reference and statistics metadata and has no provider-data table grants. |
| Private Storage | Verified private bucket, 25 MiB limit, all five approved MIME types, no client policies on Storage objects or buckets, and authenticated S3 listing. The S3 project inventory showed only the approved empty bucket. An unauthenticated client listing returned no rows. No test objects were written. |
| Encrypted recovery | DPAPI archive from a consistent snapshot at `2026-12-01T04:07:00.133Z`, 86,614 encrypted bytes, digest `4c8e826d30735a1cf281493633ea37573303026ec7c5424462a2f27fe014392d`. The network-isolated restore reproduced the original ledger and account aggregates. The application-only archive excluded provider schemas, current device location and location challenges. |
| Prisma ledger | All 14 artifacts matched the exact candidate. Scoped pre-status reported three matching entries and eleven pending. One `migrate deploy` ran from `04:07:58.967Z` to `04:08:09.120Z` and exited 0. Post-status exited 0. The live ledger contains all 14 matching checksums, each with one applied step, completed and without rollback. |
| Worldwide catalog | Imported as inactive, validated and activated in one transaction as `world-geonames-ne512-r1`. Verified 237,572 places across 246 geographic codes and 250 valid boundaries. Public coarse cells resolved in Austin, Tokyo and Hamilton. Auckland coastline and Pacific Ocean samples remained unresolved. Search returned targeted results for six cities on six continents. These were database checks using public reference samples. |
| Database size | PostgreSQL reported 93,361,843 bytes for the database and 70,934,528 bytes for the three catalog relations, including indexes. |
| Existing data | Preserved two active accounts, two separately verified Supabase Auth associations, six legal receipts and eleven session records, including three with sealed custody. Effective registration capacity remains two. Both current-location tables are empty, unlogged and under forced RLS. |
| D189 and handoff | Set the catalog pin in both applicable private profiles and prepared the exact candidate guard in `.env.render`. The six owner-supplied media settings and all unrelated values were preserved. Both tracked templates already contain the matching names and safe defaults. The private files remain ignored and untracked. The database rollout made no Render changes. The owner later deployed the approved release. |

The database is ready for the [Render dashboard sequence](#render-configuration-and-verification-after-prerequisites-pass). Use **Save only** for environment edits. Apply the FFmpeg and FFprobe Start Command in the deployment window. Leave Auto-Deploy Off and use the reviewed SHA when the owner proceeds with deployment. The [post-deployment record](#hosted-post-deployment-validation) covers the hosted checks. Authenticated physical-device onboarding remains pending.

## Hosted post-deployment validation

The owner confirmed that Render's initial launch failed when it flattened the multiline Start Command. The owner saved the single-line command with explicit separators and manually redeployed the same approved candidate `96251561a0160144d09cc89fc71f15eb9e3607d9`. The owner reported FFmpeg and FFprobe `5.1.9-0+deb12u1`, all three encoders, the startup check success line, the established database connection, the HTTP listener and Live status. Local shell validation of the documented command reached the API handoff with complete fixture binaries and stopped when AAC or FFprobe was unavailable.

| Check | Result |
| --- | --- |
| Release and health | The canonical and fallback hostnames both returned HTTP 200 from `/version`, with the exact candidate, Version 1, Build 1 and Development. Both returned alive from `/health` and `/health/live`, and ready from `/health/ready`. |
| Auth and capacity | Both hosts advertised email, with Facebook, Google and phone off. The email continuation returned `credentials` with sign-in available. Both hosts returned `REGISTRATION_CAPACITY_REACHED` (409) from registration legal requirements. Session, preference and media routes returned `AUTHENTICATION_REQUIRED` (401) without a session on both hosts. |
| Worldwide catalog | Verified the active catalog and both manifest hashes in hosted PostgreSQL. The 237,572 places, 246 geographic codes and 250 valid boundaries matched. Six public city searches and inland resolution passed. Coastal and ocean cases fell back as expected. No member location was used. |
| Private media | The checked-out S3 adapter used the actual private Development bucket to upload one synthetic image with a signed URL (200). Unsigned access was denied (403). A signed read returned the matching bytes (200). The test object was deleted and its absence verified. This check exercised the adapter and hosted bucket directly. |
| Existing accounts and custody | Two active accounts, two provider associations matched in Supabase Auth, six legal receipts, 11 sessions and three sealed custody records. `LIMIT_USER=2` remains effective. Runtime access to sealed custody and catalog tables remained denied. |

The owner will build the `developmentDebug` APK in Android Studio. Expected APK output is `apps/android/app/build/outputs/apk/development/debug/app-development-debug.apk`. Authenticated sign-in to an existing account, Android foreground location and manual city selection, and member media upload, processing and preview through the deployed API remain part of the physical-device onboarding pass. D221 and D225 remain in force. This historical test plan preceded D243 device-only location and D246 physical-device acceptance. [Final evidence](Tasks/Completed/P6-T006A.md#final-acceptance-under-d246).
