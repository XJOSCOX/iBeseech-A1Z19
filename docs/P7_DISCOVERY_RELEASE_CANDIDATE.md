# P7 discovery Development candidate

**Status:** Backend Version 1, Build 10 is live in hosted Development after the owner's manual Render deployment. Deployment and all 41 migrations are verified. P7 remains In Progress pending the owner's Founder session and physical Android acceptance.

## Candidate artifacts

The exact runtime candidate is `3b9f6688bed0885e10cf2f276028a9cb6fadd174`. The candidate completes the filter catalog after the owner accepted the four targeted corrections within the reviewed source scope at `64f6654cf485107024cc5ca568b6de787a85db51`. The following checksums identify the final migration artifacts.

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

## D092 targeted review and Development preflight

On 2026-12-02 the owner accepted the P7 filter catalog corrections at `3b9f6688bed0885e10cf2f276028a9cb6fadd174` within the independent review's targeted source scope. This was a targeted source review. The acceptance does not establish an exhaustive security audit, independent test execution, independent checksum recomputation, or physical-device validation. The artifact checks and rehearsals below were performed by Codex.

- **Live baseline.** Both Development API origins returned HTTP 200 for version, readiness and member authentication availability. Both reported Version 1, Build 9 at `f84cd1a93e7373d9d1fddb90e341b1d3ef325b84`. A TLS-verified, repeatable-read, read-only snapshot through the dedicated migration login reconciled all 36 finished ledger entries with both immutable Git revisions. All entries had one applied step and zero failed or rolled-back rows. The five pending SQL checksums above matched the candidate Git bytes.
- **Backup and restoration.** Snapshot cutoff was 00:59:16 CST on 2026-12-02. The archive was exported from the same snapshot and encrypted with Windows CurrentUser DPAPI. The ignored backup `.tmp/p7/ibeseech-development-build10-preflight-20261202T065916914Z.dump.dpapi` is 12,889,174 bytes. Its ciphertext SHA-256 is `5e91e7fd3921ac8c3dacfd5423620e4708165bffa2e96ff453d49fad94356864`. Decryption round trip, archive scope, transactional restore in network-isolated PostgreSQL 17, ledger, counts and 21 protected fingerprints all matched. The archive covers the application schema and excludes provider schemas, storage binaries and transient unlogged location records. Detailed per-table fingerprints remain in the ignored local evidence.
- **Rehearsal.** Applied the exact five SQL artifacts in order as `ibeseech_migrator` in the network-isolated copy. The 21 pre-existing table fingerprints still matched, comparing only pre-existing rows in the version history. Onboarding head advanced from revision 3 to 4 with one incomplete assignment and one completed status preserved. The two member accounts, two profiles and answer drafts, 99 onboarding writes, six legal receipts, 13 member sessions, 13 media records and attempts, one staff account and profile, and 20 staff sessions were preserved at the snapshot boundary.
- **Authorization and policy.** Discovery revision 1 validated with 27 filters. The staff runtime retained only the signed application dispatcher and no direct application relation access. The member runtime retained onboarding access with staff dispatcher and component custody access denied. The legacy signed staff registration-mode operation succeeded against the migrated copy. The preflight reran the disposable PostgreSQL discovery regression and the signed Founder and Chromium suite. All 38 browser suite tests passed, including scope, MFA and staff isolation.
- **Build 9 and existing Android compatibility.** Two synthetic sessions in a separate isolated restore let the exact Build 9 owner API code read both existing accounts before and after migration. Drafts and answers, profile privacy, dating preferences, and completion and media summary payloads matched after accounting for the expected configuration revision and new review token. The installed-generation APK artifact matched the previously accepted SHA-256 `9e529e36ef00b481b5450aa9d0f235d46175d1fef66ef98647955631f3cb5af1`. Compatibility evidence covers the existing Android API contract. Physical Android testing against Build 10 remains a rollout acceptance step.
- **D261 testing.** The local discovery fixture passed the authenticated two-account discovery and filter path. The hosted snapshot has two admitted accounts, both with current legal receipts, and one account still needs to complete onboarding. For a hosted positive pair test after rollout authorization, both members must complete onboarding, refresh device location, meet reciprocal preferences and privacy rules, and receive the approved Development photo attestations through the Founder workflow with recent MFA. The Development evidence does not confer a public verification badge.
- **Environment.** The private runtime connection profile matched Render's staged profile and the two-member capacity remained in effect. There is no new environment variable or template change. The existing private Render guard remains on Build 9 during preflight. For the later authorized rollout, set the existing `APPROVED_DEPLOY_SHA` entry to the exact Build 10 candidate before the owner deploys. Preserve the existing TLS certificate, role credentials, member capacity and staff configuration.

Hosted migration execution, Render deployment and physical Android acceptance remain separate. P7 tasks remain In Progress.

## D266 hosted Development database execution

The owner authorized database execution for exact Build 10 runtime `3b9f6688bed0885e10cf2f276028a9cb6fadd174` and D265 preflight record `70f4fdfab43e651d2ca956c714bab8a8a6bba931`. Before writes, both API origins reported Build 9 at `f84cd1a93e7373d9d1fddb90e341b1d3ef325b84`. The read-only hosted migration ledger matched all 36 exact Git checksums and Prisma status listed only the five approved migrations as pending.

- **Fresh recovery point.** At 01:08:59 CST on 2026-12-02, refreshed all 21 protected fingerprints and exported a consistent application-schema backup. Encrypted archive `.tmp/p7/ibeseech-development-build10-preflight-20261202T070859327Z.dump.dpapi` contains 12,889,174 bytes with ciphertext SHA-256 `5348ebb174b3cca76d941419f617a2e3828d2f2e002c40094c66522459f3d948`. Verified the decryption round trip, transactional restore and five-migration rehearsal in isolated PostgreSQL. The backup excludes provider schemas, storage binaries and transient unlogged location records.
- **Execution.** Prisma `migrate deploy` ran through the TLS-verified dedicated migration role from 01:10:52 to 01:10:58 CST. Prisma reported success and all five reviewed migrations applied in order. The migration directory was staged from the exact candidate Git artifacts and its checksums were verified before execution.
- **Postflight.** All 41 ledger checksums matched exact Git artifacts and every row was finished with one applied step. No rows were failed or rolled back. Prisma status exited successfully with zero pending migrations. All 21 protected fingerprints matched the refreshed snapshot, comparing the existing configuration history separately from the added revision. Both member accounts, profiles, saved answers, media, sessions, staff accounts and credential custody were preserved. Onboarding revision 4 retained one completed profile and one incomplete assignment. Discovery revision 1 validated with 27 approved and effective filters. Staff and member runtime isolation passed. A read-only postflight initially referenced the wrong staff function signature. Correcting the query resolved it without rerunning the migrations.
- **Build 9 transition.** The canonical and Render origins still reported the exact Build 9 SHA. Version, readiness and member authentication availability returned HTTP 200. Protected onboarding and media routes returned HTTP 401 without a session. A signed Founder registration-mode request returned `invite_only`. An unsigned identity request returned HTTP 404, and a signed request with an invalid session returned a generic denial without identity fields. Live authenticated member testing remains a physical acceptance step.
- **Private deployment profile.** Updated only `APPROVED_DEPLOY_SHA` to `3b9f6688bed0885e10cf2f276028a9cb6fadd174`. Verified every other setting remained byte-identical, including `LIMIT_USER=2`.

## Hosted Build 10 deployment verification

The owner manually deployed Build 10 on 2026-12-02. At 01:22 CST, both the canonical and Render API origins reported Version 1, Build 10 at `3b9f6688bed0885e10cf2f276028a9cb6fadd174`. Both returned HTTP 200 for `/health/ready` and `/auth/availability`. Protected onboarding, media and Discovery capabilities returned HTTP 401 without a member session.

- All 41 hosted migration checksums matched the exact runtime Git artifacts. Every migration was finished in one step. Prisma status exited successfully with zero pending migrations and the ledger showed zero failed or rolled-back rows. All 21 protected fingerprints matched the D266 snapshot, allowing only the expected new onboarding version in the version history. Both admitted member accounts, their answers and media, and existing staff and credential records were preserved.
- The database reported onboarding revision 4 with one completed and one incomplete account. Discovery revision 1 validated with 27 approved and effective filters, one version and no saved draft. Staff and member runtime isolation passed. The deployed Discovery staff handler, signed dispatcher, member capabilities function and eligibility predicate matched the reviewed SQL bodies.
- A signed staff registration-mode request succeeded and returned `invite_only`. An unsigned Discovery Management request returned HTTP 404. A signed Discovery Management request with an invalid session returned a generic denial without configuration data. After the owner signed in locally, the Founder Overview showed the hosted backend ready, onboarding revision 4, and capacity of 2 used out of 2. The local service checkout was at `b3c2d1ae3dadbc81f651f9a9abe4276dd75993bb`, which predates Discovery Management, so the Discovery route returned 404 in that checkout. The isolated authenticated Founder browser suite passed all 38 tests, including the Discovery Management page. Update the local Founder checkout before the live signed-in Discovery check. The owner stopped the local Founder service during verification.
- Both admitted accounts are active and eligible targets for the Founder-only Development photo evidence workflow. The workflow requires recent MFA, and the hosted check found zero active photo attestations and zero discovery-ready accounts. There is one incomplete profile. The physical test can exercise discovery after both profiles satisfy completion, fresh device location, mutual preferences, privacy and Development evidence.
- The private deployment profile still has `LIMIT_USER=2` and the approved runtime SHA. The Development APK on disk matches SHA-256 `C5DD3629C91C0C47CB6FB063487A4089DA0D4F9E41728FCB1460589FC4E72EFA`.

[Physical Android acceptance checklist](P7_PHYSICAL_ANDROID_ACCEPTANCE.md)

## Manual Render deployment record

1. In **ibeseech-api-dev → Environment**, edit the existing `APPROVED_DEPLOY_SHA` entry to `3b9f6688bed0885e10cf2f276028a9cb6fadd174` and choose **Save only**. Keep the other environment entries and existing TLS secret file in place.
2. In **Manual Deploy → Deploy a specific commit**, select `3b9f6688bed0885e10cf2f276028a9cb6fadd174`. Use the runtime candidate above rather than the documentation commit.
3. After deployment, verify the live version, readiness, member and signed staff routes. Complete the Founder Center and two-account physical Android acceptance checks. P7 remains In Progress.

### Preflight and execution sequence

1. Reconfirm the exact live Build 9 revision and all 36 hosted migration checksums. Capture protected member, staff, media and onboarding configuration counts and fingerprints.
2. Produce a fresh encrypted hosted database backup and verify isolated restoration. Rehearse the exact five migration artifacts on that restored copy with the dedicated migrator. Verify Build 9 and the existing Android APK against the migrated schema.
3. Apply migrations 37–41 in order through the dedicated Prisma workflow and migration role. Verify all 41 ledger checksums, protected data preservation and runtime and staff privilege isolation. Verify that migration 41 advances the restored onboarding head by one revision and that existing assignments and completion status are preserved.
4. Stage only the reviewed Build 10 runtime SHA in the private Render profile. The owner separately deploys Render. Verify live revision, readiness, member and signed staff paths, then test the local Founder Discovery workspace and physical Android discovery with the two authorized Development members.

No P8 durable interactions, P12 verification implementation, or Production activation is included.

## Build 11 presence candidate under D269

- Proposed backend release: Version 1, Build 11.
- Exact runtime SHA: `81ffe8ab2ab0b58cd7e8492bcf7fb7bf5e4a320c`. The APK was built from the tracked Android and legal assets exported from this source tree, separate from uncommitted local edits.
- Development APK: `.tmp/p7-build11-artifacts/app-development-debug.apk`. SHA-256 `8077fbcc9a81f245abd7fbfcad3a448495c2112f7b10df68d7aa2e694779eadb`.
- The local artifact directory contains `migration-checksums.sha256` for all 44 migration artifacts, computed from exact Git bytes at the runtime candidate. Migrations beyond the last verified 41-entry hosted ledger are listed below. Hosted state has not been queried or changed for this candidate.

| Sequence | Migration | SHA-256 |
| --- | --- | --- |
| 42 | `20261202000100_discovery_public_photo_verification` | `c2bbe3ddea5a714fa57bebd349d0817eebfa5bf659e0e103a7aa666f0216a5b5` |
| 43 | `20261202000200_new_profile_sharing_defaults` | `7099320f69452623794785a86614d43e6a3e56a80c877689f8c5b9c08f855acd` |
| 44 | `20261202000300_member_presence` | `cea8a7ca505e441c8f812799738ff912c43756767c26db1eac78cd957b4fb46f` |

### Local validation

- `node --test database/tests/discovery-foundation.test.mjs` passed end to end against disposable PostgreSQL. It verified the migration sequence, dedicated role and runtime isolation, unauthorized heartbeat denial, exact timeout boundaries, foreground and offline projection, two authenticated sessions, opt-in privacy and Gold filtering, and legacy privacy reading and saving. An existing privacy snapshot matched across the additive migrations before exercise of the new controls.
- `npm test --workspace @ibeseech/api` passed with 75 passing and one opt-in password fixture skipped. API and database typechecks passed.
- Founder production build passed. `node --test apps/founder/test/staff.browser.mjs` passed all 39 checks. The first run passed the presence-specific scenario but changed the shared fixture revision before another check expected revision 1. Running the presence scenario after the existing baseline checks resolved the test-order dependency. Chromium verified rejecting incompatible timeouts, saving, publishing and restoring a prior revision.
- `gradlew.bat ktlintCheck :app:lintDevelopmentDebug :app:assembleDevelopmentDebug :app:testDevelopmentDebugUnitTest :app:assembleDevelopmentDebugAndroidTest --offline` passed. The emulator scenario verified foreground/stop/resume, the Online badge, separate privacy switches, and the existing Discover flow. The exact-source export separately rebuilt the APK and passed 111 JVM tests.

### Authorized rollout procedure

1. Obtain independent D092 review for the exact runtime SHA and migration artifacts. Reconfirm the live Build 10 SHA, both API origins, the exact migration ledger, the two-member admission setting, and protected data fingerprints.
2. Create a fresh encrypted backup and verify isolated restoration. Rehearse pending migrations with the dedicated migration role, verify all 44 candidate checksums, and check Build 10 and the prior Android privacy contract against the migrated schema. Preserve both accounts, protected records, media, credentials, and onboarding and discovery configuration history.
3. After separate owner authorization, apply only the verified pending migrations, in order. Verify zero pending or failed entries, protected data and runtime isolation before changing the private deployment approval SHA. The owner retains manual Render deployment. No new environment variable is required.
4. Verify Build 11 readiness and signed staff connectivity after deployment. Exercise both independent opt-ins, the two default expiry windows, foreground stop and resume, sign-out, a two-device session, the Gold/Platinum filter, and publishing and restoring timing values. Use the candidate APK and both authorized Development accounts. Do not activate new markets, subscriptions, verification, or P8.
5. For application rollback, use the existing reviewed manual deployment process and rehearse Build 10 with the additive schema before rollout. Restore policy values through Discovery Management history. Any database restore requires separate authorization and recovery planning.

The candidate is pending independent review, hosted preflight, rollout authorization and physical acceptance. P7 remains In Progress.
