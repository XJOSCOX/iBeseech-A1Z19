# P7 discovery Development candidate

**Status:** Prepared locally for independent review. D264 authorizes implementation, not hosted rollout. Hosted Development remains Backend Version 1, Build 9 with 36 applied migrations. The proposed runtime is Backend Version 1, Build 10. No hosted migration, Render deployment or policy publication occurred in this task group.

## Candidate artifacts

The candidate is the P7 review corrections commit on main, based on `4359756c78c59ed7d65e44ff9d3e7eee30ffa54c`. The following checksums identify its migration artifacts.

| Pending migration, in order | SHA-256 |
| --- | --- |
| `20261201001200_discovery_foundation` | `45B59B6788254A5EBBB3F53C1A6F31999467B3CC48485BCBAB554DAEC60DB5F0` |
| `20261201001300_discovery_geography` | `9B411B766138E341CA1F72FFB0BA2FC1235C4296C95274057CA42235DE8D3715` |
| `20261201001400_discovery_query` | `E92366FF8A4CA47AAC178ADB245EF6D45EB360D046E609D9D04A875BC2C31B26` |
| `20261201001500_discovery_management` | `D3D30DD0DE821A9D21D15F384893904E94F29CA5451F0096C2897BF12FC84A8A` |

The Development APK is at `apps/android/app/build/outputs/apk/development/debug/app-development-debug.apk` with SHA-256 `4A19C5F336628E77474C7B1677634B11CEF532B4E0DA1839F8C09A29E2FB43B8`.

Migration hashes above are of the committed Git SQL bytes. The four P7 migration paths are pinned to LF in `.gitattributes` so a Windows checkout presents the same migration bytes to Prisma. A local worktree with older CRLF files must be normalized or freshly checked out before computing or applying migration checksums.

## Validation and remaining gates

The corrected PostgreSQL fixture applies all 40 migrations and passes the stable paging, privacy, market, budget and impression regressions. The API suite passed 75 tests with one existing conditional skip. Android unit tests, ktlint, lint and APK assembly passed. The corrected Founder Chromium fixture passed all 38 tests. [Detailed command evidence](Tasks/In%20Progress/P7-T007.md).

### Contract comparison

The five approved weights remain in the versioned policy. Distance ranking uses the same coarse disclosure band as search, with a neutral contribution when the band is suppressed. Precise local coordinates remain internal to the mandatory reciprocal radius check. A change in mandatory eligibility can still remove a nearby result. Remote proximity uses permitted city centers and requires both the selected origin and the candidate country to remain active.

Country access is controlled by protected, environment-scoped discovery market records. Migration 38 seeds no authorizations. Selected locations become usable when the appropriate country authorization is confirmed and provisioned through the separately approved market process. Ordinary nearby discovery between admitted Development members continues under the existing D261 verification evidence and location requirements.

The current baseline does not demonstrate every filter listed in T001. Some fields, including cannabis, pets and recently active, lack a supported value source or member visibility control for discovery. Full filter catalog coverage remains unresolved. The four targeted corrections are ready for independent review without claiming full T001 acceptance.

Independent repository-level review of the final commit and migration hashes remains pending under D092. A local disposable fixture is not a hosted backup, restore, or live compatibility proof. The owner has not yet accepted a physical Android discovery journey. P7 tasks therefore remain In Progress.

## Controlled rollout after separate authorization

1. Reconfirm the exact live Build 9 revision and all 36 hosted migration checksums. Capture protected member, staff, media and onboarding configuration counts and fingerprints.
2. Produce a fresh encrypted hosted database backup and verify isolated restoration. Rehearse the exact four migration artifacts on that restored copy with the dedicated migrator. Verify Build 9 and the existing Android APK continue to function against the migrated schema.
3. Apply migrations 37–40 in order through the dedicated Prisma workflow and migration role. Verify all 40 ledger checksums, zero pending/failed entries, protected data preservation and runtime/staff privilege isolation. Do not publish a non-baseline discovery policy.
4. Stage only the reviewed Build 10 runtime SHA in the private Render profile. The owner separately deploys Render. Verify live revision, readiness, member and signed staff paths, then test the local Founder Discovery workspace and physical Android discovery with the two authorized Development members.

No P8 durable interactions, P12 verification implementation, or Production activation is included.
