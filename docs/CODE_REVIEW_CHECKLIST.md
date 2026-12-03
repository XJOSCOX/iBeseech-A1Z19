# Code Review Checklist

Apply D092 on every future individually authorized implementation task. Record scope and dependencies, measurable acceptance criteria, applicable standards/evidence and independent reviewer. Use applicability notes for irrelevant checks and document unavailable or failed evidence. Compilation is only one check.

- Verify the task scope, phase and predecessor approvals. Check dependency direction, ownership, reusable responsibilities, strong types, dead code, naming, and consistency. Use the 300–500-line range as a review prompt, with documented cohesion where helpful.
- Confirm protected product rules, typed fail-closed configuration, security and privacy boundaries, scoped privileges, session/revocation behavior and no credential exposure. Review both positive and denied paths. Verify public/admin isolation where applicable.
- Confirm server-side contract validation, stable sanitized errors, safe retryability and idempotency, timeouts and recovery. Check Android/web loading, empty, offline, conflict and rate-limit states.
- Confirm database constraints, lock or revision checks, transaction integrity, append-only records, synthetic migration/restore validation and concurrency regressions where applicable.
- Verify localized resources, semantic tokens, theme selection, accessibility, native navigation and applicable manual verification.
- Review local automated and regression tests, manual evidence, exact commands and outcomes, tool versions, controlled test environment and kept documentation current. Check scoped dependency and secret scan evidence. Remote CI cannot stand in for local evidence.
- Perform independent review of the implementation commit and document findings, unresolved blockers and the owner’s acceptance. Keep an active, blocked, under-review or awaiting-acceptance task active in the workflow. Do not start another task while one occupies that slot.

Record implementation/test outcome, independent reviewer and explicit owner acceptance before moving a task to Completed. Follow the [task template](Tasks/TASK_TEMPLATE.md), [task workflow](Tasks/TASK_WORKFLOW.md) and [technical acceptance](TECHNICAL_ACCEPTANCE_SPECIFICATION.md).

## Android permission and sensitive data changes

For any dependency, SDK, target SDK, variant or feature affecting Android permissions or sensitive data, inspect the resolved graph and merged manifest, verify the smallest grant and its use on-device and across the network, and check permission denial, revocation and data deletion where applicable. Run the Gradle permission verifier for enabled variants. Update both the [permission inventory](ANDROID_PERMISSION_INVENTORY.md) and the [Google Play compliance register](GOOGLE_PLAY_COMPLIANCE_REGISTER.md) before acceptance.
