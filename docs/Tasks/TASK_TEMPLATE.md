# [Task identifier] — [Task title]

Record applicable D092 requirements and evidence using the [engineering standards](../ENGINEERING_STANDARDS.md) and [code review checklist](../CODE_REVIEW_CHECKLIST.md).

Copy this template only within an approved implementation phase. Enter facts and evidence when available. Placeholder values confer no task authorization or acceptance. Preserve the ID if the document moves or reopens.

## P0.10.5 — Individual task documentation

Create a standard task template containing:

### Task information

- Task identifier.
- Task title.
- Parent phase.
- Parent feature.
- Execution order.
- Current status.
- Dependencies.
- Related owner decisions.
- Related protected rules.
- Owner authorization.
- Authorized group reference, dependency order and risk classification, when applicable.

### Objective and scope

- Task objective.
- Expected deliverables.
- Detailed implementation checklist.
- Explicit scope exclusions.
- Affected application surfaces.
- Database requirements.
- Backend requirements.
- Android requirements.
- Administrative requirements.
- Security and privacy requirements.
- Typed configuration and fail-closed behavior.
- Database integrity and concurrency requirements.

### Acceptance criteria

- Functional requirements.
- Expected behavior.
- Error handling.
- Authorization requirements.
- Relevant accessibility requirements.
- Relevant localization requirements.
- Regression requirements.

### Testing and evidence

- Required test commands.
- Actual executed test commands.
- Automated test results.
- Regression test results.
- Documentation changes and review record.
- Integration test results.
- Emulator or device test results.
- Manual testing results.
- Passed tests.
- Failed tests.
- Skipped tests and reasons.
- Unverified functionality.
- Screenshots or other evidence where applicable.
- Known issues.
- Remaining risks.

### Implementation records

- Changed files.
- Database migrations.
- Configuration changes.
- Implementation commit SHA.
- GitHub reference.
- Independent review findings.
- Corrections and retesting history.

### Final acceptance

- Implementation completed.
- Required local validation completed.
- Applicable manual testing completed.
- Regression checks completed.
- Independent review completed.
- Explicit owner acceptance received for this task, including when reviewed within a group.
- Completion date.
- Completion status commit reference.

Do not fabricate test evidence or owner acceptance.

## Recording guidance

Use the headings above as sections and fill in every applicable field. Mark an unrun or inapplicable check with its actual status and reason. Record authorization and acceptance with the owner, date, scope and supporting reference. Record the implementation commit and review separately from the completion-status commit. Link the completion-status commit after it exists or use the annotated Git history of the move to Completed. [Task workflow](TASK_WORKFLOW.md).
