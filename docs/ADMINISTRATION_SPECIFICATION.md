# Administration Specification

Build the separate Founder Center incrementally from P3, with relevant controls alongside each feature. P4 configuration work preserves protected D025 authority. The P5 authorization foundation applies before release of privileged operations. Review the P4/P5 delivery boundary during P2. [Phase Dependency Matrix](PHASE_DEPENDENCY_MATRIX.md) · [Founder Center](FOUNDER_CENTER_SPECIFICATION.md).

D051 places staff administration in a separate secured web application, outside initial Android dating. Founder Center authentication controls are enforced server-side within the five-role and 15-package model. Separate sign-in, contact confirmation and registration toggles and prevent lockout. Provider secrets remain outside the interface. [Founder Center Specification](FOUNDER_CENTER_SPECIFICATION.md).

D035–D042 approve custom access packages, protected enforcement and delegation, verification and screening review, appeals, audited configuration and staff security. The five D025 roles and approved Event Center authority apply. See the [Founder Center modules](FOUNDER_CENTER_SPECIFICATION.md), [Permission Catalog](PERMISSION_CATALOG.md) and [Administrative Authority Specification](ADMINISTRATIVE_AUTHORITY_SPECIFICATION.md).

Under D030, Founder Center controls approved markets and capabilities, approved legal versions, provider and payment availability, support coverage and promotion settings. Under D028 it manages language activation, localization and translation completeness. Apply D025 roles, granular permissions and functional packages, including scoped Localization Manager and Legal Manager access. Member accounts remain ineligible for privileged access. Validate and version configuration and maintain tamper-resistant audit records. Document readiness and obtain separate activation approval before enabling a market. Exact assignment scopes and workflows remain open. [Market Activation Specification](MARKET_ACTIVATION_SPECIFICATION.md) · [Localization Specification](LOCALIZATION_SPECIFICATION.md).

Status: The owner approved the five-role architecture and authority boundaries in [D025](DECISION_REGISTER.md). Detailed permissions and workflows remain open.

## Roles and functional access

Every account has one primary platform role: Founder, Administrator, Moderator, Reviewer or Member. These are the only platform roles. The Founder alone may issue permanent bans. Administrators may apply temporary suspensions and feature restrictions for up to 90 days. Moderators may apply explicitly delegated suspensions and feature restrictions for up to seven days. Reviewers perform assigned verification, review and operational work. Functional access alone confers no enforcement authority.

The 15 initial access packages are Support Agent, Event Manager, Finance Manager, Auditor, Photo Reviewer, Identity Reviewer, Age Reviewer, Appeals Reviewer, Safety Reviewer, Content Reviewer, Analytics Access, Notification Manager, Localization Manager, Legal Manager and Safety Screening Reviewer. Each package groups granular permissions. Eligible staff can receive multiple explicitly authorized packages regardless of primary staff role, subject to protected authority, conflicts of interest and separation of duties. An authorized Reviewer can hold Finance Manager, Event Manager and Support Agent together. Member accounts cannot receive privileged access.

Keep platform role, package assignments, individual permissions, membership entitlements, verification status and account status separate. The Founder can configure packages and assign or revoke packages and individual permissions independently of role changes. Support scoped, temporary and permanent assignments. Expire temporary delegations automatically and enforce revocations immediately.

## Founder Center

Provide controls to assign primary roles and multiple packages, manage individual permissions, configure packages, view effective access, manage temporary delegations and expiry, revoke access immediately, inspect assignment history, detect conflicting responsibilities and audit privileged actions. Packages and individual grants must respect protected role and product boundaries.

Require staff MFA, recent authentication for sensitive actions, least privilege, server-side authorization and tamper-resistant auditing. Preserve independent appeals, conflict checks, separation of duties and human review for high-impact enforcement. Staff use separate privileged identities and ordinary Member accounts for personal dating. Private chat access is authorized and evidence-scoped. Staff privileges confer no dating advantage or paid safety priority.

Modules cover member management, verification, moderation, appeals, events, entitlements, billing, flags, rules, matching, notifications, localization, legal, analytics, support, audit and health. The catalog and approved policies govern planning. Technical enforcement, exact permission mappings, workflows and approval scopes remain for detailed specification. See the [governance approval record](P0_GOVERNANCE_APPROVAL_RECORD.md).

Founder configuration may be authorized, versioned, validated and audited for feature allocations/limits, resets, boosts, promotional access, activation, event schedules/capacity/windows, monitoring, cancellation and announcements. It cannot override three tiers, Free, monthly-only billing, $9.99 ceiling, no ads, free safety/privacy/authorized messaging/Hot Match, no paid event priority, mutual consent, voluntary exit, adult eligibility, blocking, authorization or audit integrity. Changing confirmed USD prices or weekend session policy requires a new owner decision; regional prices/payment policies remain open. Respect existing subscription commitments. Keep infrastructure secrets outside the panel. Define approval flow, rollback, access expiry and staff coverage before launch.

## P0.4.8 — Event administration and monitoring

Use the approved five-platform-role architecture and independently assignable Event Manager functional access.

Do not create an Event Manager platform role.

Event Center modules:

- Overview.
- Live Operations.
- Event Calendar.
- Regional Management.
- Reservations.
- Matchmaking Monitor.
- Program Management.
- Incident Management.
- Announcements.
- Analytics.
- Event History.
- Audit History.
- Configuration.

Support individually assignable permissions for monitoring, event drafts, authorized publication, reservations, capacity, regional sessions, pausing, resuming, cancellation, authorized rescheduling, incidents, announcements, analytics and report exports.

Separate regional, multi-region and global authority.

Sensitive interventions require recent authentication, operational justification, confirmation and tamper-resistant audit records.

Founder configuration supports authorized:

- Regional activation.
- Capacity.
- Schedule generation horizon.
- Reservation windows.
- Introduction acceptance duration.
- Reconnection duration.
- Inactivity thresholds.
- Pairing cutoff.
- Compatibility weights.
- Abuse cooldowns.
- Privacy-protected statistics.

Approved defaults remain authoritative until configuration ranges and change policies are approved.

Configuration must be validated, versioned and audited.

Protected commitments cannot be overridden through ordinary configuration:

- Permanent approved weekend schedule.
- One successful match per Hot Match session.
- Free Hot Match participation.
- No paid matchmaking priority.
- Mutual consent.
- Mandatory safety and privacy safeguards.

Monitor:

- Active and waiting participants.
- Average, median and 95th-percentile waiting time.
- Introduction acceptance.
- Conversation initiation.
- Mutual match rates.
- Conversation duration.
- Queue abandonment.
- Disconnection and reconnection rates.
- Aggregated safety reports.
- Matchmaking errors.
- Regional capacity.

Support operational alerts for congestion, low availability, degradation, connection failures, capacity, safety incidents, scheduling failures, suspicious activity, notification failures and recovery failures.

Generate post-session operational reports containing aggregate performance, incidents, recovery outcomes, safety statistics and administrative interventions.

No private messages, confidential match selections or unnecessary personal information in operational reports.

Prohibit:

- Manual individual pairing.
- Individual matchmaking priority.
- Artificial participants.
- Forced acceptance or matches.
- Unauthorized private conversation access.
- Blocking overrides.
- Administrative dating advantages.
- Audit history alteration.

Exact permissions, configuration ranges, alert thresholds and retention remain pending.

Event Manager is the D025 functional access package. Exact individual permissions and scopes remain open. The five platform roles, protected enforcement authority, independent review, staff MFA and separation of identities apply to every Event Center operation.

## Location Management

D297 adds a dedicated versioned Location Management surface. Follow the [P8.2-T002 Location Management contract](P8_2_T002_LOCATION_MANAGEMENT_CONTRACT.md) for defaults, ranges and protected invariants. Reuse signed staff authority, draft, validation, synthetic preview, publication, audit and rollback. Onboarding Management shares supported presentation and published defaults without creating independent account location state. Discovery Management continues to own radius and paid slot policy.
