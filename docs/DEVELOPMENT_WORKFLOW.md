# Development Workflow

D171 replaces the historical fixed Development tester identities and preprovisioning requirement for separately authorized application registration. D293 and D326 supersede the initial two-member ceiling with ordinary capped hosted Development registration at 20. The owner distributes the Development app privately to intended adults. The API uses the approved registration and eligibility controls and does not require an invitation code. Other hosted environments retain independent activation gates. [Current architecture](P4_CONFIGURABLE_REGISTRATION_AND_DURABLE_SESSIONS.md).

D106 and D118 allow closing accepted work and starting the next explicitly authorized task or group in one prompt. Record, validate, commit and push closure, then verify zero active tasks before registration. Stop if closure or a prerequisite fails. Acceptance never authorizes later work. [Combined-task sequence](Tasks/TASK_WORKFLOW.md#explicitly-authorized-combined-transitions).

D097 established one primary hosted Development environment for the initial owner and testing partner accounts. D293 and D326 govern its current enrollment. Supabase is the primary Development database, Render hosts the backend, and authorized implementation and required automated tests run locally. Routine work requires neither a continuously running local PostgreSQL database nor a duplicate hosted database. Docker and isolated temporary databases are used only when technically necessary. Use VS Code for backend/web and Android Studio for native Android, Node.js and npm, Prisma version-controlled migrations and GitHub. Public Production registration and unrestricted account creation stay disabled. Use real authorized development accounts, actual application interactions and non-sensitive test content when the respective task authorizes functional testing. No remote authentication bypass. Biometric processing, targeted safety screening, live payments, production operations and privileged hosted administration retain their separate gates.

D095 assigns responsibilities. ChatGPT owns task planning, acceptance criteria and independent repository-level review. Codex owns authorized implementation, local testing, documentation, commits and pushes. The owner individually authorizes tasks, performs applicable manual testing and grants final acceptance. Repository-level review does not substitute for required qualified independent security, legal or compliance audits. Preserve one active task or authorized group, with individual evidence and acceptance. [P2 final approval record](P2_FINAL_APPROVAL_RECORD.md).

From P3, D092 requires the [engineering standards](ENGINEERING_STANDARDS.md) and [code review checklist](CODE_REVIEW_CHECKLIST.md) in every authorized implementation task. Applicable local tests, independent review and explicit owner acceptance govern completion, beyond a successful build.

From P3, subdivide approved vertical features into individually authorized tasks. One implementation task or one owner-authorized, risk-based group may be active under D118. The implementation push stops for independent review. D096 permits an applicable reviewed, authorized Development deployment and device verification before acceptance. The acceptance status push stops for next-task authorization. [Task workflow](Tasks/TASK_WORKFLOW.md) · [Task register](Tasks/TASK_REGISTER.md).

D054 and D062 approve the workflow and Codex operating rules. Phase scope requires owner approval. Work stays within that scope through local evidence, commit, push, independent review and acceptance. [Acceptance framework](PHASE_ACCEPTANCE_FRAMEWORK.md).

## P0.8.1 — Development methodology

Adopt vertical feature development.

Each applicable implementation phase must include:

1. Approved feature requirements and acceptance criteria.
2. Database models and migrations.
3. Backend services and API endpoints.
4. Server-side authorization.
5. Corresponding native Android screens.
6. Relevant Founder Center controls.
7. Security and privacy safeguards.
8. Local functional and integration testing.
9. Documentation updates.
10. Git commit, push and independent review.

Do not postpone meaningful Android development until P20.

Develop Android alongside the backend beginning with P3.

Develop Founder Center alongside the corresponding platform functionality.

Each applicable implementation phase must produce functional, locally testable deliverables.

## P0.8.9 — Codex operating rules

Update AGENTS.md to establish persistent development instructions.

Require Codex to:

- Read authoritative project documentation before work.
- Work only within the currently approved phase.
- Treat implementation as production-quality from the beginning.
- Preserve approved business rules.
- Never silently resolve policy contradictions.
- Never introduce unapproved functionality.
- Use synthetic data and authorized test accounts.
- Implement corresponding Android and administrative functionality where applicable.
- Perform relevant tests locally.
- Document actual test results.
- Never commit credentials, secrets or private personal information.
- Commit only intended changes.
- Commit directly to main.
- Push after successful local validation.
- Report the full commit SHA.
- Report changed files, test results, blockers and risks.
- Stop at the approved phase boundary.

Do not begin subsequent phases without owner approval.

Do not use GitHub Actions as a substitute for local testing.

## Independent review

Record who reviewed the phase, the commit reviewed, the outcome and required follow-up. A push provides a version for review. Advancement requires applicable review, acceptance and authorization for the next phase. The review assignment and evidence format for P1–P33 remain to be specified where needed.

## Reviewed Development deployment and phone testing

For each individually authorized task with applicable hosted scope:

1. Implement locally and run applicable local automated, integration and regression tests.
2. Commit and push the intended changes to main, then obtain independent repository-level review.
3. Deploy only the specifically reviewed and authorized backend commit to Render. Do not enable automatic unreviewed deployment. Apply reviewed version-controlled migrations when required before compatible deployment. Never manually alter the database. Destructive changes, resets and data deletion require explicit authorization.
4. Verify hosted health and restricted connectivity. Record deploy SHA, environment, applicable migration/schema revision and health evidence.
5. Build the matching `developmentDebug` APK when applicable. Record its version and artifact location, and provide installation/update instructions for the owner's Android phone. Verify Wi-Fi and mobile-data access when in scope.
6. Record applicable owner and testing partner manual evidence from actual authorized application interactions and await explicit owner acceptance. Move the task to Completed only after all applicable evidence, review and acceptance. The authorized task or group retains the active slot.

Applicable automated, integration, regression, authorization and database integrity testing still runs locally. Use temporary isolated data infrastructure only when the shared Development database cannot be safely used for a necessary test. Use mocks or controlled fixtures only for unit tests, failure scenarios, unavailable providers or protected operations outside live authorization. Under D352, final integrated feature acceptance uses the authorized hosted Development backend and Supabase with the normal Development application. Local unit, security, regression and migration rehearsal results remain mandatory and supplement the hosted acceptance record. Separate authorization controls migration, deployment and feature activation. If deploy, migration or smoke checks fail, halt distribution and follow the [recovery procedure](INFRASTRUCTURE_ARCHITECTURE.md#restricted-hosted-development). The Codex task handoff and owner acceptance responsibilities under D095 remain unchanged.

Under D123, P3-T011 records repository preparation and local validation. P3-T012 requires independent review and explicit exact-commit deployment approval. D124 records exact-commit approval and the initial deployment evidence. D126 records final acceptance of both tasks. The owner performs provider authentication and manual provisioning. The initial creation action starts the deployment. Keep Auto-Deploy Off, check the full SHA in the provider build, and preserve the separate authorization and validation evidence. [Hosted checkpoint](HOSTED_BACKEND_DEPLOYMENT.md#exact-commit-approval-and-execution).

D157 sequences restricted P4 email/password first and separately authorized Google after password and session lifecycle validation. Verified email OTP and password retirement are a separate pre-Production milestone. Provider-level restrictions and D098 admission are prerequisite evidence before activation. The exception initially applied to two authorized Development identities. D293 and D326 govern ordinary capped Development registration while retaining the pre-Production verification and password-retirement requirements. [Authentication sequence](AUTHENTICATION_SPECIFICATION.md#d157--current-authentication-sequence).

## P8.4 Real-Member Transition and Development Cleanup

P8.4 follows P8.3 acceptance and requires its own task approval, review and explicit execution authority. P9 follows P8.4 acceptance. D284 changes how restricted hosted Development handles member data. Public Production launch, real-provider capabilities and market activation still require their own evidence and approvals. [Release gates](RELEASE_GATE_SPECIFICATION.md)

1. **Identify the cleanup scope.** Classify synthetic member accounts and dependent data by documented provenance. Treat genuine testers and ambiguous records as protected until resolved. Honor consent, retention obligations and account deletion rights. Keep only required audit and recovery records under their existing access and retention rules.
2. **Protect recovery and retained state.** Take a fresh encrypted backup, verify isolated restoration and rehearse the reviewed, scoped cleanup with synthetic fixtures. Capture preservation evidence for genuine account data, Founder administration, database schema and migration history, infrastructure, published policies, security controls and required audits. Destructive database resets are prohibited.
3. **Execute only the separately authorized cleanup.** Use the approved auditable workflow for the identified synthetic accounts and associated test data. Verify targeted results and preserved records. End simulated verification and artificial membership entitlements in the hosted real-member environment. Keep synthetic fixtures in isolated test environments. Existing real verification, billing and entitlement activation gates remain in force.
4. **Validate ordinary admission and Discovery.** The owner registers a new personal member account through the normal app flow. Standard authentication, adult eligibility, admission, onboarding, privacy and reciprocal Discovery checks apply. Ordinary registration and Discovery need neither manual Founder approval nor special account exceptions.
5. **Preserve genuine member data from P8.4 onward.** Use Production operating standards for releases to the restricted hosted environment while development continues. Test with isolated fixtures, use reviewed migrations and rehearse backup and recovery where required, verify protected data and access boundaries, and preserve genuine member data through deployments and application rollback. User-authorized deletion and lawful retention continue under their approved controls.
