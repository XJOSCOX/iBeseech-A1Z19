# Historical D154 P4 Task Inventory

Historical snapshot of the original thirteen-task roadmap. D157 supersedes this sequence and the former T008–T013 proposals. Consult the [current roadmap](P4_PROPOSED_TASK_INVENTORY.md) for active task numbers and dependencies. The snapshot conveys no task or activation authority.

D154 approves the thirteen-task roadmap and dependencies. D155 individually authorizes P4-T001. P4-T002 through P4-T013 remain unregistered pending individual authorization. An isolated proof, successful build, accepted task or reviewed commit cannot authorize a hosted or provider operation. [Plan](P4_IMPLEMENTATION_PLAN.md) · [Activation gates](P4_ACTIVATION_GATES.md).

## Dependency order

| Roadmap task | Required earlier tasks |
|---|---|
| P4-T001 | None after D152 and individual authorization |
| P4-T002 | P4-T001 |
| P4-T003 | P4-T001, P4-T002 |
| P4-T004 | P4-T003 |
| P4-T005 | P4-T002 |
| P4-T006 | P4-T003, P4-T004 and P4-T005 if required |
| P4-T007 | P4-T001 through P4-T006 at the applicable gates |
| P4-T008 | P4-T007 |
| P4-T009 | P4-T008 and separately approved rollout and activation gates |
| P4-T010 | P4-T009 |
| P4-T011 | P4-T010 and separately approved rollout and activation gates |
| P4-T012 | P4-T003 through P4-T011 by applicable scope |
| P4-T013 | P4-T012 and all required accepted evidence |

## P4-T001 — Provider feasibility and trust boundary

[Registered task](Tasks/In%20Progress/P4-T001.md) is Awaiting Review under D155.

- **Objective and dependencies.** Establish whether the approved provider and plan can meet D129, D098 and the session and eligibility rules. Depends on D152 closure and new individual authorization.
- **Scope and exclusions.** Review provider documentation, source contracts and sanitized owner-supplied configuration categories. Map sign-in, independent methods, signup, anonymous access, recovery, token issuance, refresh, retirement and direct provider access. No credentials, live authentication requests, accounts, migrations, provider changes or deployment.
- **Acceptance and tests.** Produce the capability/evidence matrix, mark unsupported and unverified behavior, document provider and backend control ownership, and verify requirements traceability. Define later authorized positive and negative proof criteria for two testers, other existing users, denied methods, provider failure, refresh after revocation and passwordless Production.
- **Security and approval.** Assess OD-008 feasibility and obtain architecture direction if the approved Free plan cannot enforce a required control. Activation stays blocked while essential support is unknown. Individual authorization and no D118 grouping.

## P4-T002 — Account, identity and admission foundation

D156 requires portable Prisma/PostgreSQL application data in the ibeseech schema, independent account IDs, verified issuer/subject associations without direct foreign keys to provider Auth tables, and application-owned session security state. Keep provider-specific behavior behind the NestJS integration boundary. Scope and implementation remain unregistered and individually gated. [Provider independence architecture](PROVIDER_INDEPENDENCE_ARCHITECTURE.md).

- **Objective and dependencies.** Establish the application data boundary after T001 and approval of the dependent data and admission contracts.
- **Scope and exclusions.** Design and implement isolated application account and provider binding records, lifecycle and restrictions, tester admission, legal receipt registry, provisioning idempotency and atomic capacity controls. Use a disposable PostgreSQL fixture. No hosted migration, account creation, live tokens or privileged operations.
- **Acceptance and tests.** Review schema and query paths. Test migrations and recovery locally, explicit grants, least privilege, RLS and trusted identity propagation, simultaneous admissions, duplicate identities, retry, provider compensation, stale admission state and transactional legal receipt evidence.
- **Security and approval.** Resolve OD-013, dependent OD-057 decisions and applicable retention and legal boundaries. Preserve OD-058. Proposed migrations and role changes require standalone approval for any hosted execution. Individual security-sensitive task, with no D118 grouping.

## P4-T003 — Restricted password backend and secure sessions

- **Objective and dependencies.** Implement disabled server paths for temporary Development email/password and application session control after T001 and T002 establish the contracts.
- **Scope and exclusions.** Add server-owned method flags, provider adapter boundaries and validated tokens, session status, eligibility, refresh, sign-out, revocation, safe recovery policy and endpoint-specific abuse controls. Use synthetic provider fixtures. Keep password data out of application storage. No hosted deploy, provider changes, real password requests or account activation.
- **Acceptance and tests.** Verify issuer, audience, signature, expiry and subject checks, provider/backend denial for unapproved methods and subjects, blocked direct access in the approved test model, refresh race and replay behavior, restore and sign-out transitions, revoked sessions and safe logs. Add separate provider proof requirements; synthetic denial cannot prove managed-project behavior.
- **Security and approval.** Apply the accepted OD-008, OD-012 and D129 contracts, plus approval of real rate limits, identity attribution and revocation policy before use. Highest scope includes local implementation only. No grouping due to authentication sensitivity.

## P4-T004 — Native Android auth and session integration

- **Objective and dependencies.** Connect the authorized Android auth experience to the isolated backend contract from T003.
- **Scope and exclusions.** Add the temporary Development password step to shared email entry under the approved disabled-development controls. Add Keystore-backed storage, session restoration and sign-out UX, and enforce eligibility, legal and failure routing. Preserve the current OTP preview and approved design assets and locales. No real network authentication, provider change, hosted migration, release or Production variant.
- **Acceptance and tests.** Run JVM and emulator fixtures for launch restoration, refresh serialization, credential retention boundaries, expired or revoked session, denied member access, sign-out and recovery placeholders. Verify all eight locales, layout, accessibility, networking, build variant and backup boundaries.
- **Security and approval.** Approve the Development password transition UI and verified Android storage and routing behavior. Readiness for live use requires T007 activation evidence and separate owner authority. Security-sensitive Android integration is individual.

## P4-T005 — Authorized restricted Development migration execution

- **Objective and dependencies.** Establish the reviewed Development schema after T002's local migration and recovery evidence and standalone owner authorization. T003/T004 can finish isolated validation without this hosted action.
- **Scope and exclusions.** Execute only the reviewed migration package and explicit approved grants in the dedicated Development schema. Keep separate runtime and migration identities. No bootstrap shortcut, user creation, provider activation, runtime deployment or unrelated schema changes.
- **Acceptance and tests.** Verify exact artifacts, approved target, recovery procedure, ownership, grant and RLS assertions, schema consistency and restricted runtime metadata after application. Staging must preserve denied access and omit product data. Stop on drift, uncertain backup or failed privilege checks.
- **Security and approval.** Approve exact environment, migrations, any privilege changes, operator, maintenance window and rollback. Migration execution is individual and may never be grouped with provider activation or hosted deploy.

## P4-T006 — Exact hosted disabled release

- **Objective and dependencies.** Release the reviewed candidate with all auth and signup routes unavailable for real use. Depends on T003/T004 passing isolated tests, T005 if required, and exact deployment approval.
- **Scope and exclusions.** Prepare and verify a restricted Development backend release using the approved SHA gate, owner-controlled rollout and rollback. Keep auto-deploy off and private runtime config limited. No auth provider enablement, accounts, execution of migrations or new external services.
- **Acceptance and tests.** Validate local release and rollback evidence, approved staged settings and exact SHA. After separately approved deployment, verify bounded health, startup, effective disabled controls and sanitized observation. Stop if a release path could enable auth implicitly.
- **Security and approval.** Owner approves exact commit and rollout window with disabled settings and known-good rollback. Repeat equivalent individual review and authorization for any later OTP or Google backend revision. No grouping with migration, provider changes or activation.

## P4-T007 — Restricted password activation and lifecycle proof

- **Objective and dependencies.** Demonstrate D129's first real request and the permitted two-tester lifecycle after T001–T006 and sign-off on the relevant activation gates.
- **Scope and exclusions.** Verify the exact provider configuration and controlled identity enrollment, then perform only independently authorized restricted password validation. Provider changes, actual account provisioning and first activation each require separate explicit owner approval. Keep public signup, anonymous, OTP, Google and phone disabled. No migration, deploy, SMTP or tester expansion under this task.
- **Acceptance and tests.** Verify previously approved provider denial scenarios and independently enforced backend denials before real use through authorized test boundaries. Exercise only the two test identities for permitted sign-in, restoration, refresh, sign-out, revocation, restriction and recovery behavior. Confirm no unauthorized accounts, exploitable direct grant path or secret logging. Document approval and rollback or shutoff evidence.
- **Security and approval.** Gate logs, telemetry, RISK-025, role/session, app admission and legal decisions. Approve the exact identities and permitted first test separately. Complete this task before verified OTP implementation becomes the next stage. Individual activation work.

## P4-T008 — Verified email OTP isolated implementation

- **Objective and dependencies.** Implement the D129 replacement path after T007 proves temporary password and session behavior, and OD-009 delivery design is approved.
- **Scope and exclusions.** Build server/provider adapter and Android code-entry integration using isolated email fixtures. Implement proposed cutover and password/session retirement workflow with safe recovery. No provider setting changes, sends to real addresses, passwords removed, migration, actual deployment or SMTP configuration.
- **Acceptance and tests.** Verify six digits, ten-minute expiration, 60-second resend cooldown, five attempts, replacement invalidation, single use, replay defense and neutral errors. Test provider and backend rate-limit requirements, email verification and application account continuity in isolation.
- **Security and approval.** Approve the changeover and supported email mechanism. Provider capability, any migration, exact deployment and OTP activation remain standalone decisions. No D118 grouping.

## P4-T009 — Verified OTP cutover acceptance

- **Objective and dependencies.** Verify approved verified-email OTP and password-grant retirement after T008 and all dependent migration, delivery and exact deployment approvals.
- **Scope and exclusions.** Use a bounded owner-approved cutover plan with independently authorized provider and email configuration, deployment and OTP activation. Verify only the approved identities. No Google, phone, public signup expansion or Production access. Provider changes, deployment and any password or session retirement remain individually gated.
- **Acceptance and tests.** Verify email ownership, quotas, limits, retirement of password sign-in on all authorized test paths, affected session revocation, recognized existing account IDs and safe recovery. Confirm delivery, neutral responses and rollback evidence. Stop transition if one required path remains enabled or unverifiable.
- **Security and approval.** Obtain separate approval of SMTP if required, provider configuration, exact deploy, password/session retirement and OTP activation. Individual sensitive task.

## P4-T010 — Google identity integration in isolation

- **Objective and dependencies.** Implement Google's approved flow after T009 and acceptance of OD-011 and OD-012 contracts.
- **Scope and exclusions.** Implement disabled backend and Android stubs or isolated integration for approved redirect, token claims, linking and duplicate-account handling. No OAuth provisioning, provider changes, consent prompt against real Google accounts, SMTP, deployment or activation.
- **Acceptance and tests.** Use synthetic fixtures for issuer, audience, redirect, state, nonce/PKCE as applicable, verified email claims and account linking and rejection. Verify passwordless and protected routing controls, method denial and locale/accessibility behavior.
- **Security and approval.** Approve linking, recovery and Google claim semantics and the exact eventual OAuth settings. Future migrations and deployment require separate authority. Individual security-sensitive task.

## P4-T011 — Restricted Google activation acceptance

- **Objective and dependencies.** Verify D129's Google stage after accepted verified email OTP and T010, with individually approved provider and deployment evidence.
- **Scope and exclusions.** Use the approved Development allowlist for bounded Google sign-in and linking verification after separate provider configuration and activation approval. Preserve the verified OTP path and passwordless controls. No unrelated onboarding, tester expansion, phone or Facebook implementation, hosted migration or unapproved deployments.
- **Acceptance and tests.** Confirm actual provider in-scope verified claims, permitted linking, no duplicate admission, revoked and unapproved subject denial, expected redirect handling and safe rollback. Document the deployed exact candidate if code changed and acceptance evidence.
- **Security and approval.** Approve OAuth configuration separately from activation and deploy. Provider claims and linking must meet the accepted policy, including denial of unsafe automatic linking. Individual activation task.

## P4-T012 — Local authentication regression evidence

- **Objective and dependencies.** Consolidate and rerun isolated regression across the accepted scoped auth stages after T003–T011 and any additional separately authorized prerequisites.
- **Scope and exclusions.** Execute local synthetic account, auth, security, lifecycle and Android cases and reconcile previously captured authorized hosted evidence. No live provider calls, accounts, source remediation, configuration, migrations or deployment.
- **Acceptance and tests.** Record current test revision, exact commands and exit codes, regression counts, failures, retries, outstanding security gaps and tracked limitations. Cover registration contention, idempotency, provider failure recovery, token/session revocation, device routing, legal agreement and method boundaries.
- **Security and approval.** Evidence-only task. If a material defect appears, stop affected progression and seek a separately authorized correction. Eligible to group with T013 only as explicitly approved under D118, with T012 passing prerequisite evidence first.

## P4-T013 — Final P4 acceptance evidence

- **Objective and dependencies.** Reconcile accepted deliverables, verify gates and prepare the final owner acceptance record after T012 and all authorized required task evidence.
- **Scope and exclusions.** Documentation and readiness review only. Identify exact tested and deployed revisions, authorized methods and remaining release requirements. No activation, policy decision, application change, provider change, migration or deployment.
- **Acceptance and tests.** Validate traceability, task records, documentation links, status consistency and owner decision references. Preserve P3 findings and residual gates, RISK-025, AUD-001–003, the tester restriction and Disabled markets.
- **Security and approval.** Owner explicitly accepts final P4 scope and limitations after independent review. Eligible as the second task of the narrowly scoped D118 evidence group with T012. Review and acceptance remain individual and phase closure remains explicit.

The only proposed grouping is T012 followed by T013, for local evidence and documentation work after sensitive stages. A failed prerequisite stops the group. All auth implementation, migration, provider activation and deployments retain standalone authorization. If scope changes or an additional migration or exact deploy is required during OTP or Google, obtain separate individual authorization through D106 before executing that operation. The numbering creates no standing authority. [Task workflow](Tasks/TASK_WORKFLOW.md#risk-based-grouping).
