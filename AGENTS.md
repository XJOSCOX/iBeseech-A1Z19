# Codex instructions

Read README.md and the authoritative project documentation in docs before work. The Decision Register, Rules Register, Development Roadmap, Phase Dependency Matrix and Progress Register describe current approvals, constraints and status. Preserve confirmed decisions and escalate unresolved policy contradictions to the owner.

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
