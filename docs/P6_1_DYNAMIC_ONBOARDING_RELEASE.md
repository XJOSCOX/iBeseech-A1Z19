# P6.1 Dynamic Onboarding Management release record

**Completed for the current Development environment under D259.** The final
accepted baseline is Backend Version 1, Build 9, 36 applied migrations and
published onboarding revision 3. The earlier release sections retain their
historical context. [Final acceptance](#final-development-acceptance-under-d259)

## Scope

T000A–E are closed under D254. The owner’s physical Android confirmation applies to the existing restricted Development release. The targeted independent review and Codex validation remain recorded in the [T000 closure report](P6_1_ADMINISTRATION_FOUNDATION_ROLLOUT.md#t000-owner-acceptance-and-closure).

T001–T004 implement the D247 roadmap in dependency order. Existing account identities, sessions, legal receipts, device-derived location, privacy, completion and media remain protected. The candidate retains D221, D225, D243, and the local Administration Center from D248. P7 and any public activation remain outside scope.

## Hosted baseline and candidate

Hosted Development serves Backend Version 1, Build 7 at `862a7e2f5c5ee49adbe7a9cd02f0fe327b6079f0` with 32 applied migrations under D255. The staff website remains local at `http://localhost:3200` with manual startup through `npm run dev:founder`.

The consolidated candidate is Backend Version 1, Build 7 at `862a7e2f5c5ee49adbe7a9cd02f0fe327b6079f0`. It uses the existing hosted API, private staff environment settings and private media storage. No runtime environment key was added. Migration `20261201000700_dynamic_onboarding_configuration` is now applied and the migration ledger is up to date.

## Artifacts

| Artifact | Identifier | SHA-256 |
| --- | --- | --- |
| Applied migration 32 | [`20261201000700_dynamic_onboarding_configuration`](../database/migrations/20261201000700_dynamic_onboarding_configuration/migration.sql) | `290ab7247d01fe3364604f192107f722c10705661bf4f8ece9e237678728c7af` |
| Development APK | `iBeseech-P6.1-Build7-development-debug.apk` in `.tmp/p6.1` | `9e529e36ef00b481b5450aa9d0f235d46175d1fef66ef98647955631f3cb5af1` |

The migration hash is for the exact LF Git content. Both emulator installations reported the same APK hash. The Android package is `com.ibeseech.app.dev`. Android version code and version name both remain `1`. Build 7 identifies the backend candidate.

## Implementation revisions

| Task | Revision | Deliverable |
| --- | --- | --- |
| T000 closure | `84cc7a65264b9ac4787f2fb49387c62fd7d3c0a8` | Owner acceptance, progress and closure records |
| T001 | `57ad5ceb2efbef6ebc358d994a2b3342b259a821` | Published policy, protected staff commands and member enforcement |
| T002 | `fd787957d61b16950985de06c9f0f692f08705d8` | Founder Center configuration, preview, publication and rollback |
| T003 | `275f29b8e02f6bc89c64fe874397447d14c3b848` | Android policy consumption, conditional UI and revision reconciliation |
| T004 | `862a7e2f5c5ee49adbe7a9cd02f0fe327b6079f0` | Integrated validation, upload compatibility and Build 7 runtime candidate |

The effective revision governs supported questions, choices, prompts, text and media limits and dating radius. A publish leaves incomplete profiles on their assigned settings by default. An explicit transition changes their assignment without deleting saved answers or media. Completed profiles keep completion and follow the current settings for future edits. Existing protected location, account, media custody and privacy rules continue to apply on every revision.

## Local validation

- `npm test` passed 111 checks. Four opt-in database checks were skipped by that command. The separate disposable database and Chromium suite exercised protected PostgreSQL, authentication, media and rollback scenarios.
- `npm run lint`, the production Founder Center build and Founder TypeScript checks passed.
- `npm run test:browser --workspace @ibeseech/founder` passed 35 checks with the Android integration enabled. The Chromium flow previewed an invalid setting, saved and reloaded a draft, published, and restored the earlier policy. The signed API and database scenario rejected a concurrent second publication and a stale member write. It checked default cohort retention, explicit transition, an in-flight photo reservation, privacy and retained data. The disposable backup/restore check recovered the configuration head and history along with the audit checkpoint.
- The installed Development APK connected to the isolated local backend over test-only HTTPS. On the same installation it read and rendered the baseline, the explicit transition with a reordered required question and revised media and radius policy, and the rollback revision. Saved profile details, radius and processed media persisted through these changes. The checkout passed the clean and upgrade paths with 32 migrations on disposable PostgreSQL.
- The offline Android suite passed 106 JVM tests, Android Lint, ktlint and both APK builds. All 18 candidate UI instrumentations passed on the other emulator. The runs covered onboarding, dashboard routing after sign-in, foreground location permissions, and the existing media flow.
- The earlier Android journey exposed a focus operation on a worker thread after authentication. Moving UI work onto the main thread corrected it. The integrated test distinguishes a question heading from an answer field with the same label. Both changes were retested.

## D255 rollout verification and hold

The owner supplied the independent D092/D255 review of runtime `862a7e2f5c5ee49adbe7a9cd02f0fe327b6079f0` and migration `20261201000700_dynamic_onboarding_configuration` and authorized continuation on 2026-12-01. Targeted GitHub source inspection covered T001–T004, Administration Center controls, Android revision-aware policy consumption, and publication, rollback, authorization and member revision enforcement in SQL. It confirmed scoped staff authority, recent MFA, Founder-only publication, serialization, optimistic revision checks, configuration validation, audited rollback as a new revision, and both cohort assignment paths. No blocking defect was found in that review. The outcome was acceptance for controlled Development rollout preparation, conditional on the remaining predeployment verification. The targeted review did not include an exhaustive security audit, an independent test rerun or independently recomputed artifact checksums.

- The first D255 attempt held before hosted access while independent review was outstanding. D253 covers the earlier Build 6 candidate and migrations 25–31. [Reviewed Development workflow](DEVELOPMENT_WORKFLOW.md#reviewed-development-deployment-and-phone-testing)
- The exact Git SQL matched the SHA-256 above. Source inspection confirmed that publication and rollback require a live staff session, recent MFA and global publication authority. The handler and configuration tables revoke direct staff runtime access and retain the signed T000 dispatcher. The integrated results above record the earlier local validation.
- A disposable PostgreSQL probe initially waited on an account insert while the migration held the referenced table lock. A bounded rerun using `node --test apps/founder/test/.p61-migration32-bounded.local.mjs` with a temporary fixture passed both checks. The synthetic insert reached a 500 ms lock timeout while the exact Git migration was paused after backfill. After commit the insert succeeded and received revision 1. The transition rehearsal still needs to cover the running Build 6 API and existing Android APK.
- T001–T004 remain open for hosted Administration Center and physical Android validation. Render deployment and non-baseline configuration publication are outside this rollout.

## D255 hosted database execution

- At 17:37:52 CST on 2026-12-01 the read-only preflight matched all 31 migration ledger entries to the exact candidate Git SQL. Prisma 7.10.1 reported migration 32 as the sole pending migration. The initial TLS trust failure was resolved with the existing project CA and certificate verification enabled. The live service reported the exact Build 6 revision before migration.
- The consistent backup cutoff was 17:38:53 CST. The application-schema archive was encrypted with Windows current-user DPAPI and kept in the Git-ignored rollout directory. Ciphertext SHA-256 is `47b82f516e360685a6019cfecbccc87deb7daea580575fb235b67e1b651c84b0` (12,827,942 bytes). Decryption round trip, network-isolated PostgreSQL/PostGIS restore, ledger, protected row fingerprints and exact migration rehearsal passed. The backup excludes provider schemas and transient unlogged location data.
- The disposable PostgreSQL and Chromium suite passed all 35 checks, including execution of the exact Build 6 onboarding API source against migration 32, legacy revision-1 read, replay, dating preferences and profile review. The exact legacy Android source assembled locally and passed 17 focused JVM tests, including its existing transport decoding synthetic Build 6 responses from the migrated schema. The first Android run started before the response fixtures were present. The rerun with the generated fixtures passed. This is local compatibility evidence. The physical-device and hosted Administration Center journeys remain pending.
- The dedicated `ibeseech_migrator` login ran one `prisma migrate deploy` from 17:42:47 to 17:42:51 CST. Only migration 32 was applied. Post-deploy `prisma migrate status` exited 0. All 32 ledger checksums matched Git, with one applied step each and zero failed, rolled-back or pending migrations.
- Postflight preserved all ten protected table fingerprints, excluding the newly added media revision column for like-for-like comparison. The baseline remains revision 1 with one version and zero drafts. One incomplete account is assigned to revision 1 and one account remains completed. Both members and all 13 media records resolve to revision 1. Two profiles, two identity associations, two saved drafts, two dating preference records, 99 onboarding writes, 13 sessions, 13 media attempts, ten processed photos and six legal receipts were preserved. The signed dispatcher remains the only staff-callable routine in the application schema. The staff runtime has no direct onboarding handler or configuration read access, and storage has no client policies.
- After migration, the live version endpoint still reported Backend Version 1, Build 6 at `d9a89b3081669906e55fea6f70c04cd5bb5dcd1f`. Readiness and authentication availability both returned HTTP 200. The member runtime login could resolve the legacy onboarding entry point. Those checks cover public service continuity and database compatibility. Authenticated physical-device and hosted Administration Center testing remains pending. [Version](https://ibeseech-api-dev.onrender.com/version) · [Readiness](https://ibeseech-api-dev.onrender.com/health/ready) · [Authentication availability](https://ibeseech-api-dev.onrender.com/auth/availability)
- Updated only `APPROVED_DEPLOY_SHA` in the Git-ignored `.env.render` after postflight, with a byte-for-byte comparison outside the SHA. No credentials were changed, Render was not deployed, and no non-baseline configuration was published.
- Execution used the D255 private `node .tmp/p6.1/readonly-transition-preflight.mjs`, `rollout-backup.mjs`, `rollout-prisma.mjs status`, `rollout-prisma.mjs deploy` and `postflight.mjs` steps. Compatibility used `node --test apps/founder/test/.d255-build6-compat.local.mjs` in a temporary fixture and offline Gradle `:app:assembleDevelopmentDebug :app:testDevelopmentDebugUnitTest` with the `EntryAuthTransportTest` and `OnboardingEditorTest` filters from the isolated legacy checkout.

## Rollout procedure once the preflight gates pass

1. Reconfirm the live Build 6 revision and exact 31-entry ledger before any write. Capture the existing member, account, provider, session, legal, location, profile and media counts. Take an encrypted database backup and verify restoration in the disposable environment.
2. Use the dedicated migration login and Prisma 7.10.1 to check status, apply the one pending migration from a clean checkout with the exact Git SQL bytes, and verify status again. Validate all 32 ledger checksums and recorded migration steps. Reconcile baseline row counts, revision 1, existing media reservations, effective member assignments and retained completion.
3. Keep Render Auto-Deploy **Off**. After database verification and the Build 6 smoke check, set `APPROVED_DEPLOY_SHA` to the exact candidate in the private profile. The owner performs the separately authorized deployment to `ibeseech-api-dev`. Keep the existing origin, staff credential configuration, `LIMIT_USER`, authentication, location and media settings. Verify readiness and that `/version` reports Version 1, Build 7 and the exact revision.
4. Smoke-test an existing member and the local Founder Center. Start with published revision 1 and verify the Development APK against the hosted API before any non-baseline publication. Publish a revised configuration only under the existing staff authorization and approved cohort scope.
5. Recover a policy by publishing an older compatible revision as a new audited event. Preserve configuration history, member data and media. A failed migration, database restore or compiled backend rollback requires its own approved recovery procedure. Retain Build 6 and the verified backup as the known-good release artifacts, and review renderer and database compatibility together before a binary rollback.

## D255 postdeployment verification

The owner deployed Build 7. On 2026-12-01 both the canonical API and Render service alias returned HTTP 200 for version, readiness and member authentication availability. Both origins reported Backend Version 1, Build 7, Development, at `862a7e2f5c5ee49adbe7a9cd02f0fe327b6079f0`. [Canonical version](https://api-dev.ibeseech.com/version) · [Readiness](https://api-dev.ibeseech.com/health/ready) · [Member authentication availability](https://api-dev.ibeseech.com/auth/availability)

- The read-only hosted ledger check matched all 32 migration entries and SHA-256 checksums to the exact candidate Git artifacts. Each entry completed with one applied step. There are zero pending, failed or rolled-back migrations. Baseline revision 1 remains the only published version with zero drafts.
- All ten protected record fingerprints matched the verified prerollout backup. Both existing members resolve to revision 1, including one assigned incomplete member and one completed member. All 13 existing media records retain the baseline revision. The member runtime retained access to its onboarding database entry point and lacked staff dispatcher access. The public onboarding and media routes each returned HTTP 401 without a member session. Authenticated member use remains part of physical Android validation.
- A signed request using the existing Local Founder server configuration returned HTTP 200 and `invite_only` from the live staff registration-mode operation. The database still has one active Founder. The signed dispatcher remains the staff runtime's sole callable application routine, with no direct onboarding handler or configuration table read access.
- Local HTTP probes found no listener on port 3200. The checked-out `/onboarding` route renders the management workspace for an authorized staff session. Local integration evidence is recorded above. The owner will start the site and verify signed-in access with the hosted backend. No staff sign-in, account change, configuration publication or rollback was performed.
- The final Development APK on disk matched the SHA-256 in the artifacts table. Verification used PowerShell `Invoke-WebRequest` and `Get-FileHash`, and the private `node .tmp/p6.1/live-build7-ledger.mjs` and `node .tmp/p6.1/live-build7-staff.mjs` checks.

T001–T004 remain open pending the owner's Administration Center and physical Android validation.

## D256 Founder workspace idle lock

The owner confirmed the whole Administration Center scope. Routine authorized
work remains available during activity. A staff workspace locks after five idle
minutes and requires the existing private sign-in with MFA. The existing
15-minute inactivity expiration, eight-hour maximum and fresh-MFA requirement
for sensitive actions remain in force. Audit change details and staff
registration application contacts still require recent authentication.

The new candidate is Backend Version 1, Build 8 with migration
`20261201000800_staff_workspace_idle_lock`. The migration updates the signed
staff dispatcher and affected operation guards without changing member records,
staff credentials, session records, or published onboarding configuration.
Migration SHA-256 is
`0e4ec65f48f525567e33255d199723ab0769106cc62004c8f23d6cbc06a6f420`.
Hosted Development remains on Build 7 with 32 applied migrations. Build 8 and
migration 33 require separate independent review and hosted authorization.

Local Founder and API builds passed. All 36 Chromium and database checks
passed with migration 33, including clean application and upgrade, scoped staff
access, signed-request replay protection, continued workspace navigation and
draft saving after MFA aged past five minutes, rejection of publication with
stale MFA, idle locking before and after reload, and sign-in to recover the
saved draft. Five targeted API checks passed. Workspace lint passed with the
pre-existing untracked migration scratch file excluded. Formatting and Git
whitespace checks passed.

## D257 In-session MFA renewal

The owner requested renewal of expired recent MFA during active work. The
Administration Center accepts a fresh authenticator code in place. The signed
backend checks the existing session and workspace lock, applies the shared
staff factor rate limit, rejects reused codes, and audits success. Renewal
does not extend the session's absolute lifetime or change its role, scope,
password, or factor enrollment.

The Build 8 candidate adds migration
`20261201000900_staff_mfa_renewal` after migration 33. Its SHA-256 is
`a1ab5a923e1be0aaf9f9471b577d5d6502bb8bda34379d7d17a3e5fec78b0378`.
The local Founder Center enables the option only when the backend and database
both support it. The migrations and backend deployment still require
independent review and separate hosted authorization.

The Founder and API builds, all 37 local browser and database tests, and
seven targeted API tests passed. The renewal test verified an in-place
authenticator check, preservation of an unsaved edit, the original session
expiry, rejection of a reused code, and the separate inactivity lock. The
staff transport test confirmed that unsigned renewal requests are denied.

## Staff directory identity

The Staff directory and its account detail show the staff profile name and
email and the latest authenticated staff session time when available. All
three fields require recent MFA. The database applies the existing directory
scope and permits identity projection for the Founder, the account holder,
and administrators with delegated role-management authority over the
subordinate account. Existing Member projections remain subject to the
member data controls.

Build 8 adds migration `20261201001000_staff_directory_identity` (35),
after migrations 33 and 34. Its SHA-256 is
`92125d70cf94b6535dabc87c3fb7c8c625c25ef2582862ca9baa847220464c33`.
A dedicated signed command uses the existing database dispatcher. Profile
contact is decrypted on the staff server and its encrypted payload is omitted
from the response. The pre-upgrade staff command retains its original response.
The migration adds no direct runtime privileges and performs no data backfill.
Existing staff sign-in timestamps come from retained authorization contexts.

The hosted release remains Build 7 with 32 migrations. Build 8 and pending
migrations 33–35 require independent review and separate hosted authorization.

Local validation used `npm run build:api`, the Founder production build and
`npm run test:browser --workspace @ibeseech/founder`. All 37 PostgreSQL and
Chromium checks passed, including clean and upgrade migration application,
runtime privilege isolation, scoped identity and stale MFA, and navigation
through the revised screens at desktop and 320 px. The four Founder unit
checks and two staff transport checks passed via `node --test`. Focused lint,
formatting and Git whitespace checks passed.

## Build 8 targeted review handoff

The candidate for independent review is Backend Version 1, Build 8 at
`3bf89e171a5cfce1cec0a4ba7f24678c166207cd`. It includes the Founder Center
presentation changes. The runtime API and database operations match the
implementation at `9d8db8b6c53d5d3ed366a5a6083aeba69cabcadf`.

On 2026-12-01, `/version` reported Development Build 7 at
`862a7e2f5c5ee49adbe7a9cd02f0fe327b6079f0` and readiness returned HTTP 200.
A TLS-verified, read-only Development transaction matched all 32 applied
migration names and checksums to that Git revision and found each migration
finished with one applied step and no rollbacks. The staff database role
could execute only the signed dispatcher in the application schema. The
member runtime had no execute privilege on that dispatcher.

| Order | Migration | Exact Git SHA-256 |
| --- | --- | --- |
| 33 | `20261201000800_staff_workspace_idle_lock` | `0e4ec65f48f525567e33255d199723ab0769106cc62004c8f23d6cbc06a6f420` |
| 34 | `20261201000900_staff_mfa_renewal` | `a1ab5a923e1be0aaf9f9471b577d5d6502bb8bda34379d7d17a3e5fec78b0378` |
| 35 | `20261201001000_staff_directory_identity` | `92125d70cf94b6535dabc87c3fb7c8c625c25ef2582862ca9baa847220464c33` |

Codex reviewed the candidate source against the approved workspace idle lock,
MFA renewal, and staff profile scope. Review focused on these paths.

- Migration 33 checks the live workspace lock before activity is recorded.
  Sensitive operations retain their recent-MFA checks. Sign-out remains
  callable after the workspace locks.
- Migration 34 adds a nullable renewal timestamp and checks an unlocked
  session, a fresh unused authenticator step, and the existing rate limit.
  Renewal preserves absolute expiry and initial sign-in time, and records
  its audit entry in the transaction.
- Migration 35 adds a separate signed command for staff directory identity.
  The legacy admin response never contains encrypted contact data. The new
  projection checks recent MFA and existing staff scope, then the server
  decrypts contact data and strips the encrypted payload from its response.
  The new database helpers are unavailable to direct runtime execution.

No blocker was found in that targeted source review. The final Founder build,
four Founder unit checks, 37 PostgreSQL and Chromium checks, and two staff
transport tests passed locally. All three pending checksums were recomputed
from Git and matched the current file bytes. This is implementation-side
evidence. The owner subsequently authorized the hosted Development migration
rollout for this candidate. The independent review outcome is recorded below.

Before hosted writes, refresh and verify the encrypted Development backup
and restore it to the disposable fixture. Rehearse migrations 33–35 against
that restored ledger with exact Git SQL bytes, including an existing Build 7
staff session and a member smoke check against the migrated schema. Verify
all 35 ledger entries and protected record continuity after the authorized
apply. Build 8's directory command depends on migration 35. Keep Render
Auto-Deploy off and set the approved SHA only after database verification.
Hosted schema, configuration and Render settings were untouched during this
review.

### Authorized backup and isolated rehearsal

On 2026-12-01 at 7:26:35 p.m. CST, the TLS-verified Development snapshot
confirmed the dedicated runtime and migration boundaries and all 32 applied
ledger checksums. The 12,873,910-byte application-schema backup was encrypted
with Windows current-user DPAPI and retained in the ignored rollout directory.
Its ciphertext SHA-256 is
`0e0365af4c064d917d561dfa93caa38dc6af6d84e63c36b6085396af7445f0a7`.
The backup excludes provider schemas and transient unlogged device location data.

The encryption round trip and restore to disposable, network-isolated
PostgreSQL/PostGIS passed. Restored ledger entries, aggregate counts and
protected row fingerprints matched the snapshot. The three exact Git migration
files rehearsed successfully using the dedicated migration role in the
restore. Member, staff and onboarding configuration fingerprints matched
after rehearsal, with the new nullable MFA-renewal field excluded from
comparison and verified empty. The existing signed staff-mode command
succeeded. The staff runtime retained access only to the signed dispatcher,
and member runtime separation and its existing onboarding entry point
remained valid. This database check did not use an authenticated physical
device or a signed-in Founder browser against the migrated fixture.

No hosted migration, deployment profile change, or Render action occurred.
Before applying the migration, record the independent review outcome for the
exact candidate and recheck the live ledger and backup freshness.

The final read-only Prisma 7.10.1 preflight on 2026-12-01 verified all 35
locally pinned migration files from the exact candidate and connected with
verified TLS to the hosted `ibeseech` schema using the dedicated migration
profile. `prisma migrate status` reported precisely migrations 33–35 pending,
with its expected pending-status exit code and no Prisma errors. The owner
reconfirmed rollout approval.

## D092 independent Build 8 review

The owner supplied the independent review outcome and authorized continuation
for Backend Version 1, Build 8 at
`3bf89e171a5cfce1cec0a4ba7f24678c166207cd`. The review included targeted
GitHub source inspection of the Founder Center changes and migrations 33–35.
It covered workspace inactivity locking, recent MFA enforcement, in-session
MFA renewal, authenticator replay protection, renewal auditing, scoped
staff identity projection, and signed database dispatcher protections.
The reviewer found no blocking defect in that scope and conditionally
accepted the candidate for controlled Development rollout.

The review was targeted source inspection. Tests and artifact checksums
were outside the independent verification. Codex's local tests and exact
Git checksum verification are recorded separately above.

## Build 8 hosted database rollout

On 2026-12-01, the live Development API reported Backend Version 1, Build 7 at
`862a7e2f5c5ee49adbe7a9cd02f0fe327b6079f0` before and after the database
rollout. Readiness and public member authentication availability returned
HTTP 200 before and after. The legacy signed Founder registration-mode probe
returned HTTP 200 and `invite_only` both times. After rollout the protected
onboarding and media routes returned HTTP 401 without a member session.
Authenticated browser and physical Android validation remain open.

The fresh read-only snapshot cutoff was 7:37:35 p.m. CST. All 32 existing ledger
entries matched exact Git SHA-256 checksums. The private 12,873,910-byte DPAPI
archive has ciphertext SHA-256
`88501d530a3c20a3bb744b646a93c29af6ad145c701bcf8e5b3ed71b89b778b6`.
The encryption round trip, network-isolated restore, ledger and protected
fingerprints, and rehearsal of all three pinned migrations passed.

Prisma 7.10.1 ran `migrate status`, `migrate deploy`, and `migrate status`
against the TLS-verified `ibeseech` schema through the dedicated
`ibeseech_migrator` login. Deployment finished at 7:39:28 p.m. CST. All three
reviewed migrations applied in order. Final Prisma status exited successfully
with zero pending migrations. All 35 ledger names and checksums matched the
exact Git inventory. Each entry finished in one recorded step, with zero
failed or rolled-back entries.

All 21 protected member, staff, and onboarding configuration table
fingerprints matched the refreshed snapshot. The new MFA renewal column was
empty and excluded from the existing-record comparison. Published onboarding
revision 1 remained current. The staff runtime could execute only the signed
dispatcher and held zero direct application relation privileges. The member
runtime retained its onboarding entry point and lacked access to the staff
dispatcher. Both runtimes lacked direct access to the new directory and MFA
renewal helpers.

Only `APPROVED_DEPLOY_SHA` in the private `.env.render` was changed, to
`3bf89e171a5cfce1cec0a4ba7f24678c166207cd`. A byte comparison verified the
rest of that profile. Render settings and deployment remain with the owner.
Keep Auto-Deploy Off. Update that one environment variable using **Save only**,
then use **Manual Deploy → Deploy a specific commit** with the exact SHA above.
After deployment, verify Build 8 and the exact revision on `/version` and
confirm readiness at `/health/ready`. P6.1 remains open for signed-in hosted
Founder Center and physical Android validation. P7 has not started.

## Build 8 postdeployment verification

The owner performed the manual Render deployment. On 2026-12-01, the
canonical Development API reported Backend Version 1, Build 8 at the reviewed
revision `3bf89e171a5cfce1cec0a4ba7f24678c166207cd`.

- Readiness and member authentication availability returned HTTP 200. Protected
  onboarding and media requests without a member session returned HTTP 401.
- The signed Founder API probe succeeded with HTTP 200 and the existing
  `invite_only` registration mode.
- A TLS-verified, read-only database check matched all 35 migration names and
  SHA-256 checksums to the deployed Git revision. Each migration finished with
  one applied step, and none were pending, failed or rolled back. Onboarding
  revision 1 remained current. Only the signed dispatcher was executable by
  the staff runtime. The member runtime could not execute it, and the
  directory helper remained private.

The local Founder Center loopback probe could not connect on port 3200.
Owner-started Founder Center operation remains under D248. These checks
verified API and schema continuity. P6.1 remains open for an authenticated
Founder Center browser check and physical Android validation.

### Focused hosted staff verification

A subsequent read-only check confirmed the same Build 8 revision, successful
readiness and member authentication availability, and all 35 exact migration
checksums with zero pending, failed, or rolled-back entries. All nine
deployed routines for the reviewed staff controls matched the exact Git SQL
bodies and their security attributes. The staff runtime still could execute
only the signed dispatcher, had no direct application table privileges, and
could not invoke the directory or MFA helpers directly. The member runtime
retained its onboarding entry point and could not invoke the staff dispatcher.

The live staff API accepted the configured signed Founder request and
rejected an unsigned request. A synthetic invalid session returned the
generic denial for session status, MFA renewal, and staff directory list and
detail. Hosted Development already contained
a successful renewal timestamp and a verified MFA-renewal audit event.
Codex observed those records without using any real staff credentials or
sessions. The five-minute idle lock, in-place renewal and authenticator
replay rejection, and recent-MFA and scoped identity projection passed
the authenticated synthetic Chromium/PostgreSQL suite locally. The final
Founder production build and all 37 checks passed on the repeat run.

Seventeen of the 21 protected fingerprints still matched the migration
snapshot, including member profiles and media, staff accounts and profiles,
grants, invitations, and onboarding configuration. The four changed
fingerprints were in staff authentication contexts, the staff audit log,
staff sessions, and staff credentials. Staff sign-in and renewal activity
was observed after migration. All 21 fingerprints matched immediately after
the migration. Published onboarding revision 1 remained current.

P6.1 remains open pending the owner's signed-in Founder Center and physical
Android validation. P7 has not started.

## D258 Founder member identity

The owner approved profile name, verified email and the latest recorded
member sign-in inside individual records for a recently authenticated Founder.
The signed database dispatcher checks the live workspace, Founder role,
existing member conflict scope, and recent MFA before returning any data.
An authorized view writes a `member.identity.view` audit event in the same
transaction without including identity field values.

Profile name comes from the saved onboarding first name. Last sign-in is the
latest creation time among existing member sessions in the same environment.
For email, the backend uses the linked provider subject and the configured
Supabase Auth issuer. It reads the verified address from the existing
server-side provider integration. Provider subjects, keys and full provider
responses stay off the browser. An account without a verified address or an
available provider lookup still shows other available fields. This adds no
provider database grants, email backfill, new credential or environment
variable. The list and delegated member projection remain under P5 scope.

Backend Version 1, Build 9 introduces migration
`20261201001100_founder_member_identity` (36). The migration leaves existing
data and callable runtime grants intact. Its SHA-256 is
`12c90c1b8da1ada9b4105e5282a6a8148eea0c7d341cfb3231f0376b36044692`.
Build 8 was the hosted baseline when Build 9 was prepared. See the
independent review and rollout preflight below.

The API and Founder production builds passed. The 18 targeted API tests and
all 38 local PostgreSQL and Chromium tests passed. Coverage included verified
provider subject binding, delegated and conflicted staff denial, the exact
identity response and value-free audit event, the standard member projection,
and the expired-MFA prompt in the authenticated browser. Focused ESLint,
Prettier and Git whitespace checks passed.


### D092 independent Build 9 review

On 2026-12-01 the owner supplied the independent D092 review of Backend
Version 1, Build 9 at `f84cd1a93e7373d9d1fddb90e341b1d3ef325b84` and migration
`20261201001100_founder_member_identity`. Targeted GitHub source inspection
covered the migration, signed staff dispatcher, staff gateway, Supabase
verified email lookup, and Founder Center member identity interface.

The review confirmed Founder-only authorization, recent MFA, active session
enforcement, member scope checks, audited identity access, provider identity
matching, authorization revalidation after the provider lookup, and direct
database runtime access restrictions. No blocking defect was identified
within that scope. The outcome was conditional acceptance for controlled
Development rollout.

The review was targeted source inspection. It was not an exhaustive security
audit. The reviewer did not independently rerun tests or recompute artifact
checksums. The owner authorized preflight and isolated rehearsal. Hosted
migration execution and Render deployment require separate authorization.

### Build 9 hosted rollout preflight

At 8:49:57 p.m. CST on 2026-12-01, the dedicated migration login took a
repeatable-read, read-only snapshot of hosted Development using the
configured Supabase CA and full TLS verification. The first connection
lacked the process-scoped CA and stopped before database reads. The retry
used the existing CA. The private member runtime profile matched the Render
profile, retained the registration ceiling of two, and denied access to
sealed provider session custody.

- **Hosted baseline.** The canonical API and Render alias both reported
  Backend Version 1, Build 8 at
  `3bf89e171a5cfce1cec0a4ba7f24678c166207cd`. Version, readiness and member
  authentication availability returned HTTP 200. Unauthenticated onboarding
  and media requests returned HTTP 401. All 35 hosted ledger entries matched
  the SHA-256 of the exact Git migration artifacts in both the Build 8 and
  Build 9 revisions. Each was finished in one step with no failures or
  rollbacks. Migration 36 was the only pending migration.
- **Encrypted backup and restore.** The scoped PostgreSQL archive was streamed
  into memory and saved with Windows CurrentUser DPAPI encryption at
  `.tmp/p6.1/ibeseech-development-build9-preflight-20261202T024957519Z.dump.dpapi`.
  Ciphertext is 12,885,046 bytes with SHA-256
  `270454c5e6958adfcc975f5c65f866f1216274156edbe5bb63dc19dd45447a31`.
  The decrypt comparison, archive scope check and transactional restore
  passed. The disposable restore used a PostgreSQL 17 fixture with no network
  and memory-backed storage. The restored ledger, aggregate counts and
  protected fingerprints matched the snapshot. The fixture was removed.
  The app-schema archive excludes provider-managed schemas, storage object
  binaries and unlogged transient location records.
- **Migration rehearsal and preservation.** The exact Git SQL for
  `20261201001100_founder_member_identity` was applied as the dedicated
  migrator in the restored fixture. Codex recomputed its SHA-256 and confirmed
  `12c90c1b8da1ada9b4105e5282a6a8148eea0c7d341cfb3231f0376b36044692`.
  All 21 protected table fingerprints and durable counts matched after
  rehearsal, including account and session custody, provider associations,
  legal receipts, onboarding answers, dating preferences, media records,
  staff accounts, authentication contexts, credentials, grants and audits.
  Published onboarding revision 1 remained current.
- **Build 8 compatibility and privilege isolation.** A legacy signed Build 8
  staff registration-mode command returned success against the migrated
  fixture. Exact Git comparison found only the new identity session-gate entry
  and dispatch case in the Build 9 replacement dispatcher. The staff runtime
  had zero direct application relation privileges and could execute only
  the signed dispatcher on both the hosted baseline and migrated fixture.
  The member runtime retained its onboarding entry point, with staff dispatcher
  execution denied. The new identity helper denied direct execute to both
  runtimes and PUBLIC. The targeted runtime-authentication test command
  `node --test apps/api/tests/runtime-authentication.test.mjs` passed all
  11 tests, including provider-bound verified email lookup.

Preflight is ready for a separately authorized database rollout. Before
executing, reconfirm the deployed Build 8 SHA, the expected ledger and backup
freshness. Use the dedicated migration profile and the exact Build 9 Git
artifacts for Prisma status, deployment of migration 36 only, and final
status and verification of all 36 checksums. Recheck the protected data and
Build 8 compatibility before preparing the later Render deployment. No hosted
migration was applied, the private deployment approval SHA was not changed,
and no Render change or deployment was made. P6.1 remains open for signed-in
Founder Center and physical Android validation. P7 has not started.

### Build 9 hosted database execution

On 2026-12-01 the owner authorized migration 36 in hosted Development for
the exact Build 9 candidate `f84cd1a93e7373d9d1fddb90e341b1d3ef325b84`.
Render deployment remains with the owner. The preflight backup ciphertext
checksum was reconfirmed, and the immediate baseline query matched all 35
applied checksums and all 21 protected fingerprints from that snapshot.

Prisma 7.10.1 ran status, deploy and final status against the TLS-verified
`ibeseech` schema through the dedicated `ibeseech_migrator` login. The migration
directory, lock file and Prisma schema were pinned from the approved Git
commit. Initial status found only `20261201001100_founder_member_identity`.
It applied at 8:55:56 p.m. CST. The exact artifact SHA-256 was
`12c90c1b8da1ada9b4105e5282a6a8148eea0c7d341cfb3231f0376b36044692`.

- Final Prisma status exited successfully with zero pending migrations. All
  36 names and checksums matched the exact Git inventory, with one finished
  step per entry and zero failed or rolled-back entries.
- All 21 protected table fingerprints matched the backup snapshot immediately
  after deployment. Published onboarding revision 1 remained current.
- The installed dispatcher and identity helper matched the reviewed Git SQL
  bodies and the expected owner and security attributes. The staff runtime
  had zero direct application relation privileges and could execute only the
  signed dispatcher. The member runtime retained its onboarding entry point.
  The staff dispatcher remained inaccessible to the member runtime, and the
  new identity helper remained inaccessible to both runtime roles and PUBLIC.
- Both live origins still reported Build 8 at
  `3bf89e171a5cfce1cec0a4ba7f24678c166207cd`. Readiness and member
  authentication availability returned HTTP 200. Unauthenticated onboarding
  and media routes returned HTTP 401. The configured signed Founder
  registration-mode probe returned HTTP 200 and `invite_only`. Signed-in
  validation of the new identity panel follows the Build 9 deployment.

Only `APPROVED_DEPLOY_SHA` in the ignored private `.env.render` was changed,
to `f84cd1a93e7373d9d1fddb90e341b1d3ef325b84`. A byte comparison verified
the rest of the profile. No Render settings or deployment were changed.

For the owner's manual deployment, keep Auto-Deploy Off. Set
`APPROVED_DEPLOY_SHA` to the approved candidate in the existing Render service
and choose **Save only**. Then use **Manual Deploy** and **Deploy a specific
commit** for that exact SHA. Verify Build 9 on `/version` and readiness on
`/health/ready`. P6.1 remains open for signed-in Founder Center and physical
Android validation. P7 has not started.

### Build 9 hosted deployment verification

The owner deployed Build 9 to Render on 2026-12-01. At 9:07 p.m. CST, both the
canonical Development API and Render alias reported Backend Version 1, Build 9
at the approved revision `f84cd1a93e7373d9d1fddb90e341b1d3ef325b84`.
Readiness and member authentication availability returned HTTP 200.
Protected onboarding and media returned HTTP 401 without a member session.
A signed Founder registration-mode request returned HTTP 200 and
`invite_only`. The identity endpoint returned HTTP 404 without a client
signature. With a valid client signature and a synthetic invalid staff
session, it returned the generic denial with no identity fields.
[Version](https://api-dev.ibeseech.com/version) · [Readiness](https://api-dev.ibeseech.com/health/ready) · [Member authentication availability](https://api-dev.ibeseech.com/auth/availability)

- A TLS-verified read-only query matched all 36 hosted migration entries
  against the exact Git artifact inventory, with one finished step per entry
  and zero pending, failed or rolled-back migrations. The D258 helper and
  dispatcher bodies and security attributes matched the reviewed artifact.
  The staff runtime could execute only the signed dispatcher and had zero
  direct application relation privileges. The member runtime retained its
  onboarding entry point and could not execute the staff dispatcher. Direct
  identity helper execution remained denied to both runtimes and PUBLIC.
- Seventeen of 21 protected fingerprints still matched the pre-migration
  snapshot, including member accounts and sessions, profiles, media records,
  staff accounts and profiles, and onboarding configuration. The four
  differences were confined to staff authorization contexts, audit history,
  sessions and credentials. All 21 matched immediately after migration.
  Published onboarding revision 1 remained current.
- The owner confirmed that profile name, verified email and last sign-in
  populated in a signed-in Founder record view against the live backend.
  The hosted audit chain verified successfully and contained two allowed
  `member.identity.view` events attributed to the Founder. Both had empty
  before and after state payloads. Evidence uses aggregate audit metadata
  and does not record member identity values.
- The 38 local Chromium and PostgreSQL checks and 11 targeted API
  runtime-authentication tests passed. Synthetic coverage verified
  non-Founder and conflict denial, stale-MFA recovery, the positive Founder
  identity response, provider-bound verified email retrieval and value-free
  audit. No hosted accounts or role assignments were created for testing.

P6.1 remains open for the owner's final Founder Center and physical Android
validation. The owner suggested showing name and verified email in the list
and adding name search. D258 currently authorizes identity display within
individual records. The proposed list and search scope awaits an explicit
policy decision. P7 has not started.


## Final Development acceptance under D259

On 2026-12-01 the owner expressly accepted P6.1 for the current Development
environment and authorized closure of T001 through T004 and the associated
Founder Center improvements. T000A through T000E retain their D254 acceptance.

| Acceptance check | Evidence and result |
| --- | --- |
| Updated Android APK works | Owner confirmed on physical Android. The documented Development APK on disk matched SHA-256 `9e529e36ef00b481b5450aa9d0f235d46175d1fef66ef98647955631f3cb5af1`. The package was previously verified as `com.ibeseech.app.dev` with version code and name 1. The owner did not supply a fresh hash from the physical installation. |
| Existing profile answers and media are preserved | Owner confirmed. Hosted fingerprints for member profiles, onboarding drafts and writes, dating preferences, and media records and attempts still matched the migration 36 preflight snapshot. |
| Administration Center works | Owner confirmed the signed-in workflow and the D258 identity panel. The accepted work includes configuration management, empty draft handling, navigation and page refinements, staff session and identity controls, and the D258 Founder-only record view. |
| Draft saving and preview work | Owner confirmed. The earlier local browser flow verified empty state, validation, generation conflicts, draft save and reload, and applicability preview. |
| A publication reaches the installed APK | Owner confirmed a policy change appeared without reinstalling. Hosted revision 2 was published with retention of existing incomplete cohorts. Revision 3 was published with an explicit incomplete-cohort transition. |
| Rollback works on the installed APK | Owner confirmed this check in a local or other test environment. The earlier isolated PostgreSQL, API and installed Android scenario independently exercised rollback as a new revision on the same APK. Hosted Development contains no restore publication in its current history. |
| Existing member data survives rollback | Owner confirmed in the rollback test. The isolated integrated scenario retained the member's saved answers, processed media and dating preferences. |

### Hosted closure baseline

A read-only check at 9:31 p.m. CST on 2026-12-01 confirmed that the canonical
and Render origins served Version 1, Build 9 at
`f84cd1a93e7373d9d1fddb90e341b1d3ef325b84`. Both returned HTTP 200 for version,
readiness and member authentication availability. All 36 hosted migration
names and SHA-256 checksums matched the exact Git inventory. Each completed
one applied step, with zero pending, failed or rolled-back database migrations.
The D258 routines and runtime privileges still matched the reviewed boundary.

The hosted configuration head is revision **3** with no saved draft. Revision
3 has predecessor 2, no restore source, and the explicit incomplete transition
flag. The remaining incomplete cohort is assigned to revision 3. Religion
remains required under the published configuration. This check did not publish,
restore, reset or change member records.

Fourteen protected table fingerprints still matched the migration 36 snapshot.
Changes were limited to member sessions, staff authorization contexts, staff
sessions and credentials, audit history, onboarding configuration versions
and assignments. These are the evolving authentication, audit and configuration
records. Member account, profile, answer, preference, media, provider identity,
legal receipt and staff account fingerprints matched. The audit chain remained
valid and D258 events contained no identity values.

The Founder Center remains a manual-start loopback web application at
`http://localhost:3200` under D248. Its server continues to use the existing
signed hosted staff API. No new migration, Render deployment, hosted service,
market activation or public access is part of closure.

### Review and disposition

D092 targeted reviews covered the exact Build 7 and migration 32 configuration
changes under D255, Build 8 staff controls and migrations 33 through 35, and
Build 9 D258 member identity access and migration 36. Those reviews accepted
the documented controlled Development rollout scope subject to its checks.
They were targeted source reviews. They did not establish an exhaustive
security audit or independent reruns or independently recomputed checksums.
Codex's tests, artifact checks, restore rehearsals and hosted verification
are recorded separately in this release history. Later frontend refinements
retain their local browser evidence and the owner's workspace acceptance
without extending the earlier independent source review claims.

T001 through T004 are Completed. Acceptance is limited to the current
Development environment. The accepted scope does not include P7
implementation or hosted activation. Production and qualified audit
requirements remain separate.
