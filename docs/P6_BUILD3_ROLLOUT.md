# P6 Build 3 Development rollout

The deployment target is **Version 1, Build 3**, commit `24d2c982c82328d15e2c5ff7e762d338f64f3a0c`. Keep the database and Render at their current revisions until the final targeted review and rollout authorization. The evidence and test changes in this record do not change the deployment target.

## Live Build 2 and the original location failure

On December 1, 2026 the live `/version` reported Version 1, Build 2 at `2e33368bfafc55dcaee5988c756ff6ce764f6bfa` and `/health/ready` reported ready. Build 1 had omitted `DATING_LOCATION_CATALOG_VERSION` from the API process environment allowlist. Startup silently discarded the configured pin. The protected resolver could not match it to the active worldwide catalog, so both `realLocation` and `syntheticLocation` were false and Android hid device acquisition and manual city search. Build 2 passes the pin through startup using the existing contract and required no hosted migration for that fix.

## Pending migration inventory

Read-only hosted Development checks matched the first 14 completed entries to the exact Git blobs. Prisma migration status independently identified these six pending entries in this order. All six belong to the candidate’s single authoritative migration history.

| Order | Migration | SHA-256 |
| --- | --- | --- |
| 15 | `20261130001300_onboarding_sex_choices` | `0dff86868e8a1d2aba6123372ca99e659789c219f6fdbdc1f71c1c967de5e967` |
| 16 | `20261130001400_onboarding_religion_education` | `8724c53131620f151ab3b4a100f9773a295c1bf5834d64559a849ee424bed34d` |
| 17 | `20261130001500_onboarding_lifestyle_choices` | `8f50e76ebc989ae0cd376603e8fd492bd183c0288c100a2f0283b33f92e68b0e` |
| 18 | `20261201000000_onboarding_drinking_choices` | `04d56c1dee521a1d1cde2a4d2a14b4879eb8b26da5182ee35dc766ca604a7ba8` |
| 19 | `20261201000100_profile_media_member_storage` | `bfe9d20aa5cc6889d1c4d4646e7064001fad7004c1ba3979617ae95936903eea` |
| 20 | `20261201000200_precise_foreground_dating_location` | `499138db0030ad1e323d5d1825079f00f970a4c65530ce53fddf11d074d74510` |

The choice migrations preserve stored answers. An unsupported legacy value may need reselection, and a school value becomes inapplicable for certain education choices. The media migration preserves existing database records and object keys. New uploads use the member-scoped layout after Build 3 is live. Coordinate storage is confined to the expiring current device row.

## Permission downgrade and independent review

The owner reported that ChatGPT reviewed the precise-location migration and found the protected current-location architecture consistent with D235. This records that migration review. Final targeted review of the other pending items remains open.

On foreground resume Android reads the current preferences. When it detects an existing precise device point and only approximate permission, it sends `clearDevice` before checking either normal refresh deadline. PostgreSQL deletes that device row and invalidates the pending challenge. A separately chosen manual city remains selected. The clear takes effect when the authenticated request succeeds. Physical-device verification against hosted Build 3 remains pending.

The exact candidate APK, SHA-256 `52132934aa36a9a83f6d3be01b69140a644bf91adbc9fec85b0ac0c50d477d6b`, was verified on the emulator. The focused instrumentation test ran with real coarse-only Android permission and a fixture transport holding a fresh precise point and an active refresh cooldown. It observed exactly one mutation, `clearDevice`, and preserved the manual city. The separate PostgreSQL fixture verified that the authenticated mutation removed the protected row and preserved manual-city readiness. The Founder Center suite passed all 25 checks. The Development Gradle unit-test, lint, ktlint and instrumentation APK targets succeeded.

## Database execution after authorization

1. Confirm final review of the six pending migrations. Confirm both Development devices have the compatible APK before applying the choice policy. Ask both testers to pause onboarding and account activity during the database window.
2. Record a fresh redacted baseline. The current preflight counted two active accounts, two provider associations, six legal receipts, two onboarding drafts, two preference records, one manual city, zero profile media records or attempts, 11 session records and three active records with sealed provider custody. Effective capacity is two and the active catalog is `world-geonames-ne512-r1`. Reconcile any legitimate activity against the current snapshot before comparing totals.
3. From the exact candidate, pin the Prisma schema, migration lock and all 20 SQL blobs. Verify the 14 hosted entries and the six SHA-256 values above. Use the existing dedicated Prisma workflow with the TLS-verified Development session endpoint and `ibeseech_migrator` in schema `ibeseech`. Verify PostGIS is in `extensions` and that the migrator has the required schema usage. Keep the connection material in the approved private profile and out of output.
4. Refresh the encrypted application-schema snapshot as close as practical to migration execution. Use the established Windows-current-user encryption and isolated restore workflow. Verify the archive excludes unlogged device locations and challenges and provider schemas, and compare the restored ledger and durable counts. The snapshot contains application database data only. Keep the existing Supabase bucket and objects in place.
5. Use `prisma migrate status` through the dedicated runner. The six reviewed pending entries are the expected nonzero status, with no Prisma error code. On separate authorization run `prisma migrate deploy` once through that same runner and exact artifact set. A failed run requires inspection of the ledger before any retry or recovery.
6. Confirm status is clean and all 20 entries are complete and checksum-matched. Verify account, identity, legal, draft, preference, media and session preservation against the cutoff snapshot and that the worldwide catalog remains active. Pause the rollout if any reconciliation or privacy check fails. Preserve the live backup and ledger history for recovery.

The private rollout workspace on the migration workstation is `.tmp/p6-build3-rollout`. From the repository root, the operator runs the following in PowerShell to pin the artifacts, recheck the ledger, refresh the encrypted snapshot and confirm Prisma status.

```powershell
$env:NODE_EXTRA_CA_CERTS = (Resolve-Path local-config/supabase-ca.pem).Path
node .tmp/p6-build3-rollout/pin.mjs
node .tmp/p6-build3-rollout/preflight.mjs
node .tmp/p6-build3-rollout/rollout-backup.mjs
node .tmp/p6-build3-rollout/rollout-prisma.mjs status
```

After all four commands succeed and the owner authorizes hosted migration writes, run `node .tmp/p6-build3-rollout/rollout-prisma.mjs deploy`. The runner requires fresh verified backup evidence and a matching 14-entry ledger, records its deployment attempt, and verifies all 20 entries afterward.

Preflight confirmed hosted PostGIS 3.3.7 in `extensions`, migrator usage, and denied direct location and sealed-session reads for the runtime role. The December 1, 2026 snapshot at 1:17 a.m. Central passed its encrypted round trip. Its archive inventory excluded both unlogged location relations and provider schemas. An isolated PostGIS restore matched the live ledger and durable counts, including 237,572 catalog cities. All six exact SQL migrations applied to that restored copy in order as the dedicated migration role, and durable counts matched again. Existing media layout compatibility was exercised with seeded media in the local fixture.

## Exact Render update

After database verification and authorization to deploy, open Render **ibeseech-api-dev → Environment**. Edit the existing `APPROVED_DEPLOY_SHA` entry to `24d2c982c82328d15e2c5ff7e762d338f64f3a0c` and choose **Save only**. That is the single environment edit. The private Render profile already has the target SHA. Keep Auto-Deploy Off, `LIMIT_USER=2`, the existing worldwide catalog and private storage settings, and the [single-line FFmpeg and FFprobe Start Command](P6_DEVELOPMENT_PREFLIGHT.md#ffmpeg-and-ffprobe). Use **Manual Deploy → Deploy a specific commit** with the same SHA when authorized.

Verify `/version`, health and readiness before resuming the authorized device tests. Confirm managed query/audit logging and backup exclusions before collecting a precise tester fix. Verify the precise-to-approximate downgrade on a physical device while the original fix is fresh, along with onboarding restore, manual city, media upload and private previews. Keep the application schema and bucket intact if a deploy fails and review compatibility with Build 2 before choosing a recovery action.
