# Release Gate Specification

Use the [Outstanding Decision Register](OUTSTANDING_DECISION_REGISTER.md) and [Project Risk Register](PROJECT_RISK_REGISTER.md) to identify evidence required for each approval. The P0.10 readiness recommendation concerns review of planning and proposed deferrals. Real-user testing and production activation retain the applicable gate evidence and owner approvals.

D061 keeps implementation and activation separate. Readiness evidence and activation approval apply by capability, environment and market as applicable. Prior safety, privacy, verification, legal and market safeguards remain authoritative.

## P0.8.8 — Implementation and activation lifecycle

Maintain independent implementation and activation statuses.

### Implementation statuses

- Planned.
- Approved.
- In development.
- Implemented.
- Tested.
- Reviewed.
- Accepted.

### Activation statuses

- Disabled.
- Internal testing.
- Pilot.
- Active.
- Paused.
- Retired.

A completed implementation does not automatically authorize activation.

Require separate readiness and activation approval for:

- Public registration.
- Real-user dating.
- Market availability.
- Real biometric processing.
- Government identity verification.
- Live targeted safety screening.
- Real payment processing.
- Public Hot Match participation.
- Future dating programs.
- Production infrastructure.

Preserve all previously approved market, verification, safety, legal and privacy gates.

No real-user dating before applicable safety requirements are operational.

## Release checkpoints

| Checkpoint | Required evidence and decision |
|---|---|
| P24 | Integrated functional evidence for Android, backend, Founder Center and public website. Record open defects and applicable regression results. |
| P25 | Applicable security, privacy and performance audit evidence. Record findings and remediation, recovery and retest evidence. |
| P26 | Closed alpha scope, applicable operational controls, controlled access and separate approval for any real-user activity or protected processing. |
| P27 | Regional beta scope, P26 evidence, market readiness and explicit approval for the region and capabilities involved. |
| P28 | Android production readiness, P26/P27 evidence, verified release gates, approved market activation and explicit owner activation approval. P21 and P22 are post-launch. |

Exact thresholds, acceptance criteria, provider selection and legal clearance remain open. Sandbox billing, synthetic verification and test events confer no activation. [Market activation](MARKET_ACTIVATION_SPECIFICATION.md) · [Launch scope](LAUNCH_FEATURE_SCOPE.md).
