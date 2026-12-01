# P6.1 Dynamic Onboarding Management release record

## Scope

T000A–E are closed under D254. The owner’s physical Android confirmation applies to the existing restricted Development release. The targeted independent review and Codex validation remain recorded in the [T000 closure report](P6_1_ADMINISTRATION_FOUNDATION_ROLLOUT.md#t000-owner-acceptance-and-closure).

T001–T004 implement the D247 roadmap in dependency order. Existing account identities, sessions, legal receipts, device-derived location, privacy, completion and media remain protected. The candidate retains D221, D225, D243, and the local Administration Center from D248. P7 and any public activation remain outside scope.

## Hosted baseline and candidate

Hosted Development remains Backend Version 1, Build 6 at `d9a89b3081669906e55fea6f70c04cd5bb5dcd1f` with 31 applied migrations. Render, Supabase, staff settings and the owner’s Founder account remain as accepted under D254. The staff website remains at `http://localhost:3200` with manual startup through `npm run dev:founder`.

The consolidated candidate is Backend Version 1, Build 7 at `862a7e2f5c5ee49adbe7a9cd02f0fe327b6079f0`. It uses the existing hosted API, private staff environment settings and private media storage. No runtime environment key was added. There is one pending migration, `20261201000700_dynamic_onboarding_configuration`.

## Artifacts

| Artifact | Identifier | SHA-256 |
| --- | --- | --- |
| Pending migration 32 | [`20261201000700_dynamic_onboarding_configuration`](../database/migrations/20261201000700_dynamic_onboarding_configuration/migration.sql) | `290ab7247d01fe3364604f192107f722c10705661bf4f8ece9e237678728c7af` |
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

- The owner conditionally authorized the database-only rollout on 2026-12-01. Independent repository-level review of the exact Build 7 candidate and migration 32 remains unrecorded. D097 requires reviewed migration artifacts for hosted Development. D253 covers the Build 6 candidate and migrations 25–31. [Reviewed Development workflow](DEVELOPMENT_WORKFLOW.md#reviewed-development-deployment-and-phone-testing)
- The exact Git SQL matched the SHA-256 above. Source inspection confirmed that publication and rollback require a live staff session, recent MFA and global publication authority. The handler and configuration tables revoke direct staff runtime access and retain the signed T000 dispatcher. The integrated results above record the earlier local validation.
- A disposable PostgreSQL probe initially waited on an account insert while the migration held the referenced table lock. A bounded rerun using `node --test apps/founder/test/.p61-migration32-bounded.local.mjs` with a temporary fixture passed both checks. The synthetic insert reached a 500 ms lock timeout while the exact Git migration was paused after backfill. After commit the insert succeeded and received revision 1. The transition rehearsal still needs to cover the running Build 6 API and existing Android APK.
- The review hold stopped the procedure before hosted access. A fresh live revision and ledger check, protected counts, encrypted backup and verified restoration, rehearsal against the restore and post-migration checks remain outstanding. Migration 32, publication, Render, credentials and `.env.render` were untouched. T001–T004 remain open.

## Rollout procedure once the preflight gates pass

1. Reconfirm the live Build 6 revision and exact 31-entry ledger before any write. Capture the existing member, account, provider, session, legal, location, profile and media counts. Take an encrypted database backup and verify restoration in the disposable environment.
2. Use the dedicated migration login and Prisma 7.10.1 to check status, apply the one pending migration from a clean checkout with the exact Git SQL bytes, and verify status again. Validate all 32 ledger checksums and recorded migration steps. Reconcile baseline row counts, revision 1, existing media reservations, effective member assignments and retained completion.
3. Keep Render Auto-Deploy **Off**. After database verification and the Build 6 smoke check, set `APPROVED_DEPLOY_SHA` to the exact candidate in the private profile. The owner performs the separately authorized deployment to `ibeseech-api-dev`. Keep the existing origin, staff credential configuration, `LIMIT_USER`, authentication, location and media settings. Verify readiness and that `/version` reports Version 1, Build 7 and the exact revision.
4. Smoke-test an existing member and the local Founder Center. Start with published revision 1 and verify the Development APK against the hosted API before any non-baseline publication. Publish a revised configuration only under the existing staff authorization and approved cohort scope.
5. Recover a policy by publishing an older compatible revision as a new audited event. Preserve configuration history, member data and media. A failed migration, database restore or compiled backend rollback requires its own approved recovery procedure. Retain Build 6 and the verified backup as the known-good release artifacts, and review renderer and database compatibility together before a binary rollback.

Hosted migration and Render deployment remain deferred. Independent source review and owner acceptance are pending for T001–T004.
