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
