# P4 Task Inventory

D157 supersedes D154's thirteen-task roadmap with eleven tasks. D158 completes P4-T001. D173 inserts T003A before T004. The D177 roadmap contained thirteen tasks. The D194 acceptance scope retains eleven in-scope tasks, nine now Completed. D165 completes T002. D169 completes T003. D174 completes T003A. D176 closes [P4-T004](Tasks/Completed/P4-T004.md) after the D175 authorization. D177 expands P4 to thirteen tasks. [P4-T004A](Tasks/Completed/P4-T004A.md) is Completed under D179. [P4-T005](Tasks/Completed/P4-T005.md) is Completed under D181. [P4-T006](Tasks/Completed/P4-T006.md) is Completed under D184 after the D183 disabled rollout. [P4-T007](Tasks/Completed/P4-T007.md) is Completed under D193. D194 defers T008 and T009 until the core dating application is substantially developed. D195 authorizes T010 and T011 sequentially. The earlier proposals appear in the [historical D154 snapshot](P4_D154_HISTORICAL_TASK_INVENTORY.md). Existing task IDs and records are preserved. Individual authorization applies to every sensitive task and operation. [Plan](P4_IMPLEMENTATION_PLAN.md) · [Activation gates](P4_ACTIVATION_GATES.md).

## Dependency order

| Roadmap task | Title | Required predecessors and gates |
|---|---|---|
| P4-T001 | Authentication Provider Feasibility and Trust Boundaries | D152 closure and D155 individual authorization |
| P4-T002 | Account, Identity and Admission Foundation | Accepted T001 and dependent data, admission and legal decisions |
| P4-T003 | Restricted Password Backend and Secure Sessions | T001 and T002, with approved contracts for restricted password and session security |
| P4-T003A | Configurable Registration and Production-Ready Authentication Foundation | Accepted T003 and D170–D173 scoped approval |
| P4-T004 | Native Android Authentication Integration | Accepted T003A and individual Android authorization |
| P4-T004A | Legal Policy Discovery and Authenticated Eligibility Routing | Accepted T004 and D178 |
| P4-T005 | Authorized Restricted Development Migration Execution | Accepted T004A, local clean/upgrade/restore evidence for the reviewed migrations, and standalone owner authorization |
| P4-T006 | Exact Hosted Disabled Release | Accepted T003A and T004, T005 where required, and exact approval with authentication and registration disabled |
| P4-T007 | Development Registration and Password Authentication Activation and Lifecycle Proof | T001–T006 including T003A and separate authorization for application registration, configured capacity, password authentication and session lifecycle |
| P4-T008 | Google Identity Integration in Isolation | Deferred and unregistered under D194. Original prerequisites: accepted T007 and approved OD-011 and OD-012 contracts |
| P4-T009 | Restricted Google Activation Acceptance | Deferred and unregistered under D194. Original prerequisites: accepted T008, confirmed safe provider-side linking and separately authorized rollout and activation |
| P4-T010 | Final Authentication Regression Testing | D193 T007 closure and D195 group authorization |
| P4-T011 | Final P4 Acceptance Evidence | Passing T010 evidence and all required task evidence |

## P4-T001 — Authentication Provider Feasibility and Trust Boundaries

[Registered task](Tasks/Completed/P4-T001.md) is Completed under D158.

- **Objective and dependencies.** Establish whether the approved provider and plan can meet D157, D129's retained protections, D098 and the session and eligibility rules. Depends on D152 closure and new individual authorization.
- **Scope and exclusions.** Review provider documentation, source contracts and sanitized owner-supplied configuration categories. Map sign-in, independent methods, signup, anonymous access, recovery, token issuance, refresh, retirement and direct provider access. No credentials, live authentication requests, accounts, migrations, provider changes or deployment.
- **Acceptance and tests.** Produce the capability/evidence matrix, mark unsupported and unverified behavior, document provider and backend control ownership, and verify requirements traceability. Define later authorized positive and negative proof criteria for two testers, other existing users, denied methods, provider failure, refresh after revocation and passwordless Production.
- **Security and approval.** Assess OD-008 feasibility and obtain architecture direction if the approved Free plan cannot enforce a required control. Activation stays blocked while essential support is unknown. Individual authorization and no D118 grouping.

## P4-T002 — Account, Identity and Admission Foundation

D156 requires portable Prisma/PostgreSQL application data in the ibeseech schema, independent account IDs, verified issuer/subject associations without direct foreign keys to provider Auth tables, and application-owned session security state. Keep provider-specific behavior behind the NestJS integration boundary. [P4-T002](Tasks/Completed/P4-T002.md) is Completed under D165 after isolated local implementation. Hosted migrations and integrations retain separate gates. [Provider independence architecture](PROVIDER_INDEPENDENCE_ARCHITECTURE.md).

- **Objective and dependencies.** Establish the application data boundary after T001 and approval of the dependent data and admission contracts.
- **Scope and exclusions.** Design and implement isolated application account and provider binding records, lifecycle and restrictions, tester admission, legal receipt registry, provisioning idempotency and atomic capacity controls. Use a disposable PostgreSQL fixture. No hosted migration, account creation, live tokens or privileged operations.
- **Acceptance and tests.** Review schema and query paths. Test migrations and recovery locally, explicit grants, least privilege, RLS and trusted identity propagation, simultaneous admissions, duplicate identities, retry, provider compensation, stale admission state and transactional legal receipt evidence.
- **Security and approval.** Resolve OD-013, dependent OD-057 decisions and applicable retention and legal boundaries. Preserve OD-058. Proposed migrations and role changes require standalone approval for any hosted execution. Individual security-sensitive task, with no D118 grouping.

## P4-T003 — Restricted Password Backend and Secure Sessions

[Registered task](Tasks/Completed/P4-T003.md) is Completed under D169 within the D168 scope. The [isolated backend contract](P4_RESTRICTED_PASSWORD_AND_SESSIONS.md) includes D166 session policy, D167 bootstrap boundaries and the T004 handoff.

- **Objective and dependencies.** Implement disabled server paths for temporary Development email/password and application session control after T001 and T002 establish the contracts.
- **Scope and exclusions.** Add server-owned method flags, provider adapter boundaries and validated tokens, session status, eligibility, refresh, sign-out, revocation, safe recovery policy and endpoint-specific abuse controls. Use synthetic provider fixtures. Keep password data out of application storage. No hosted deploy, provider changes, real password requests or account activation.
- **Acceptance and tests.** Verify issuer, audience, signature, expiry and subject checks, provider/backend denial for unapproved methods and subjects, blocked direct access in the approved test model, refresh race and replay behavior, restore and sign-out transitions, revoked sessions and safe logs. Add separate provider proof requirements; synthetic denial cannot prove managed-project behavior.
- **Security and approval.** Apply D159, D160 and D157/D129 protections, applicable recovery restrictions and separate approval of real rate limits, identity attribution and revocation policy before use. Preserve the common email entry and prevent a public email-existence lookup. Use a privacy-preserving generic response when registration is unavailable. Route an eligible existing user to password entry and an eligible new user to password creation only after separately authorized registration and approved anti-enumeration proof. Password creation requirements requested for the future flow are at least eight characters including upper and lower case, a number and a symbol, plus confirmation, paste and password-manager support. Review the final length bounds and any stronger minimum with the owner before implementation. Highest scope includes local implementation only. No grouping due to authentication sensitivity.

## P4-T003A — Configurable Registration and Production-Ready Authentication Foundation

[Registered task](Tasks/Completed/P4-T003A.md) under D173. Amend the accepted schema with configurable admission, durable session state and effective backend availability. Verify on disposable PostgreSQL with synthetic providers. Hosted migration, provider configuration, activation and Android remain individually gated. [Current architecture](P4_CONFIGURABLE_REGISTRATION_AND_DURABLE_SESSIONS.md).

## P4-T004 — Native Android Authentication Integration

Follow the [T003A backend handoff](P4_CONFIGURABLE_REGISTRATION_AND_DURABLE_SESSIONS.md#android-handoff) after acceptance and standalone authorization. Keep existing Android visuals and use Keystore-backed credential protection, independent button visibility with no empty gaps, common email entry, password visibility, and approved restoration. Future registration and password creation remain gated.

- **Objective and dependencies.** Connect the authorized Android auth experience to the isolated backend contract from accepted T003A.
- **Scope and exclusions.** Add the temporary Development password step to shared email entry under the approved disabled-development controls. Add Keystore-backed storage, session restoration and sign-out UX, and enforce eligibility, legal and failure routing. Preserve the current OTP preview, approved design assets, locales and four Continue with methods for email, Facebook, Google and phone number. Remove redundant Android preview presentation inputs. Show only effectively available methods, with no empty gaps. If availability cannot be verified, hide functional buttons. Preserve the common email entry, separate existing-user password entry and separately gated password creation. No real network authentication, provider change, hosted migration, release or Production variant.
- **Acceptance and tests.** Run JVM and emulator fixtures for launch restoration, refresh serialization, credential retention boundaries, expired or revoked session, denied member access, sign-out and recovery placeholders. Verify all eight locales, layout, accessibility, networking, build variant and backup boundaries.
- **Security and approval.** Approve the Development password transition UI and verified Android storage and routing behavior. Readiness for live use requires T007 activation evidence and separate owner authority. Security-sensitive Android integration is individual.

## P4-T004A — Legal Policy Discovery and Authenticated Eligibility Routing

D177 inserts T004A before T005. D178 authorizes isolated legal discovery, synthetic registration integration and server-authoritative eligibility routing. [Task](Tasks/Completed/P4-T004A.md).

## P4-T005 — Authorized Restricted Development Migration Execution

- **Objective and dependencies.** Establish the reviewed Development schema after T004A acceptance, clean and upgraded rehearsals of all three migrations, recovery evidence and standalone owner authorization. [Migration handoff](P4_T005_MIGRATION_HANDOFF.md).
- **Scope and exclusions.** Execute only the reviewed migration package and explicit approved grants in the dedicated Development schema. Keep separate runtime and migration identities. No bootstrap shortcut, user creation, provider activation, runtime deployment or unrelated schema changes.
- **Acceptance and tests.** Verify exact artifacts, approved target, recovery procedure, ownership, grant and RLS assertions, schema consistency and restricted runtime metadata after application. Staging must preserve denied access and omit product data. Stop on drift, uncertain backup or failed privilege checks.
- **Security and approval.** Approve exact environment, migrations, any privilege changes, operator, maintenance window and rollback. Migration execution is individual and may never be grouped with provider activation or hosted deploy.

## P4-T006 — Exact Hosted Disabled Release

- **Objective and dependencies.** Release the reviewed candidate with all auth and signup routes unavailable for real use. Depends on accepted T004A, accepted T005 and exact deployment approval.
- **Scope and exclusions.** Prepare and verify a restricted Development backend release using the approved SHA gate, owner-controlled rollout and rollback. Keep auto-deploy off and private runtime config limited. No auth provider enablement, accounts, execution of migrations or new external services.
- **Acceptance and tests.** Validate local release and rollback evidence, approved staged settings and exact SHA. After separately approved deployment, verify bounded health, startup, effective disabled controls and sanitized observation. Stop if a release path could enable auth implicitly.
- **Security and approval.** Owner approves exact commit and rollout window with disabled settings and known-good rollback. Confirm registration and authentication remain disabled. Repeat individual review for later Google, OTP or registration activation. No grouping with migration, provider changes or activation.

## P4-T007 — Development Registration and Password Authentication Activation and Lifecycle Proof

The [activation handoff](P4_T007_ACTIVATION_HANDOFF.md) specifies the proposed gate order, responsibilities and evidence needed for individual authorization.

Separately authorize actual Development application registration, password authentication, configured capacity and session lifecycle testing after T005/T006 evidence and all applicable security, legal and operational gates. Exercise ordinary application registration with verified provider principals and approved receipts. D171 makes two the initial configurable ceiling. It supersedes mandatory fixed identities and preprovisioning.

Verify end-to-end denial of unmanaged provider signup, capacity bypass, unauthorized identity and credential changes, anonymous access, OTP and recovery. Verify the real transport, durable custody, cleanup and incident controls before provider configuration or activation. An unadvertised endpoint remains publicly reachable. Preserve passwordless Production and obtain explicit owner approval of the intended development exposure and exact configuration.

## P4-T008 — Google Identity Integration in Isolation

- **Objective and dependencies.** Implement the approved Google flow after successful, accepted T007 restricted password and session lifecycle proof and approval of OD-011/OD-012 contracts for Google.
- **Scope and exclusions.** Implement disabled backend and Android stubs or isolated integration for approved redirect, token claims, linking and duplicate-account handling. No OAuth provisioning, provider changes, consent prompt against real Google accounts, SMTP, deployment or activation.
- **Acceptance and tests.** Use synthetic fixtures for issuer, audience, redirect, state, nonce/PKCE as applicable, verified email claims, immutable subject reconciliation, independently verified ownership and rejection of unsafe provider auto-linking or duplicate admission. Include a temporary password account with only administratively confirmed email. Verify passwordless and protected routing controls, method denial and locale/accessibility behavior.
- **Security and approval.** Approve linking, recovery and Google claim semantics and the exact eventual OAuth settings. Future migrations and deployment require separate authority. Individual security-sensitive task.

## P4-T009 — Restricted Google Activation Acceptance

- **Objective and dependencies.** Verify D157's Google stage after acceptance of T008, with approved OD-011 and OD-012 contracts, proven safe provider-side linking and individually approved provider and deployment evidence.
- **Scope and exclusions.** Use the approved Development allowlist for bounded Google sign-in and linking verification after separate provider configuration and activation approval. Allow approved Development password and Google to coexist. Keep OTP and unapproved recovery paths disabled and Production passwordless. No unrelated onboarding, tester expansion, phone or Facebook implementation, hosted migration or unapproved deployments.
- **Acceptance and tests.** Confirm actual provider in-scope verified claims, ownership proof before approved linking, immutable issuer/subject reconciliation, no unsafe linking or duplicate admission, revoked and unapproved subject denial, expected redirect handling and safe rollback. Document the deployed exact candidate if code changed and acceptance evidence.
- **Security and approval.** Approve OAuth configuration separately from activation and deploy. Provider claims and linking must meet the accepted policy, including denial of unsafe automatic linking. Individual activation task.

## P4-T010 — Final Authentication Regression Testing

- **Objective and dependencies.** Consolidate and rerun isolated regression across the accepted scoped auth stages after the accepted restricted Development password baseline through T007. The deferred Google tasks are outside the D194 acceptance scope.
- **Scope and exclusions.** Execute local synthetic account, auth, security, lifecycle and Android cases and reconcile previously captured authorized hosted evidence. No live provider calls, accounts, source remediation, configuration, migrations or deployment.
- **Acceptance and tests.** Record current test revision, exact commands and exit codes, regression counts, failures, retries, outstanding security gaps and tracked limitations. Cover registration contention, idempotency, provider failure recovery, token/session revocation, device routing, legal agreement and method boundaries.
- **Security and approval.** Evidence-only task. If a material defect appears, stop affected progression and seek a separately authorized correction. Eligible to group with T011 only as explicitly approved under D118, with T010 passing prerequisite evidence first.

## P4-T011 — Final P4 Acceptance Evidence

- **Objective and dependencies.** Reconcile accepted deliverables, verify gates and prepare the final owner acceptance record after T010 and all authorized required task evidence.
- **Scope and exclusions.** Documentation and readiness review only. Identify exact tested and deployed revisions, authorized methods and remaining release requirements. No activation, policy decision, application change, provider change, migration or deployment.
- **Acceptance and tests.** Validate traceability, task records, documentation links, status consistency and owner decision references. Preserve P3 findings and residual gates, RISK-025, AUD-001–003, the tester restriction and Disabled markets.
- **Security and approval.** Owner explicitly accepts final P4 scope and limitations after independent review. Eligible as the second task of the narrowly scoped D118 evidence group with T010. Review and acceptance remain individual and phase closure remains explicit.

D195 authorizes the D118 group of T010 followed by T011. A failed evidence prerequisite stops the group. Every security-sensitive implementation, migration, deployment, provider configuration and activation requires individual authorization. Verified email OTP, delivery setup and password retirement are a separate mandatory pre-Production milestone outside P4. No future phase number is assigned. [Task workflow](Tasks/TASK_WORKFLOW.md#risk-based-grouping).
