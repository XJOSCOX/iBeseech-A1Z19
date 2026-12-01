# P6 consolidated Development deployment proposal

D219 approves a single consolidated Development rollout. D224 accepts Group C at baseline `4c7a6fd3601cf2cec412ab6313d6cf2669373a48`, and D226 authorizes the worldwide correction. Use the [exact D226 candidate](Tasks/In%20Progress/P6-T006A.md#candidate-and-validation), still Version 1, Build 1, only after independent review. Preserve the running service and both Development accounts until execution. D221 treats Free-tier performance as a Development constraint.

The [consolidated preflight report](P6_DEVELOPMENT_PREFLIGHT.md) records the verified live ledger, role checks, encrypted backup, worldwide catalog rehearsal, owner dashboard sequence and remaining execution gates.

## Preflight and migrations

Verify the Live revision, Auto-Deploy Off, the three historically observed P4 ledger entries and the currently expected private runtime connection. Confirm the current live ledger before relying on that snapshot. Retain the previous reviewed artifact and configuration, the Render CA file, the two-account capacity, known admission settings, current legal references, and all authentication and session keys. Keep the staff gateway disabled.

Rehearse the exact application and ledger backup in disposable PostgreSQL. Record schema and archive digests, identity and account counts, legal and session checks, migration object ownership, RLS, and restoration. Keep provider Auth data and media backups governed separately.

Apply pending entries in order through the dedicated Prisma migration role and one authoritative ledger. The first three entries were recorded in hosted Development under D180. The remaining eleven entries are the pending set against that historical ledger. Verify the actual ledger and all SHA-256 values before authorizing any changes. Hashes are computed from the candidate's tracked Git bytes.

| Order | Migration | SHA-256 | Ledger disposition |
| --- | --- | --- | --- |
| 1 | `20261129000100_account_admission_foundation` | `65c005e80b697ccc4ffbb6df4b3a01a46a615226b4a0c2370d6290741e2d78e1` | Historical P4 ledger |
| 2 | `20261129000200_configurable_registration_sessions` | `4ed4aef67b166f28a67ecdd95cb36feb0ec142d2c12e33d537436b28977f524e` | Historical P4 ledger |
| 3 | `20261130000100_legal_discovery_routing` | `7ac994a6588a2bea742a8b2e9797d44b65940fd85bf9db0805404d23309d1e5f` | Historical P4 ledger |
| 4 | `20261130000200_authorization_foundation` | `81248dbdc55df75e890bc49b15bcf291d040c28e6c6dfa96351063c122a78887` | Pending on the last recorded ledger |
| 5 | `20261130000300_staff_gateway` | `e84c134af3d584c9dff11464604740fec396d851b0f679b2fb4ddda2bcbef678` | Pending on the last recorded ledger |
| 6 | `20261130000400_staff_administration` | `757f2abfb7b069d4badeb40e4fe2276663fa8a092172188073e094d34a04a870` | Pending on the last recorded ledger |
| 7 | `20261130000500_member_registration_admin` | `79d92e2448ca8face26036d5a13fd0559c671df9463e9fc568d4a53000bc3640` | Pending on the last recorded ledger |
| 8 | `20261130000600_onboarding_drafts` | `66dc95f21230309436f0b24cb002872c13525abb974a90fd3fdeaee12ba1a912` | Pending on the last recorded ledger |
| 9 | `20261130000700_enforce_onboarding_mutations` | `32fcfad11d71b09c10c060c08e0c136c5eebf64256741661879a1348804ec048` | Pending on the last recorded ledger |
| 10 | `20261130000800_dating_preferences_location` | `12c845570174cea6f7a1dd509eae76d86a14344cbcfa6b0b66bd8007f9d398e6` | Pending on the last recorded ledger |
| 11 | `20261130000900_profile_media` | `186401e068bf93b1842a51ecd56f5193423568d6d7b763fe79cbafbb2c6dd5b9` | Pending on the last recorded ledger |
| 12 | `20261130001000_restricted_dating_location` | `d1177a8411f10b6dd479b8fe8c8c3acf3c274a3e40de2f2fb502c72a8b998a7b` | Pending on the last recorded ledger |
| 13 | `20261130001100_profile_privacy` | `044384aacff388b41506eda7160603b202b7517976abb5c5b1f2ebf794037ee0` | Pending on the last recorded ledger |
| 14 | `20261130001200_worldwide_dating_location` | `4245481fb70062c634cd41e59e57a576fba0838727ecb54c98629872bdd99145` | Pending after the Group C baseline |

For a separately authorized migration window, compare the live ledger and a private preflight archive against the exact candidate using the [accepted scoped Prisma workflow](P4_T005_HOSTED_MIGRATION_EVIDENCE.md#execution-and-history). Keep the dedicated migration credential in the maintenance context. Confirm the migration role owns the application schema, has no superuser or RLS-bypass privileges, and can use PostGIS in `extensions`. Verify the NOLOGIN dedicated staff runtime role exists before the P5 staff migrations. Keep Founder Center and its private gateway credentials out of Render. [P5 prerequisites](P5_DEVELOPMENT_DEPLOYMENT_PLAN.md#3-later-p5-database-rollout-boundary)

Create the encrypted application backup with `pg_dump --no-unlogged-table-data`. The schema and ledger include durable preferences, manual city, accounts, provider associations, legal acceptance and session custody. Exclude all current device location and one-use challenge data. Verify the restore target with the expected owner, roles and PostGIS. Review provider-managed backup behavior separately before claiming any physical purge timing. After the migration compare admitted account counts, provider identity edges, receipt/custody counts and the minimum two-account admission controls. Validate forced RLS and routine API access before feature enablement.

## Pinned city catalog

Use the [pinned worldwide catalog](../database/reference-data/p6-world/README.md). Its manifest records source provenance, the geographic codes and artifact checksums. The earlier Austin pilot is historical under D226.

After migration verification, generate the inactive SQL transaction from the exact reviewed checkout. The redirection below requires a byte-preserving shell such as PowerShell 7.4+ or Bash. Keep the generated SQL outside Git. Use the existing TLS-verified migration connection in the private maintenance context with `psql -X -v ON_ERROR_STOP=1 -f world-inactive.sql`. Do not pass the connection URL on the command line.

```sh
node database/scripts/prepare-location-catalog.mjs database/reference-data/p6-world/manifest.json database/reference-data/p6-world/cities.tsv.gz database/reference-data/p6-world/boundaries.geojson.gz > world-inactive.sql
```

Confirm 237,572 places across 246 geographic codes, 250 valid boundaries, and that the new catalog is inactive. These codes identify reference geography. They carry no operational market authority.

Record the previously active catalog, if any. Within the authorized window, run this transaction using the migration owner. The check prevents a misspelled or incomplete catalog from replacing the prior reference version.

```sql
BEGIN;
LOCK TABLE ibeseech.location_catalog IN SHARE ROW EXCLUSIVE MODE;
DO $$
BEGIN
  IF (SELECT count(*) FROM ibeseech.location_city_reference
      WHERE version='world-geonames-ne512-r1') <> 237572
    OR (SELECT count(*) FROM ibeseech.location_market_reference
      WHERE version='world-geonames-ne512-r1') <> 250
  THEN RAISE EXCEPTION 'Unexpected worldwide catalog inventory'; END IF;
END
$$;
UPDATE ibeseech.location_catalog SET active=false WHERE active;
UPDATE ibeseech.location_catalog SET active=true WHERE version='world-geonames-ne512-r1';
COMMIT;
```

Match the Render pin to the active version. Restore the prior catalog selection or clear the pin during rollback. Preserve stored manual city choices and all market restrictions. Verify private location setup separately from discovery, which stays closed.

## Private storage and media processing

For a separately approved Development rollout, configure a private bucket dedicated to profile media in the existing Supabase Development project. Deny anonymous and direct client listing, read and write access. Keep quarantine originals separate from derivative review objects. Supabase-generated S3 keys bypass Storage RLS and cover the project’s buckets. The configured bucket and object-specific grants restrict the application path. Verify the dedicated Development project contains only authorized test storage before approving project-wide server custody, or supply an approved isolated credential and compatible adapter. Keep the key server-side, record rotation and containment, and exclude verification, administrative evidence and unrelated media from this storage boundary. [Supabase S3 authentication](https://supabase.com/docs/guides/storage/s3/authentication) · [Private Storage access](https://supabase.com/docs/guides/storage/serving/downloads)

Keep `PROFILE_MEDIA_STORAGE=disabled` until storage and media activation are separately authorized. An authorized `supabase` profile supplies `PROFILE_MEDIA_S3_ENDPOINT`, `PROFILE_MEDIA_S3_REGION`, `PROFILE_MEDIA_S3_BUCKET`, `PROFILE_MEDIA_S3_ACCESS_KEY_ID` and `PROFILE_MEDIA_S3_SECRET_ACCESS_KEY` privately. Edit the existing Render environment entries in place when present. Avoid importing a full profile over existing values. Local fixtures may use `local` mode with a loopback S3-compatible store. Keep templates blank for provider values. Preserve D189 across applicable profiles and templates.

Use the Render native Debian runtime and the [startup check](P6_DEVELOPMENT_PREFLIGHT.md#ffmpeg-and-ffprobe) for FFmpeg, FFprobe and the required encoders. It gates the API process itself, so the initial authorized guarded deploy may use the approved Storage configuration. The local worker handles one active transcode per API process. It uses a temporary file, bounds each input to the signed length and approved size, caps each run at 45 seconds, and uses a 120-second database lease. Budget for at most 25 MB original bytes and 3 MB output per worker, plus encoder memory and filesystem overhead. The local Free-quota assessment timed out on the near-limit 4K60 video twice at 45 seconds. Both photo cases completed. D221 keeps this as a known temporary limit. Use adequate local resources for functional video validation. Investigate this environment only if the constraint prevents a necessary test. Preserve the validated deadline, cleanup and media safeguards. Defer production tuning, capacity sizing and load tests to pre-launch. No purchase or hosting change is authorized. [Resource assessment](P6_MEDIA_RESOURCE_ASSESSMENT.md)

Verify five-minute signed uploads with byte and type binding, and 60-second authorized derivative previews. Verify quarantine remains private, requests cannot list storage, and storage denies unsigned object reads. Test incomplete PUT retry, processing failure, object deletion and the periodic reaper after expiration at the approved exact revision. A signed preview remains usable until its short expiry or object removal. Keep discovery and all public media publication closed. [Storage architecture](MEDIA_STORAGE_ARCHITECTURE.md#p6-profile-media)

## Android and rollback

Use the Development Android Studio variant with the exact API baseline. Use only the two authorized test profiles. Start with synthetic media and fixtures. Test real coarse location only in the approved restricted window with the reviewed catalog and tester consent. Check save and resume, permission denial and manual test city fallback, both distance units, gallery and camera, cropping, image and video playback, upload retry, replacement, ordering, deletion and requirement feedback. D223 approves the concrete OD-015 and OD-016 P6 policy. Real-location collection still depends on the pinned catalog and scoped hosted authorization. [Restricted Development location plan](P6_LOCATION_PRIVACY_PLAN.md) Level 1 and final profile review remain independent, and OD-017 still governs field disclosure and publication.

Before an authorized deploy, the owner verifies the existing service and leaves Auto-Deploy Off. In **Environment**, edit the existing `APPROVED_DEPLOY_SHA` entry and only the approved feature entries, using **Save only** where available. Keep one entry per name, preserve `LIMIT_USER=2`, the dedicated runtime connection, the Render CA secret file, existing provider/custody keys and legal references. An environment import can create duplicates, so edit in place. Leave the location pin blank and `PROFILE_MEDIA_STORAGE=disabled` until their prerequisites and authorization are in place. Set **Start Command** to the linked [native runtime check](P6_DEVELOPMENT_PREFLIGHT.md#ffmpeg-and-ffprobe). Select **Manual Deploy → Deploy a specific commit**, using the candidate SHA recorded in T006A after the approved migration and configuration preflight. Verify `GET /version`, existing session and registration behavior, health/readiness, and disabled unsupported access. If any isolation or stability check fails, remove the location catalog pin and disable media, stop new uploads and redeploy the previous reviewed artifact with its matching guard and original Start Command. Keep account-capacity, emergency and custody controls subject to the existing incident procedure. Keep encrypted backups and private object inventory through the rollback window. Restore the database or drop objects only under the separately approved recovery procedure, after accounting for writes and revocations since the backup. Reconcile database records and bucket inventory before reopening the feature.

## Verification window and handoff

1. Record owner-confirmed Live revision and initial logs. Check canonical health, liveness, readiness, and `GET /version` for iBeseech, version 1, build 1, Development and the exact trusted Render revision. Check legal/auth method availability and confirm the two existing Development accounts can still sign in and restore their sessions. Preserve current refresh rotation and revocation behavior.
2. In the approved Development Android Studio variant, verify resume and autosave, required and optional fields, private settings, Verified only composition, pause/resume, safe preview, two themes and localized controls. Test coarse location permission and denial, manual city selection and clear, searches for cities on different continents, stale refresh on foreground return, permission withdrawal, radius and both units. Verify no dating/discovery/matching becomes available.
3. After media enablement, test photo picker and camera, supported photo/video uploads, private preview, rejection, retry, processing beyond the client polling window, reconnect and foreground return, replacement, ordering and removal. Confirm unauthorized previews and raw original access are denied. Preserve the 45-second resource bound and record any Development-hosting limit under D221. Use a representative supported clip for phone validation.
4. Capture app version/build, device outcomes, approved test window and exact backend revision without recording session data or member locations. Return the evidence for independent review and future explicit acceptance. D220 places planned and unregistered P6.1 after P6 physical-device validation and before P7.
