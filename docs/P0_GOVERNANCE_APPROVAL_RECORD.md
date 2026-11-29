# P0 Governance Approval Record

D025 belongs to P0.6 Governance and administration in the revised roadmap. D026 applies it to Event Center operations through the Event Manager functional package. [Administration Specification](ADMINISTRATION_SPECIFICATION.md).

The owner approved the revised platform roles and functional access architecture on 2026-11-29. [D025](DECISION_REGISTER.md) supersedes the previous role proposal. The earlier specification listed nine staff roles plus Member, which the historical audit counted as ten entries. Operational responsibilities now use access packages. Overall P0 approval remains open.

## Platform roles and access

Each account has exactly one primary role from this closed set.

| Role | Protected authority or purpose |
|---|---|
| Founder | Exclusive authority to issue permanent bans. Assigns and revokes roles, packages and individual permissions within protected boundaries. |
| Administrator | May apply temporary suspensions and feature restrictions for up to 90 days. |
| Moderator | May apply explicitly delegated temporary suspensions and feature restrictions for up to seven days. |
| Reviewer | Performs assigned verification, review and operational work. |
| Member | Participates in dating and is ineligible for privileged staff access. |

Authorization evaluates six separate inputs: primary platform role, functional access packages, granular individual permissions, membership entitlements, verification status and account status. A package groups related individual permissions. The Founder can configure authorized packages and assign or revoke packages or individual permissions independently of role changes. Assignments support scope and temporary or permanent duration under authorization policy. Temporary delegations expire automatically.

The 15 initial packages are **Support Agent, Event Manager, Finance Manager, Auditor, Photo Reviewer, Identity Reviewer, Age Reviewer, Appeals Reviewer, Safety Reviewer, Content Reviewer, Analytics Access, Notification Manager, Localization Manager Legal Manager and Safety Screening Reviewer**. Eligible staff may hold multiple explicitly authorized packages across staff roles, subject to protected authority, separation of duties and conflict-of-interest controls. For example, a Reviewer may hold Finance Manager, Event Manager and Support Agent access simultaneously when authorized. Ordinary Member accounts are ineligible for privileged grants.

## Protected governance

Packages and direct grants cannot confer enforcement authority on their own, increase duration limits or bypass protected permissions or product commitments. Preserve independent appeals, conflict-of-interest checks, separation of duties and appropriate human review for high-impact enforcement. Staff use mandatory MFA and recent authentication for sensitive actions. The server enforces least privilege, scope, expiry and immediate revocation. Privileged activity and permission changes require tamper-resistant audit records.

Staff use separate privileged identities for administration and ordinary Member accounts for personal dating. Private conversations require authorized, evidence-scoped access. Staff access confers no administrative dating advantage.

## Founder Center

The Founder Center supports assigning primary roles, assigning multiple packages, managing granular permissions, configuring authorized packages, viewing effective permissions, managing delegation and expiry, revoking access immediately, reviewing assignment history, detecting conflicting responsibilities and auditing privileged actions. Protected authority and product commitments sit outside package configuration.

## Pending detailed specification

P0.6 records the catalog and governance defaults. Exact enforcement, package mappings, conflicts, delegation scope evaluation, emergency approvals, detailed workflows and acceptance criteria remain open. See [O10](P0_OWNER_DECISION_BRIEF.md) for remaining decisions.

## P0.6 owner approval

The owner approved P0.6.1–P0.6.7 on 2026-11-29. D025 previously recorded 14 initial packages. D035 adds Safety Screening Reviewer while preserving the role model, and D038 replaces the earlier verification numbering.

| Phase | Status | Decisions and authoritative specifications |
|---|---|---|
| P0.6.1 | Owner-approved | D035 [Functional access](FUNCTIONAL_ACCESS_SPECIFICATION.md) and [permission catalog](PERMISSION_CATALOG.md) |
| P0.6.2 | Owner-approved | D036 [Administrative authority](ADMINISTRATIVE_AUTHORITY_SPECIFICATION.md) |
| P0.6.3 | Owner-approved | D037 [Moderation and enforcement](MODERATION_ENFORCEMENT_SPECIFICATION.md) |
| P0.6.4 | Owner-approved | D038 [Verification and independent review](VERIFICATION_REVIEW_SPECIFICATION.md) and D039 [targeted screening](TARGETED_SAFETY_SCREENING_SPECIFICATION.md) |
| P0.6.5 | Owner-approved | D040 [Appeals](APPEALS_SPECIFICATION.md) and [audit accountability](AUDIT_ACCOUNTABILITY_SPECIFICATION.md) |
| P0.6.6 | Owner-approved | D041 [Founder Center](FOUNDER_CENTER_SPECIFICATION.md) |
| P0.6.7 | Owner-approved | D042 [Staff security](STAFF_SECURITY_SPECIFICATION.md) |

P0.6.8 tracks documentation reconciliation. Provider, screening-criteria, jurisdiction and implementation approvals remain separate. [Reconciliation report](P0_GOVERNANCE_RECONCILIATION_REPORT.md).
