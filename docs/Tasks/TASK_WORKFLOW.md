# Task Workflow

D097 retains a separately authorized [reviewed Development deployment and phone-testing path](../DEVELOPMENT_WORKFLOW.md#reviewed-development-deployment-and-phone-testing) after the required local tests and independent repository-level review. Record deployed SHA and applicable Android version. Await applicable owner and testing partner device evidence and explicit owner acceptance before completion.

ChatGPT owns task planning, acceptance criteria and independent repository-level review. Codex owns authorized implementation, local testing, documentation, commits and pushes. The owner individually authorizes tasks, performs applicable manual testing and grants final acceptance. Repository-level review does not substitute for required qualified independent security, legal or compliance audits. The [final P2 approval](../P2_FINAL_APPROVAL_RECORD.md) records D095.

D073–D079 supplement vertical phase development from P3. This workflow applies only when the owner separately authorizes the implementation phase, feature where required, and individual task. D118 allows one active task or one explicitly authorized active group. Review and owner acceptance are separate.

## P0.10.3 — Mandatory task-driven development

Adopt task-driven development beginning with P3.

Development hierarchy:

1. Phase.
2. Feature.
3. Individual task.
4. Acceptance criteria.
5. Test evidence.
6. Owner acceptance.

Break each approved feature into small, independently testable tasks.

Complex features must be divided into multiple manageable tasks.

Do not attempt to complete an entire complex feature or development phase in one implementation session.

Keep at most one active task or explicitly authorized active group.

Every task requires explicit owner authorization before implementation.

Approval of a phase or feature does not automatically authorize every task within it.

Do not automatically proceed to subsequent tasks.

Prioritize correctness, maintainability, security, privacy and reliability over implementation speed.

## P0.10.4 — Task directory structure

Establish the following documentation structure:

- docs/Tasks/
- docs/Tasks/Backlog/
- docs/Tasks/In Progress/
- docs/Tasks/Completed/
- docs/Tasks/TASK_REGISTER.md
- docs/Tasks/TASK_TEMPLATE.md
- docs/Tasks/TASK_WORKFLOW.md

Use README.md placeholder files where necessary to preserve empty directories in Git.

### Backlog

Contains ordered planned tasks awaiting authorization or execution.

### In Progress

Contains the individual files for the active task or authorized group.

Tasks undergoing implementation, testing, correction, independent review or owner acceptance remain in this directory.

### Completed

Contains tasks that have satisfied all applicable acceptance requirements and received explicit owner acceptance.

Do not move a task to Completed merely because implementation or automated testing has finished.

### Task identifiers

Use stable identifiers in the following format:

- P3-T001
- P3-T002
- P4-T001
- P4-T002

Never reuse task identifiers.

Preserve task identifiers when moving or reopening task documents.

Maintain an ordered task plan for each feature.

Do not create speculative implementation tasks for unapproved phases.

The initial task register remains empty of active implementation tasks until the applicable implementation phase is authorized.

## P0.10.6 — Mandatory task lifecycle

Establish the following lifecycle:

1. Define the individual task.
2. Document scope, dependencies and acceptance criteria.
3. Obtain explicit owner authorization.
4. Move the task document from Backlog to In Progress.
5. Implement only the authorized scope.
6. Execute applicable local automated tests.
7. Execute applicable integration and regression tests.
8. Perform applicable emulator or physical-device testing.
9. Record actual results and unresolved issues.
10. Commit and push the implementation and task evidence to main.
11. Stop and await independent review.
12. Address review findings when authorized.
13. Perform required owner manual testing.
14. Obtain explicit owner acceptance.
15. Update the task record.
16. Move the accepted task document to Completed.
17. Commit and push the completion status update.
18. Stop and await authorization for the next task, unless the explicit combined-transition rule applies.

Implementation and completion-status commits must be traceable.

Never move a task to Completed before explicit owner acceptance.

If testing fails, keep the task in In Progress.

If review identifies a defect, keep the task in In Progress until the defect is resolved and retested.

Proceed to a dependent task in the active group only after the prerequisite has passing required local evidence. Stop pending dependent work if the prerequisite fails.

### Task statuses

Support:

- Planned.
- Approved.
- In Progress.
- Testing.
- Blocked.
- Awaiting Review.
- Awaiting Acceptance.
- Completed.

Folder placement and task status must remain consistent.

Blocked tasks must document the blocking issue and required resolution.

Do not silently abandon blocked tasks or begin unrelated implementation.

## P0.10.7 — Definition of completed

A task is complete only when:

- Approved implementation scope is satisfied.
- Acceptance criteria are satisfied.
- Applicable local tests pass.
- Applicable manual testing is completed.
- Affected functionality is regression-tested.
- Relevant security and privacy requirements are checked.
- Known issues and remaining risks are documented.
- Implementation is committed and pushed to GitHub.
- Independent review is completed.
- Explicit owner acceptance is recorded.

Any nonapplicable testing requirement must be identified and justified.

Failed or missing required tests prevent completion.

A feature is complete only after all required tasks and feature-level integration tests are accepted.

A phase is complete only after all required features, tasks, phase-level tests and acceptance gates are satisfied.

Implementation completion does not authorize production activation.

### Reopening completed tasks

If a defect is discovered after completion:

- Preserve the original acceptance and implementation history.
- Reopen the original task or create an explicitly linked corrective task.
- Obtain authorization before corrective implementation.
- Record the defect and affected requirements.
- Repeat applicable testing and acceptance.
- Preserve the original task identifier and historical evidence.

## Status and folder consistency

| Folder | Status | Entry or exit rule |
|---|---|---|
| [Backlog](Backlog/README.md) | Planned or Approved | Preserve ordered tasks for approved phases. Start only after explicit task authorization and after the active slot is free. |
| [In Progress](In%20Progress/README.md) | In Progress, Testing, Blocked, Awaiting Review, Awaiting Acceptance | This holds the active task or group. Corrections, retesting, independent review and pending owner acceptance keep the task here. Blocked tasks retain the slot. |
| [Completed](Completed/README.md) | Completed | Requires passing applicable validation, independent review, explicit owner acceptance and the committed status update. |

Update the [central task register](TASK_REGISTER.md) at each transition. At the implementation push, stop for independent review. If a defect needs corrective work, obtain authorization before implementing, record retests and continue waiting for owner acceptance. After acceptance, move, validate, commit and push the task record and stop for the next authorization unless the explicit combined-transition rule applies. Preserve a completed record as historical if a new corrective task is linked. Reopening the original retains its ID and previous acceptance evidence.

Use the [template](TASK_TEMPLATE.md), [vertical development workflow](../DEVELOPMENT_WORKFLOW.md) and [phase acceptance framework](../PHASE_ACCEPTANCE_FRAMEWORK.md).

## Explicitly authorized combined transitions

D106 and D118 permit closure of accepted work and implementation of the next explicitly authorized task or group in one prompt. Review and acceptance evidence remain individual.

1. Record independent review of the previous task.
2. Record explicit owner acceptance.
3. Move the accepted task to Completed.
4. Update the task register.
5. Validate closure locally.
6. Commit and push the closure.
7. Verify zero active tasks.
8. Register the next explicitly authorized task or the named group and its separate records.
9. Implement and validate only the authorized scope in dependency order. Record prerequisite evidence before dependent work.
10. Commit and push identifiable individual implementation evidence separately from closure.
11. Stop and await independent review and owner acceptance.

If closure fails, stop before registering or implementing the next task. Use separate prompts for corrections, additional requirements, unresolved blockers or missing acceptance evidence. Never infer task authorization from acceptance of the previous task.

## Risk-based grouping

Group only closely related, bounded, low-risk changes that can reasonably be reviewed together. Record the exact task IDs, risk rationale, order and any prerequisite stop conditions. Each task retains its own scope, exclusions, acceptance criteria, validation evidence, independent review and explicit owner acceptance. After implementation, keep each submitted task in In Progress as Awaiting Review until review and acceptance advance its own status. No unrelated task may run concurrently. Subsequent tasks and changes to group membership require explicit owner authorization.

Individually gate database privilege changes, destructive migrations, authentication and authorization, identity or biometric verification, safety screening, payments, moderation enforcement, sensitive-data processing, production activation and financial commitments. An explicitly authorized infrastructure group may cover provisioning and deployment. Preserve separate provisioning, exact-commit review and deployment authorization gates.
