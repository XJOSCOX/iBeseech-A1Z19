# P7 discovery Development candidate

**Status:** Prepared locally for independent review. D264 authorizes implementation, not hosted rollout. Hosted Development remains Backend Version 1, Build 9 with 36 applied migrations. The proposed runtime is Backend Version 1, Build 10. No hosted migration, Render deployment or policy publication occurred in this task group.

## Candidate artifacts

The candidate completes the filter catalog after the owner accepted the four targeted corrections within the reviewed source scope at `64f6654cf485107024cc5ca568b6de787a85db51`. The following checksums identify the final migration artifacts.

| Pending migration, in order | SHA-256 |
| --- | --- |
| `20261201001200_discovery_foundation` | `A6C61248040340C216567A8278E940C6669B4841984BB6A296558E71D2EBA029` |
| `20261201001300_discovery_geography` | `9B411B766138E341CA1F72FFB0BA2FC1235C4296C95274057CA42235DE8D3715` |
| `20261201001400_discovery_query` | `82B157754AC8896D307397A1380B4585B980E9D3939D19426134FB9843B1780F` |
| `20261201001500_discovery_management` | `A46BE713EE109D0EA619AF1FBE66530963F0603EA35BE6CDD62FEBF7E7B0501C` |
| `20261202000000_discovery_profile_catalog` | `213BC9FBA8305BC51F27AD912B3EBA3CA0FFB434ADA252478FBB695C10E477F7` |

The Development APK is at `apps/android/app/build/outputs/apk/development/debug/app-development-debug.apk` with SHA-256 `C5DD3629C91C0C47CB6FB063487A4089DA0D4F9E41728FCB1460589FC4E72EFA`.

Migration hashes above are of the committed Git SQL bytes. The five P7 migration paths are pinned to LF in `.gitattributes` so a Windows checkout presents the same migration bytes to Prisma.

## Validation and remaining gates

The disposable PostgreSQL fixture passed with all 41 migrations, every approved filter, the inherited paging and location regressions, and old and new member contracts. The API suite passed 75 tests with one existing conditional skip. All 38 Founder browser tests passed. Android unit tests, ktlint, lint and APK assembly passed. [Detailed command evidence](Tasks/In%20Progress/P7-T007.md).

### Contract comparison

The five approved weights remain in the versioned policy. Distance ranking uses the same coarse disclosure band as search, with a neutral contribution when the band is suppressed. Precise local coordinates remain internal to the mandatory reciprocal radius check. A change in mandatory eligibility can still remove a nearby result. Remote proximity uses permitted city centers and requires both the selected origin and the candidate country to remain active.

Country access is controlled by protected, environment-scoped discovery market records. Migration 38 seeds no authorizations. Selected locations become usable when the appropriate country authorization is confirmed and provisioned through the separately approved market process. Ordinary nearby discovery between admitted Development members continues under the existing D261 verification evidence and location requirements.

| T001 filters | Minimum tier | Authoritative input and visibility |
| --- | --- | --- |
| Age, distance, minimum photos, Level 2 verified | Free | Calculated age, pinned disclosed distance band, authorized processed photos and actual P12 identity evidence |
| Dating category, relationship intentions and structure, has children, wants children, religion, languages, smoking, drinking, cannabis, biography presence | Free | Current supported profile answers, with each optional disclosure and filter gated by the member's privacy selections |
| Height, education, occupation, fitness, pets, diet, zodiac, love language, communication style, interests, personality type | Gold | Current supported profile answers with privacy checks. Height is a range in centimeters. Occupation uses an optional structured category and leaves saved job text intact |
| Recently active | Gold | Server-recorded sign-in and meaningful activity from member sessions, grouped into today and yesterday in UTC. Members of every tier can opt into disclosure. No exact time or online status is exposed |

Platinum includes Gold filters. Discovery Management controls filter availability, tier grants within the approved ceiling, and the allowed choices. The database intersects those settings with enabled onboarding questions and choices, and Android builds controls from that effective catalog. Hidden optional answers do not participate in filters, ranking or common-ground highlights. P12 public identity evidence and P16 advanced compatibility retain their separate dependencies.

Migration 41 appends a revision to the existing onboarding configuration with the nine new fields optional. Prior versions, incomplete assignments, answers, media and completed status are preserved. Members with completed profiles can edit the fields from the usual profile editor. Legacy API responses omit the new fields and legacy privacy writes retain the new privacy selections. New visibility controls are opt-in.

Independent repository-level review of the final commit and migration hashes remains pending under D092. A local disposable fixture is not a hosted backup, restore, or live compatibility proof. The owner has not yet accepted a physical Android discovery journey. P7 tasks therefore remain In Progress.

## Controlled rollout after separate authorization

1. Reconfirm the exact live Build 9 revision and all 36 hosted migration checksums. Capture protected member, staff, media and onboarding configuration counts and fingerprints.
2. Produce a fresh encrypted hosted database backup and verify isolated restoration. Rehearse the exact five migration artifacts on that restored copy with the dedicated migrator. Verify Build 9 and the existing Android APK against the migrated schema.
3. Apply migrations 37–41 in order through the dedicated Prisma workflow and migration role. Verify all 41 ledger checksums, protected data preservation and runtime and staff privilege isolation. Verify that migration 41 advances the restored onboarding head by one revision and that existing assignments and completion status are preserved.
4. Stage only the reviewed Build 10 runtime SHA in the private Render profile. The owner separately deploys Render. Verify live revision, readiness, member and signed staff paths, then test the local Founder Discovery workspace and physical Android discovery with the two authorized Development members.

No P8 durable interactions, P12 verification implementation, or Production activation is included.
