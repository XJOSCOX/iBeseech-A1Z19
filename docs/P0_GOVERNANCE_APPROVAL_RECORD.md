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

The initial packages are **Support Agent, Event Manager, Finance Manager, Auditor, Photo Reviewer, Identity Reviewer, Age Reviewer, Appeals Reviewer, Safety Reviewer, Content Reviewer, Analytics Access, Notification Manager, Localization Manager and Legal Manager**. Eligible staff may hold multiple explicitly authorized packages across staff roles, subject to protected authority, separation of duties and conflict-of-interest controls. For example, a Reviewer may hold Finance Manager, Event Manager and Support Agent access simultaneously when authorized. Ordinary Member accounts are ineligible for privileged grants.

## Protected governance

Packages and direct grants cannot confer enforcement authority on their own, increase duration limits or bypass protected permissions or product commitments. Preserve independent appeals, conflict-of-interest checks, separation of duties and appropriate human review for high-impact enforcement. Staff use mandatory MFA and recent authentication for sensitive actions. The server enforces least privilege, scope, expiry and immediate revocation. Privileged activity and permission changes require tamper-resistant audit records.

Staff use separate privileged identities for administration and ordinary Member accounts for personal dating. Private conversations require authorized, evidence-scoped access. Staff access confers no administrative dating advantage.

## Founder Center

The Founder Center supports assigning primary roles, assigning multiple packages, managing granular permissions, configuring authorized packages, viewing effective permissions, managing delegation and expiry, revoking access immediately, reviewing assignment history, detecting conflicting responsibilities and auditing privileged actions. Protected authority and product commitments sit outside package configuration.

## Pending detailed specification

Define the permission catalog, package contents and access eligibility, conflicting permission combinations, delegation scopes, emergency access, and operational workflows. Include assignment, revocation, appeals, evidence access and auditing workflows. See [O10](P0_OWNER_DECISION_BRIEF.md) for remaining decisions.
