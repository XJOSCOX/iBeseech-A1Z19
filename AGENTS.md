# Codex instructions

Read README.md and the authoritative project documentation in docs before work. The Decision Register, Rules Register, Development Roadmap, Phase Dependency Matrix and Progress Register describe current approvals, constraints and status. Preserve confirmed decisions and escalate unresolved policy contradictions to the owner.

Apply the [documentation authority hierarchy](docs/DOCUMENTATION_AUTHORITY_POLICY.md): protected commitments, latest explicitly approved owner decisions, authoritative detailed specifications, approved roadmap, technical proposals, then historical and superseded material. Read the [master specification](docs/MASTER_PRODUCT_SPECIFICATION.md) and use the [documentation index](docs/DOCUMENTATION_INDEX.md) to find source authority. When active approved requirements conflict, preserve both references, add or identify the [outstanding decision](docs/OUTSTANDING_DECISION_REGISTER.md), and request owner resolution before relying on either interpretation.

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

Apply local testing, migration recovery evidence and independent review as appropriate. Report review or acceptance that is still pending. Production activation, infrastructure provisioning, real-user data, verification and payments require their separate approvals. Use the [workflow](docs/DEVELOPMENT_WORKFLOW.md), [acceptance framework](docs/PHASE_ACCEPTANCE_FRAMEWORK.md) and [release gates](docs/RELEASE_GATE_SPECIFICATION.md).

## P0.10.9 — Permanent Codex operating instructions

Update AGENTS.md to establish the following mandatory rules:

- Read authoritative documentation before beginning work.
- Follow the documentation authority hierarchy.
- Work only within the currently approved task.
- Maintain one active implementation task at a time.
- Never automatically begin the next task.
- Never silently expand task scope.
- Never introduce unrelated changes.
- Never silently change approved business rules.
- Never bypass protected platform commitments.
- Treat implementation as production-quality from the beginning.
- Use authorized test accounts and synthetic data.
- Perform relevant testing locally.
- Do not use GitHub Actions as a substitute for local testing.
- Record actual test commands and results.
- Never claim unexecuted tests passed.
- Never commit credentials, secrets or private personal information.
- Commit only intended changes.
- Commit directly to main.
- Push after successful local validation.
- Report the full commit SHA.
- Report changed files, test results, blockers and risks.
- Keep task documents in In Progress until explicit owner acceptance.
- Move accepted tasks to Completed only after all required evidence is recorded.
- Stop at the approved task boundary.

Preserve all previously approved phase-level operating instructions.

The task-driven methodology supplements and strengthens the existing vertical development methodology.

Use the [task register](docs/Tasks/TASK_REGISTER.md), [task template](docs/Tasks/TASK_TEMPLATE.md) and [task workflow](docs/Tasks/TASK_WORKFLOW.md). Final P0 approval does not authorize P1, an implementation task, paid infrastructure or real-user activation.

## P2 architecture boundaries

Follow the [P2 architecture approval record](docs/P2_ARCHITECTURE_APPROVAL_RECORD.md) and [readiness assessment](docs/P2_READINESS_ASSESSMENT.md). Preserve four isolated environments and separate iBeseech identity, database and storage. Protected rules take precedence over environment availability and Founder Center operational settings. Keep sensitive activations fail closed. Keep the private administration path and all credential values out of Git, logs and client configuration. The private gateway requires staff identity, MFA, server-side authority and independently reviewed origin isolation. Do not expose privileged mutation routes before P5 controls are enforceable and tested. P3 and each implementation task require separate authorization after final P2 acceptance.

## Mandatory engineering standards

Apply D092 and the [engineering standards](docs/ENGINEERING_STANDARDS.md), [repository structure](docs/REPOSITORY_STRUCTURE.md), platform coding standards and [code review checklist](docs/CODE_REVIEW_CHECKLIST.md) to every future implementation task. Preserve one authoritative migration history, server-owned protected rules, centralized theme and localization resources, safe error contracts and redacted diagnostics. Require applicable local automated and manual evidence, independent review and explicit owner acceptance beyond compilation. Record tooling compatibility and unresolved conflicts before dependent work. Do not start P3 or create an implementation task before final P2 acceptance and separate authorization.
