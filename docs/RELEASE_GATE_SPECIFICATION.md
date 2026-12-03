# Release Gate Specification

Final P0 acceptance is a planning decision. All markets and real-user operations remain Disabled. Phase and task acceptance do not approve production activation or financial commitments. D080 governs paid-provider approval below. [Final approval](P0_FINAL_APPROVAL_RECORD.md).

Use the [Outstanding Decision Register](OUTSTANDING_DECISION_REGISTER.md) and [Project Risk Register](PROJECT_RISK_REGISTER.md) to identify evidence required for each approval. The P0.10 readiness recommendation concerns review of planning and proposed deferrals. Real-user testing and production activation retain the applicable gate evidence and owner approvals.

D061 keeps implementation and activation separate. Readiness evidence and activation approval apply by capability, environment and market as applicable. Prior safety, privacy, verification, legal and market safeguards remain authoritative.

D213 adds a planned backend release identification procedure to P6-T001. Track version and build with the release artifact. A new backend release increments the build once. An explicit release decision is required to change the version. [P6 release identification procedure](P6_PROPOSED_IMPLEMENTATION_ROADMAP.md#backend-release-identification)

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
- Public Hot Match and Beyond Borders participation.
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
| P28 | Android production readiness, P26/P27 evidence, verified release gates, [P18.1 launch acceptance](LAUNCH_FEATURE_SCOPE.md#dating-program-launch-acceptance), approved market activation and explicit owner activation approval. Before Production launch, D157 requires verified email OTP, approved password credential and grant retirement, and password session revocation. P21 and P22 are post-launch. |

Exact thresholds, acceptance criteria, provider selection and legal clearance remain open. Sandbox billing, synthetic verification and test events confer no activation. [Market activation](MARKET_ACTIVATION_SPECIFICATION.md) · [Launch scope](LAUNCH_FEATURE_SCOPE.md).

## P0.10.10 — Financial authorization

Before provisioning or activating a paid service, document:

- Service purpose.
- Provider.
- Required capabilities.
- Free-tier limitations.
- Estimated monthly cost.
- Expected usage.
- Potential usage-based charges.
- Security and privacy implications.
- Available alternatives.
- Migration or cancellation considerations.
- Required owner authorization.

Do not activate paid infrastructure, verification services, SMS services, email services or other paid providers without explicit owner approval.

Do not make financial commitments on behalf of the owner.

Do not activate real payment collection.

Preserve protected membership pricing.

Financial viability, operating costs and funding decisions remain subject to their applicable approval boundaries.

## D275 verification and Discovery release evidence

Before launch, prove adult and account eligibility, reciprocal Discovery cohorts, truthful public badges and capability-specific verification gates with integrated Android and backend evidence. P8.1 architecture, P8.2 invited Development acceptance and synthetic evidence confer no Production clearance or live proof-processing authority. P12 delivers real verification processing subject to separate provider, consent, legal, privacy and security review. Preserve applicable photo verification requirements beyond Discovery, the independent market and activation gates, and the P18.1 launch requirements. [P8.1 plan](P8_1_VERIFICATION_ELIGIBILITY_PLAN.md)

D276 adds verification lifecycle and continuity evidence to the D275 launch checks. Demonstrate effective revocation, expiry boundaries, protected configuration, truthful badges and approved handling of existing connections before applicable Production activation. P12 provider evaluation, security and privacy review, legal clearance and rollout approval remain separate. [P8.1-T001 contract](P8_1_VERIFICATION_PRIVACY_CONTRACT.md)

D284 adds the restricted P8.4 member-data transition after P8.3 and before P9. Production operating standards apply to the restricted hosted real-member environment from that point. Public Production readiness, market activation, provider processing and all outstanding launch requirements retain their separate gates. [P8.4 workflow](DEVELOPMENT_WORKFLOW.md#p84-real-member-transition-and-development-cleanup)

## D308 Android distribution

Review the exact signed Android artifact and resolved SDK graph before production distribution. Require the merged permission check, artifact permission comparison, independent P25 security review, owner-reviewed privacy and Data Safety declarations, account deletion evidence, child safety and minor restriction evidence, and current policy review against the exact target SDK. Record evidence and remaining gates in the [Google Play compliance register](GOOGLE_PLAY_COMPLIANCE_REGISTER.md).
