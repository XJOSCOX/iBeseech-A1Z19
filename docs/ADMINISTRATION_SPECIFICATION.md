# Administration Specification

Status: The owner approved the five-role architecture and authority boundaries in [D025](DECISION_REGISTER.md). Detailed permissions and workflows remain open.

## Roles and functional access

Every account has one primary platform role: Founder, Administrator, Moderator, Reviewer or Member. These are the only platform roles. The Founder alone may issue permanent bans. Administrators may apply temporary suspensions and feature restrictions for up to 90 days. Moderators may apply explicitly delegated suspensions and feature restrictions for up to seven days. Reviewers perform assigned verification, review and operational work. Functional access alone confers no enforcement authority.

Initial access packages are Support Agent, Event Manager, Finance Manager, Auditor, Photo Reviewer, Identity Reviewer, Age Reviewer, Appeals Reviewer, Safety Reviewer, Content Reviewer, Analytics Access, Notification Manager, Localization Manager and Legal Manager. Each package groups granular permissions. Eligible staff can receive multiple explicitly authorized packages regardless of primary staff role, subject to protected authority, conflicts of interest and separation of duties. An authorized Reviewer can hold Finance Manager, Event Manager and Support Agent together. Member accounts cannot receive privileged access.

Keep platform role, package assignments, individual permissions, membership entitlements, verification status and account status separate. The Founder can configure packages and assign or revoke packages and individual permissions independently of role changes. Support scoped, temporary and permanent assignments. Expire temporary delegations automatically and enforce revocations immediately.

## Founder Center

Provide controls to assign primary roles and multiple packages, manage individual permissions, configure packages, view effective access, manage temporary delegations and expiry, revoke access immediately, inspect assignment history, detect conflicting responsibilities and audit privileged actions. Packages and individual grants must respect protected role and product boundaries.

Require staff MFA, recent authentication for sensitive actions, least privilege, server-side authorization and tamper-resistant auditing. Preserve independent appeals, conflict checks, separation of duties and human review for high-impact enforcement. Staff use separate privileged identities and ordinary Member accounts for personal dating. Private chat access is authorized and evidence-scoped. Staff privileges confer no dating advantage or paid safety priority.

Modules cover member management, verification, moderation, appeals, events, entitlements, billing, flags, rules, matching, notifications, localization, legal, analytics, support, audit and health. Exact permissions, access eligibility, conflicting combinations, delegation scopes, emergency access and operational workflows remain for detailed specification. See the [governance approval record](P0_GOVERNANCE_APPROVAL_RECORD.md).

Founder configuration may be authorized, versioned, validated and audited for feature allocations/limits, resets, boosts, promotional access, activation, event schedules/capacity/windows, monitoring, cancellation and announcements. It cannot override three tiers, Free, monthly-only billing, $9.99 ceiling, no ads, free safety/privacy/authorized messaging/Hot Match, no paid event priority, mutual consent, voluntary exit, adult eligibility, blocking, authorization or audit integrity. Changing confirmed USD prices or weekend session policy requires a new owner decision; regional prices/payment policies remain open. Respect existing subscription commitments. Keep infrastructure secrets outside the panel. Define approval flow, rollback, access expiry and staff coverage before launch.
