# P7 discovery Development candidate

**Status:** Prepared locally for independent review. D264 authorizes implementation, not hosted rollout. Hosted Development remains Backend Version 1, Build 9 with 36 applied migrations. The proposed runtime is Backend Version 1, Build 10. No hosted migration, Render deployment or policy publication occurred in this task group.

## Candidate artifacts

The candidate commit is the P7-T007 implementation commit recorded in Git history. Its artifact checksums are:

| Pending migration, in order | SHA-256 |
| --- | --- |
| `20261201001200_discovery_foundation` | `45B59B6788254A5EBBB3F53C1A6F31999467B3CC48485BCBAB554DAEC60DB5F0` |
| `20261201001300_discovery_geography` | `6AB18171B35F453AC22D113E58C1A7BE7AB26427F17670607BC8BF1C9933F3EC` |
| `20261201001400_discovery_query` | `1EFBC21DCA90B619AB01022E51F81E3A7E229FFFB26E5B0F2F5076727AF0CF70` |
| `20261201001500_discovery_management` | `D3D30DD0DE821A9D21D15F384893904E94F29CA5451F0096C2897BF12FC84A8A` |

Development APK: `apps/android/app/build/outputs/apk/development/debug/app-development-debug.apk`; SHA-256 `BD8B6FBB99123AC7FFADCF06629EBF2D45834ECF108E2CA9B5F1403288A68061`. The APK is a local build artifact and is not tracked by Git.

Migration hashes above are of the committed Git SQL bytes. The four P7 migration paths are pinned to LF in `.gitattributes` so a Windows checkout presents the same migration bytes to Prisma. A local worktree with older CRLF files must be normalized or freshly checked out before computing or applying migration checksums.

## Validation and remaining gates

The disposable PostgreSQL fixture applies all 40 migrations and passes its two-member, location, privacy, saved-filter and role-isolation assertions. API: 75 passed, 1 conditional skip. Android unit, ktlint, lint and APK assembly passed. Founder Chromium browser fixture: 38 passed, 0 failed as reported by the owner from this worktree. Founder and database TypeScript checks, scoped ESLint and Prettier passed. [Detailed command evidence](Tasks/In%20Progress/P7-T007.md).

Independent repository-level review of the final commit and migration hashes remains pending under D092. A local disposable fixture is not a hosted backup, restore, or live compatibility proof. The owner has not yet accepted a physical Android discovery journey. P7 tasks therefore remain In Progress.

## Controlled rollout after separate authorization

1. Reconfirm the exact live Build 9 revision and all 36 hosted migration checksums. Capture protected member, staff, media and onboarding configuration counts and fingerprints.
2. Produce a fresh encrypted hosted database backup and verify isolated restoration. Rehearse the exact four migration artifacts on that restored copy with the dedicated migrator. Verify Build 9 and the existing Android APK continue to function against the migrated schema.
3. Apply migrations 37–40 in order through the dedicated Prisma workflow and migration role. Verify all 40 ledger checksums, zero pending/failed entries, protected data preservation and runtime/staff privilege isolation. Do not publish a non-baseline discovery policy.
4. Stage only the reviewed Build 10 runtime SHA in the private Render profile. The owner separately deploys Render. Verify live revision, readiness, member and signed staff paths, then test the local Founder Discovery workspace and physical Android discovery with the two authorized Development members.

No P8 durable interactions, P12 verification implementation, or Production activation is included.
