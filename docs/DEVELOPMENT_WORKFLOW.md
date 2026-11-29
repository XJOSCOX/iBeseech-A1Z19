# Development Workflow

D106 permits closing one task and starting the next in the same prompt only when the owner explicitly accepts the prior task and individually authorizes the new task. Close, validate, commit and push the prior task, then verify zero active tasks before registering the next one. If closure fails, stop. Use separate prompts for corrections, additional requirements, unresolved blockers or missing acceptance evidence. Acceptance alone never authorizes another task. [Combined-task sequence](Tasks/TASK_WORKFLOW.md#explicitly-authorized-combined-transitions).

D097 establishes one primary hosted Development environment for exactly two explicitly authorized test accounts, the owner and the testing partner. Supabase is the primary Development database, Render hosts the backend, and authorized implementation and required automated tests run locally. Routine work requires neither a continuously running local PostgreSQL database nor a duplicate hosted database. Docker and isolated temporary databases are used only when technically necessary. Use VS Code for backend/web and Android Studio for native Android, Node.js and npm, Prisma version-controlled migrations and GitHub. Public registration and unrestricted account creation stay disabled. Use real authorized development accounts, actual application interactions and non-sensitive test content when the respective task authorizes functional testing. No remote authentication bypass. Biometric processing, targeted safety screening, live payments, production operations and privileged hosted administration retain their separate gates.

D095 assigns responsibilities. ChatGPT owns task planning, acceptance criteria and independent repository-level review. Codex owns authorized implementation, local testing, documentation, commits and pushes. The owner individually authorizes tasks, performs applicable manual testing and grants final acceptance. Repository-level review does not substitute for required qualified independent security, legal or compliance audits. Preserve one active task and the evidence and acceptance gate. [P2 final approval record](P2_FINAL_APPROVAL_RECORD.md).

From P3, D092 requires the [engineering standards](ENGINEERING_STANDARDS.md) and [code review checklist](CODE_REVIEW_CHECKLIST.md) in every authorized implementation task. Applicable local tests, independent review and explicit owner acceptance govern completion, beyond a successful build.

From P3, subdivide approved vertical features into individually authorized tasks. One implementation task may be active. The implementation push stops for independent review. D096 permits an applicable reviewed, authorized Development deployment and device verification before acceptance. The acceptance status push stops for next-task authorization. [Task workflow](Tasks/TASK_WORKFLOW.md) · [Task register](Tasks/TASK_REGISTER.md).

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
6. Record applicable owner and testing partner manual evidence from actual authorized application interactions and await explicit owner acceptance. Move the task to Completed only after all applicable evidence, review and acceptance. Keep only one active task.

Applicable automated, integration, regression, authorization and database integrity testing still runs locally. Use temporary isolated data infrastructure only when the shared Development database cannot be safely used for a necessary test. Use mocks or controlled fixtures only for unit tests, failure scenarios, unavailable providers or protected operations outside live authorization. Manual checks validate actual scoped integrations and supplement local evidence. If deploy, migration or smoke checks fail, halt distribution and follow the [recovery procedure](INFRASTRUCTURE_ARCHITECTURE.md#restricted-hosted-development). The Codex task handoff and owner acceptance responsibilities under D095 remain unchanged.
