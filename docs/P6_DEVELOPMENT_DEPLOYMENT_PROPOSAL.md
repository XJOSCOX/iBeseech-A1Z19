# P6 consolidated Development deployment proposal

D219 approves one consolidated Development rollout after Group C, with no current deployment or provisioning. D217 authorizes local synthetic validation. Backend release identification remains Version 1, Build 1. Preserve the running Render service and both Development accounts. The reviewed exact candidate, passing applicable functional and security checks, and geographic and hosting prerequisites are necessary before execution. D221 treats Free-tier performance as a Development constraint.

## Preflight and migrations

Verify the Live revision, Auto-Deploy Off, the three historically observed P4 ledger entries and the currently expected private runtime connection. Confirm the current live ledger before relying on that snapshot. Retain the previous reviewed artifact and configuration, the Render CA file, the two-account capacity, known admission settings, current legal references, and all authentication and session keys. Keep the staff gateway disabled.

Rehearse the exact application and ledger backup in disposable PostgreSQL. Record schema and archive digests, identity and account counts, legal and session checks, migration object ownership, RLS, and restoration. Keep provider Auth data and media backups governed separately.

Apply pending entries in their existing order through the dedicated Prisma migration role and one authoritative ledger. Migrations through P5 retain the [P5 deployment prerequisites](P5_DEVELOPMENT_DEPLOYMENT_PLAN.md#3-later-p5-database-rollout-boundary). The four P6 entries add private drafts, stronger mutation validation, dating preferences and the private media foundation:

1. `20261130000600_onboarding_drafts`
2. `20261130000700_enforce_onboarding_mutations`
3. `20261130000800_dating_preferences_location`
4. `20261130000900_profile_media`

Before the location migration, verify PostGIS is installed in `extensions` and the migration role has schema usage. Arrange extension provisioning under separate authority if needed. The migration owner must remain non-superuser and non-bypass. Verify current Supabase schema placement, extension privileges, the synthetic geography index and continued denial to member and staff executors. Use [migration history](../database/migrations/README.md) for the prior ledger steps.

## Private storage and media processing

For a separately approved Development rollout, configure a private bucket dedicated to profile media in the existing Supabase Development project. Deny anonymous and direct client listing, read and write access. Keep quarantine originals separate from derivative review objects. Scope and protect storage S3 credentials, keep them server-side, and document provider credential scope, rotation and incident procedures. No verification, evidence or other product media shares this credential or bucket. [Supabase S3 authentication](https://supabase.com/docs/guides/storage/s3/authentication) · [Private Storage access](https://supabase.com/docs/guides/storage/serving/downloads)

Keep `PROFILE_MEDIA_STORAGE=disabled` until storage and media activation are separately authorized. An authorized `supabase` profile supplies `PROFILE_MEDIA_S3_ENDPOINT`, `PROFILE_MEDIA_S3_REGION`, `PROFILE_MEDIA_S3_BUCKET`, `PROFILE_MEDIA_S3_ACCESS_KEY_ID` and `PROFILE_MEDIA_S3_SECRET_ACCESS_KEY` privately. Edit the existing Render environment entries in place when present. Avoid importing a full profile over existing values. Local fixtures may use `local` mode with a loopback S3-compatible store. Keep templates blank for provider values. Preserve D189 across applicable profiles and templates.

Install supported FFmpeg and FFprobe with H.264 encoding in the reviewed runtime or an equivalently isolated processing environment. Verify the actual artifact and container isolation before enablement. The local worker handles one active transcode per API process. It uses a temporary file, bounds each input to the signed length and approved size, caps each run at 45 seconds, and uses a 120-second database lease. Budget for at most 25 MB original bytes and 3 MB output per worker, plus encoder memory and filesystem overhead. The local Free-quota assessment timed out on the near-limit 4K60 video twice at 45 seconds. Both photo cases completed. D221 keeps this as a known temporary limit. Use adequate local resources for functional video validation. Investigate this environment only if the constraint prevents a necessary test. Preserve the validated deadline, cleanup and media safeguards. Defer production tuning, capacity sizing and load tests to pre-launch. No purchase or hosting change is authorized. [Resource assessment](P6_MEDIA_RESOURCE_ASSESSMENT.md)

Verify five-minute signed uploads with byte and type binding, and 60-second authorized derivative previews. Verify quarantine remains private, requests cannot list storage, and storage denies unsigned object reads. Test incomplete PUT retry, processing failure, object deletion and the periodic reaper after expiration at the approved exact revision. A signed preview remains usable until its short expiry or object removal. Keep discovery and all public media publication closed. [Storage architecture](MEDIA_STORAGE_ARCHITECTURE.md#p6-profile-media)

## Android and rollback

Use the Development Android Studio variant with the exact API baseline. Use only authorized synthetic profiles and simulated locations for physical-device onboarding validation. Check save and resume, permission denial and manual test city fallback, both distance units, gallery and camera, cropping, image and video playback, upload retry, replacement, ordering, deletion and requirement feedback. D218 approves the location privacy direction. Real-location collection also requires the concrete OD-015 and OD-016 decisions and a reviewed change set. [Restricted Development location plan](P6_LOCATION_PRIVACY_PLAN.md) Level 1 and final profile review remain independent, and OD-017 still governs field disclosure and publication.

Before an authorized deploy, verify the candidate’s full Git SHA, guard only that revision and leave Auto-Deploy Off. Verify `GET /version`, existing session and registration behavior, health/readiness, and disabled unsupported access. If any isolation or stability check fails, disable media configuration, stop new uploads and redeploy the previous reviewed artifact with its matching guard. Keep encrypted backups and private object inventory through the rollback window. Restore the database or drop objects only under the separately approved recovery procedure, after accounting for writes and revocations since the backup. Reconcile database records and bucket inventory before reopening the feature.
