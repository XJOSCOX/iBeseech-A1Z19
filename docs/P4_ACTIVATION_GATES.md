# P4 Activation Gates

D153 approves planning only. P4 remains Planned. The P3 baseline has disabled public registration, two authorized Development testers, twelve Disabled markets, a local-only Founder Center and disabled Android Production. Preserve D129 method order and passwordless Production. Each sensitive operation requires its own explicit authority and evidence. D106 and D118 remain in force. [Proposed tasks](P4_PROPOSED_TASK_INVENTORY.md).

## Approval checkpoints

| Gate | Evidence required before approval |
|---|---|
| Isolated implementation | Owner approval of an individual task scope and dependencies. Provider feasibility for dependent components, synthetic fixtures and disabled live settings. No authority for hosted operations. |
| Database migration execution | Separate approval of exact reviewed migration, target, checksum/revision, role and grants, recovery and rollback, local rehearsal and expected RLS. Runtime credentials cannot execute migrations. |
| Provider configuration changes | Explicit approval of each project, setting or hook, configuration diff, reversibility, eligible plan, effective direct-access constraints and protected disabled methods. Keep secrets out of review evidence. Disallow implicit activation through settings changes. |
| Hosted backend deployment | Exact approved commit and disabled/approved method configuration, healthy rollout and known-good rollback. D149 is limited to the previous P3 revision. Keep Auto-Deploy Off and exact-SHA guard. Verify actual deployed revision and bounded health responses. Renew approval for later candidate revisions. |
| Actual account provisioning | Explicit authorization for the two approved Development identities only, immutable subject binding, audited provisioning and test scope, atomic capacity and approved consent ordering, provider/app consistency and cleanup controls. Separate identity provisioning and application admission. No public signup. |
| Restricted Development password activation and first actual request | Distinct activation approval after provider and backend independently enforce allowlist, direct-access constraints, method availability and environment restrictions. Prove signup and anonymous denial, recovery restrictions, tested session controls, trusted client attribution and endpoint-specific abuse controls. Satisfy RISK-025 and operational evidence gates. Confirm on approved Development only. |
| Verified OTP transition | Separate implementation and activation approvals, compatible provider and email delivery, observed approved OTP expiration, cooldown, attempt limit and single-use behavior, safe account continuity and verified password grant retirement and affected session revocation. Approve SMTP and deployment separately where required. |
| Google activation | Accept verified email OTP first. Separately approve Google configuration, verified issuer and claim mapping, linking, exact deploy and activation. Require bounded scoped validation and safe rollback. |
| Tester expansion | Separate owner approval after the relevant security, device, privacy, staffing and operational gates. Capacity is not an expansion authorization. |
| Final P4 acceptance | Task evidence, regression and lifecycle coverage, independent review and explicit owner acceptance of scoped environment and method outcomes. No authority for public registration, Production or Founder Center hosting follows from phase acceptance. |

## Fail-closed stop conditions

Stop the affected operation if the approved provider or project cannot deny an unauthorized identity or method, if direct provider access escapes the controls, if signup or recovery can provision an unapproved identity, if a required migration or deploy revision differs, or if eligibility, revocation or capacity cannot be verified. Use the approved recovery or rollback procedure only under its own authority. Preserve evidence without credentials, identify the exact decision or capability gap and return it to the owner. Do not substitute UI controls for enforcement.

## Carry-forward boundaries

The startup session deadline evidence relates to the P3 hosted candidate, and future session behavior needs separate proof. Preserve provider-edge limits, trusted attribution, auth-specific throttles, the displayed versus enforceable legal distinction, direct deployed-session verification and provider-internal TLS uncertainty. Continue extended monitoring, privileges/migration verification, physical-phone testing and qualified legal and linguistic review where required. Preserve dependency and licensing review, asset rights, AUD-001–003, RISK-025 and the findings and decision register. P4 has no activation authority for payment, market, biometric, privileged Founder Center or Production functionality. [P4 plan](P4_IMPLEMENTATION_PLAN.md) · [P4 security prerequisites](P4_AUTHENTICATION_SECURITY_PREREQUISITES.md) · [Residual findings](P3_SECURITY_FINDINGS_REGISTER.md#residual-requirements-after-d150-closure).
