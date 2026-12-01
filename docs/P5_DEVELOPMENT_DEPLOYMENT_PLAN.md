# P5 Development deployment plan

D209 authorizes preparation and local rehearsal. The known hosted member API revision remains `c3ccea1637f8c7f49af286c33fd72e1c55a823a9`, as recorded in the P4 handoff. The exact locally tested member-facing candidate is `c4ce501e0863cddbd91307412ffe9e222844e141`. No hosted operations were performed in this group. [P4 evidence](P4_FINAL_ACCEPTANCE_EVIDENCE.md)

## Plan and compatibility

Use one member API rollout with the existing P4 schema and keep Founder Center local. The member API uses the existing P4 account, legal, admission and session contracts. Local API regression passed on the P4 schema with the current client generation and configurable deadlines. This rollout has no dependency on the staff executor, private gateway settings or P5 tables. The existing Development Android APK can still use those routes. T005 Android retains the same HTTPS origin and session contract, adding a readiness check and safer recovery. The owner builds and installs their Android Studio APK independently.

### 1. Preflight after exact deployment authorization

- Confirm the Render service, live revision and previous deploy settings, Auto-Deploy Off, the restricted Development environment and the canonical HTTPS origin. Verify the database project, verified TLS, dedicated runtime role, owner-confirmed two-account capacity and the three P4 ledger entries. Stop on unexpected migrations, authorization changes or data drift. Preserve the current provider and admission policy, required legal references, signing and custody keys, and disabled deferred methods.
- Check the runtime connection and configuration without disclosing values. Keep the existing restricted Development rate limit, HTTP protections and password gates. Keep `ADMIN_GATEWAY_ENABLED=false`. Keep the private gateway path, staff key and staff executor connection outside Render. The dedicated migration connection stays with the maintenance operator.
- Use the six existing `AUTH_PROVIDER_*_TIMEOUT_MS` settings in the Render template. The six independent defaults are 5000 ms, with a validated range of 250–5000 ms. They govern provisioning, initial password, password, refresh, JWKS and revocation. Preserve reviewed values or use defaults where absent. The default password and refresh route bounds are 16 and 18 seconds. Confirm the reviewed effective configuration via redacted checks. [Deadline contract](Tasks/Completed/P5-T002.md#member-provider-deadlines) · [Render template](../.env.render.example)
- Capture a private preflight backup and operational cutoff, and retain the prior runtime configuration for rollback. In a later authorized migration window, use a verified PostgreSQL `pg_dump` archive kept in encrypted storage of the application schema and ledger. Restore it in a disposable target using matching roles, and compare counts and audit checkpoints. Keep provider authentication state outside this application backup. [Accepted backup procedure](P4_T005_HOSTED_MIGRATION_EVIDENCE.md#backup-and-recovery)

### 2. Member API rollout

- The owner imports or updates the authorized Render settings privately, sets `APPROVED_DEPLOY_SHA` to the exact candidate and starts the specific-commit manual deploy. Verify the guarded checkout, build and database readiness. Leave Auto-Deploy Off. Preserve the existing database, session keys and legal pointers throughout.
- Verify liveness and readiness, the current authentication availability contract and expected request correlation. With the authorized accounts, verify existing-session restore, password sign-in, rotation and authoritative routing, and the full-capacity experience. Verify that the deferred methods stay disabled. Use only the two existing accounts. Record physical-device results and deployment provenance separately.
- If rollout fails, return to the prior known-good Render artifact and its compatible settings under the approved rollback plan. Verify readiness, session restoration and account count. Keep the database and its custody keys intact. Stop additional work on any unauthorized access, capacity drift, unexpected session loss or inconsistent legal state.

### 3. Later P5 database rollout boundary

The four pending migrations are additive to the three P4 ledger entries. SHA-256 covers tracked Git bytes. Compare all seven with the approved commit and hosted ledger before any future application. Apply the pending migrations in order through the dedicated migration role and the existing Prisma ledger after a separate migration approval.

| Order | Pending migration | SHA-256 |
| --- | --- | --- |
| 4 | `20261130000200_authorization_foundation` | `81248dbdc55df75e890bc49b15bcf291d040c28e6c6dfa96351063c122a78887` |
| 5 | `20261130000300_staff_gateway` | `e84c134af3d584c9dff11464604740fec396d851b0f679b2fb4ddda2bcbef678` |
| 6 | `20261130000400_staff_administration` | `757f2abfb7b069d4badeb40e4fe2276663fa8a092172188073e094d34a04a870` |
| 7 | `20261130000500_member_registration_admin` | `79d92e2448ca8face26036d5a13fd0559c671df9463e9fc568d4a53000bc3640` |

If separately approved for this database, a maintenance operator provisions the migration prerequisite `ibeseech_staff_runtime` as a dedicated NOLOGIN, non-inheriting, non-bypass, non-administrative role. The migration owner must already own the application schema and remain separate from `ibeseech_runtime`. The migrations grant the staff role narrow function execution. Verify the member runtime and PUBLIC cannot call staff functions or read staff/proposal tables, and the staff role cannot read member data or custody directly. Verify forced RLS, ledger checksums, record counts and unchanged admission and current sessions. Host-side staff login, provisioning, secrets and gateway activation retain AUD-001 and independent origin-isolation and owner approval gates. The current Founder Center gateway and member administration are implemented for local use.

If a migration fails, verify the failed transaction rolled back and the applied ledger prefix matches the database. Quiesce changes and use the approved forward repair or restorative procedure for a committed failure. Restore only after proving the cutoff, rehearsing the archive and accounting for writes after the cutoff. A restore can undo intervening revocations or rotation state. Treat such custody as untrusted and follow the approved containment procedure. Do not reset the running database or manually edit migration history. [Migration history](../database/migrations/README.md) · [Existing Render runbook](HOSTED_BACKEND_DEPLOYMENT.md)
