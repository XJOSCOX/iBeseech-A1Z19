# Phase Acceptance Framework

D106 and D118 allow closing accepted work and starting the next explicitly authorized task or group in one prompt. Record, validate, commit and push closure, then verify zero active tasks before registration. Stop if closure or a prerequisite fails. Acceptance never authorizes later work. The closure and implementation evidence remain separate commits. [Combined-task sequence](Tasks/TASK_WORKFLOW.md#explicitly-authorized-combined-transitions).

P2 [readiness assessment](P2_READINESS_ASSESSMENT.md) and [technical acceptance specification](TECHNICAL_ACCEPTANCE_SPECIFICATION.md) provide the current design evidence and planned tests. Final P2 acceptance is recorded under D093. D099 and D100 record separate approval for P3 and [P3-T001](Tasks/Completed/P3-T001.md). D102 records completion of that task after repository-level review and explicit owner acceptance. The two gates remain separate for future tasks.

From P3, accept required tasks before accepting their feature, then accept required features, phase tests and gates before closing the phase. Each task needs local evidence, independent review and recorded owner acceptance. [Task workflow](Tasks/TASK_WORKFLOW.md) · [Task template](Tasks/TASK_TEMPLATE.md).

Use the [Requirements Traceability Matrix](REQUIREMENTS_TRACEABILITY_MATRIX.md) for planned verification and the [Outstanding Decision Register](OUTSTANDING_DECISION_REGISTER.md) for unapproved criteria and blocking evidence. P0.9 audit evidence applies to documentation. Application implementation, tests and activation require separate records.

Use this framework to document each phase under D054, D060, D061 and D062. P2 and applicable later approvals define measurable acceptance criteria, owners, test protocols and operational thresholds.

## P0.8.7 — Local testing strategy

Require applicable local testing before every implementation commit.

Testing categories:

- Unit tests.
- Database integration tests.
- API integration tests.
- Android native tests.
- Android emulator tests.
- End-to-end workflows.
- Authorization tests.
- Membership entitlement tests.
- Privacy tests.
- Security tests.
- Abuse prevention tests.
- Regression tests.
- Database migration tests.
- Localization tests.
- Accessibility tests.
- Performance tests where applicable.

Every phase report must identify:

- Actual test commands.
- Passed tests.
- Failed tests.
- Skipped tests.
- Reasons for skipped tests.
- Unverified functionality.
- Remaining risks.

Never claim that tests ran when they did not.

GitHub Actions may supplement local testing but must not replace it.

Document migration validation and recovery procedures.

Destructive production migrations require separate authorization.

## Phase evidence record

| Record field | Required content |
|---|---|
| Scope and approval | Phase ID, explicit authorized scope, approver, applicable specification revisions, predecessor completion and approved acceptance criteria |
| Deliverables | Changed files and applicable database migrations, backend/API and authorization, Android screens, Founder Center, privacy and security, and documentation |
| Local validation | Actual commands, environment and fixture scope, results including failures and skips, reasons, unverified functions, risks and recovery evidence where applicable |
| Commit and independent review | Full commit SHA, push status, reviewer and review outcome, follow-up and acceptance decision |
| Activation | Separate implementation and activation statuses, applicable environment and market evidence, restrictions and any explicit activation approval |
| Handoff | Outstanding decisions, blockers and authorized next phase |

A phase is accepted when its authorized criteria, applicable tests, reviews and documentation are complete and acceptance is recorded. Stop at the phase boundary. Track readiness and activation separately. [Workflow](DEVELOPMENT_WORKFLOW.md) · [Release gates](RELEASE_GATE_SPECIFICATION.md).

## Android Production acceptance under D308

P28 requires signed artifact permission evidence and current Google Play approval and declaration evidence covering Data Safety, privacy and consent, account deletion, SDKs, child safety and minor access. P25 verifies the implemented data boundary. See the [Google Play compliance register](GOOGLE_PLAY_COMPLIANCE_REGISTER.md).
