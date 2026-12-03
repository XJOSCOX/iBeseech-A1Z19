# Rules Register

## Protected staff authority

[D025](DECISION_REGISTER.md) establishes exactly five primary platform roles: Founder, Administrator, Moderator, Reviewer and Member. Each account has one. Permanent bans are Founder-only. Administrator temporary suspensions and feature restrictions are capped at 90 days. Moderator suspensions and feature restrictions require explicit delegation and are capped at seven days. Reviewer work follows assigned permissions. Members cannot receive privileged access. Packages and individual grants cannot bypass these limits or override protected commitments.

Require independent appeals, conflict checks, separation of duties, staff MFA, recent authentication, least privilege, server-side enforcement, automatic delegation expiry, immediate revocation and tamper-resistant audit records. Separate privileged staff identities from personal Member accounts. Private conversation access is evidence-scoped and authorized. Staff access provides no dating advantage.

## Product rules and configuration

Status: P0.3 protected product policy owner-approved; administrative implementation and open payment policy remain for later phases.

Protected owner commitments: exactly Free, Gold and Platinum; Free $0, Gold $5.99/month and Platinum $9.99/month; monthly-only subscriptions; $9.99 maximum monthly membership price; permanently no ads; no virtual currency or individually purchased launch benefits; free safety, privacy, authorized match messaging and Hot Match; no paid Hot Match priority; mutual match consent and automatic exit of both; voluntary event exit; adult eligibility and the applicable capability-specific verification requirements under D275; blocking, authorization, mandatory-preference and administrative-audit integrity. Privacy protections in [P0_MEMBERSHIP_APPROVAL_RECORD.md](P0_MEMBERSHIP_APPROVAL_RECORD.md) are not tier-gated. No unauthorized chat access or membership disclosure.

Founder-configurable within approved bounds: feature allocations/limits, resets, boost duration, promotional access, feature flags, event schedule/time zone/duration/capacity/registration, inactivity/reconnection, monitoring, cancellation and announcements. All changes require authorization, validation, versioning, audit and rollback; pricing changes to confirmed USD amounts or the approved weekend schedule need a new owner decision. Existing subscription commitments must be respected. Regional pricing, tax treatment, refunds, cancellation, renewal and payment-processing policy await approval. Secrets stay outside the Founder panel; staff use MFA and least privilege.

D218, D235 and D243 require device-only foreground dating location, support precise and approximate permissions, and prohibit continuous background tracking and retained movement history. Set a 25-mile discovery default, with a five-mile minimum, 200-mile maximum, five-mile increments and mile or kilometer display. Member profiles are visible only to eligible authenticated members, with approximate distance bands where authorized and no disclosure of exact coordinates. Sex and gender identity representation and disclosure remain open. [Location policy](P6_LOCATION_PRIVACY_PLAN.md)

## Stable protected rules for P0.4

| Rule ID | Protected commitment | Decision |
|---|---|---|
| RUL-001 | Exactly Free $0, Gold $5.99/month and Platinum $9.99/month. Monthly billing only, $9.99 monthly ceiling and no advertisements ever. | D002–D004, D008, D018 |
| RUL-002 | Exactly five primary roles: Founder, Administrator, Moderator, Reviewer and Member. Functional access is independent of primary role and subject to protected boundaries. | D025 |
| RUL-003 | Hot Match discovery, reservations and participation are free across all three tiers. Events carry no extra participation charge or paid matchmaking priority. | D026 |
| RUL-004 | Preserve three independent regional local weekend sessions, Friday 6 PM–Saturday 2 AM, Saturday 6 PM–Sunday 2 AM and Sunday 6 PM–Monday 2 AM. Preserve the approved daylight-saving rules. | D005, D026 |
| RUL-005 | Voluntary participation and exit, independent mutual introduction acceptance and private mutual Match consent. One successful match per scheduled Hot Match session. Both exit automatically after success. | D006, D026 |
| RUL-006 | Require adult eligibility, mandatory photo verification, eligible profile, regional eligibility and good account standing before event participation. Enforce immediate blocking and safety protections. | D022, D026 |
| RUL-007 | No fabricated participants or matches, manual individual pairing, individual priority, forced consent, blocking overrides or administrative dating advantages. | D025, D026 |
| RUL-008 | Protect precise location, private decisions, private conversations and evidence. Apply visibility and mandatory preferences. Suppress aggregate statistics when privacy requires it. | D021–D022, D025–D026 |
| RUL-009 | Hot Match and Beyond Borders are required for the initial Android launch. Dating programs remain subject to separate approval, implementation, testing and activation requirements. | D023, D026, D273 |
| RUL-010 | Enforce single active event participation, no same-session reentry after success and no introduction or successful-match allowance consumption. | D026 |
| RUL-011 | Protect authorization and audit integrity. Event configuration cannot override protected commitments. | D025–D026 |

## Stable protected rules for markets and audiences

RUL-001 continues to protect pricing and the permanent no-advertising policy. RUL-003 protects no paid event matchmaking priority. RUL-006 protects age and photo verification before events. RUL-008 protects mandatory preferences and event privacy. The following IDs extend these protections platform-wide where applicable.

| Rule ID | Protected commitment | Decision |
|---|---|---|
| RUL-012 | Require age 18+ with no platform-imposed maximum age. Under D275 apply the reciprocal Discovery matrix and retain photo verification for capabilities where required. | D022, D029, D275 |
| RUL-013 | Inclusive platform eligibility. Respect voluntary personal dating preferences and never silently override mandatory preferences. | D029 |
| RUL-014 | Each market remains Disabled until documented readiness and market-specific legal review support independent activation approval. | D027, D030, D032, D034 |
| RUL-015 | Preserve applicable safety reporting, appeals, cancellation, data export and deletion access during market suspension, restriction or retirement. | D030 |
| RUL-016 | Prohibit unauthorized sensitive-data collection and automatic contact-list uploads. | D022, D033–D034 |
| RUL-017 | Validate and version market configuration and preserve tamper-resistant audit records for configuration and activation. | D025, D030 |
| RUL-018 | Prohibit fabricated members or engagement, including fabricated event participants and matches. | D026, D034 |
| RUL-019 | Prohibit misleading compatibility or relationship guarantees. | D029, D034 |
| RUL-020 | Preserve $0 Free, $5.99 USD/month Gold and $9.99 USD/month Platinum as the approved base prices. Regional prices and currency/tax policies require separate approval. | D003, D008, D018, D033 |

Use existing role and access controls in D025. Market configuration cannot override membership, safety, eligibility, privacy or applicable legal requirements.

## Stable protected rules for P0.6

| Rule ID | Protected commitment | Decision |
|---|---|---|
| RUL-021 | Deny staff access by default. Separate the six authorization inputs, protect Member accounts from staff privileges, enforce registered capabilities and prevent grants or custom packages from widening protected authority. | D025, D035–D036 |
| RUL-022 | Founder alone issues permanent bans. Administrators apply temporary restrictions and suspensions up to 90 days. Explicitly delegated Moderators have a seven-day limit. Reviewers have no independent enforcement. Prevent circumvention through repeated extensions. | D025, D036–D037 |
| RUL-023 | Level 0 is Unverified. Level 1 requires free photo and live video verification. Level 2 is free Identity Verified and optional by default. Only genuine verification creates badges. Discovery admits eligible 0/0 and 1/2-cohort pairs under D275. Contact confirmation is separate. | D038, D275 |
| RUL-024 | Targeted screening is internal, free and subject to applicable lawful policy. Incomplete screening is never clearance. An automated or unconfirmed match alone cannot warrant a permanent ban. No paid verification or safety priority. | D022, D038–D039 |
| RUL-025 | Preserve independent review and free appeals. Designated high-impact cases require two independent reviewers. The original decision-maker cannot solely adjudicate a permanent-ban appeal. | D038–D040 |
| RUL-026 | Protect verification and screening evidence against unnecessary collection, access, disclosure, sale, unrelated advertising or AI training use and excessive retention. | D022, D038–D039 |
| RUL-027 | Preserve mandatory staff MFA, recent authentication, separate privileged identities, immediate revocation and bounded, audited emergency access. | D025, D042 |
| RUL-028 | Protect audit history from arbitrary alteration or erasure. Configuration publication and rollback preserve audit records, protected safety and existing subscription commitments. | D040–D042 |
| RUL-029 | Preserve appropriate restriction details, appeals, safety reporting, cancellation, export, deletion and support during enforcement. | D030, D037, D040 |

Where RUL-006 and RUL-012 require photo verification, use D038 Level 1 Photo Verified. D275 defines the Discovery cohort policy. Protect the standing Hot Match schedule and confirmed pricing from ordinary configuration changes.

## Stable protected application rules

| Rule ID | Protected commitment | Decision |
|---|---|---|
| RUL-030 | Android can launch independently of iOS and member web dating. All clients apply shared server authority. | D043, D052 |
| RUL-031 | The three primary member methods are passwordless email OTP, Google and phone SMS OTP. Keep passkeys, MFA and recovery in their separate security roles. D129 originally scoped Development passwords to fixed testers. D171 supersedes that admission restriction with separately activated configurable Development registration and a configured initial ceiling of two. D157 sequences password before Google and defers verified OTP and password retirement to a mandatory pre-Production milestone outside P4 completion. Production remains passwordless. D172 uses effective backend availability for button visibility. | D044,D129,D157,D171,D172 |
| RUL-032 | Provide legal documents before authentication, record versioned acknowledgment after successful authentication, and distinguish required agreement, privacy acknowledgment and optional cookie consent. | D044 |
| RUL-033 | Create a new account only after successful authentication and eligibility and registration checks. Keep existing sign-in independent of new registration. Require ownership proof for linking. | D044, D051 |
| RUL-034 | Configure phone sign-in separately from phone confirmation. Production email and phone confirmation requirements apply at their approved gates. Phone confirmation deferral applies only to authorized development test accounts. | D044, D051, D053 |
| RUL-035 | Prevent incomplete profile publication, enforce reciprocal Discovery eligibility and preserve capability-specific Level 1 gates, Level 2 optionality and protected access for restricted accounts. | D038, D044–D045, D275 |
| RUL-036 | Use foreground location with manual fallback. Protect precise location, separate physical and selected locations, enforce tier and regional boundaries, and prohibit background and continuous tracking. | D045 |
| RUL-037 | Use a separate secured Founder Center and enforce settings and staff permissions on the server. Keep credentials outside administrative interfaces. | D025, D042, D051 |
| RUL-038 | Isolate four environments. Limit development activity to authorized accounts and synthetic or sandbox scenarios. Synthetic accounts cannot appear as genuine production members. | D053 |
| RUL-039 | Separate promotional consent from essential communications, protect lock-screen privacy and keep private dating data outside the publicly indexed site. | D049–D050 |

## Stable roadmap rules

| Rule ID | Protected operating commitment | Decision |
|---|---|---|
| RUL-040 | Applicable implementation phases deliver integrated database, backend and authorization, Android and Founder Center work with safeguards, local tests, documentation and independent review. Android and staff shells start at P3. | D054–D055, D059 |
| RUL-041 | Respect approved predecessor dependencies. P21 iOS and P22 member web are post-P28, and do not gate Android launch. | D055–D056 |
| RUL-042 | Introduce server-side entitlement architecture and applicable enforcement during foundation work. Payment processing and billing activation retain separate gates. | D055 |
| RUL-043 | Validate locally and record actual commands, outcomes, skips and risks. GitHub Actions supplement local tests. Destructive production migrations require separate authorization. | D060, D062 |
| RUL-044 | Track implementation and activation separately. Apply applicable operational safety, privacy, legal, market and explicit activation approvals before real-user activity. | D061 |
| RUL-045 | Preserve protected rules, limit work to the approved phase, commit intended changes to main, push after local validation and report evidence and full SHA. | D062 |

## Stable consolidation rules

| Rule ID | Protected operating commitment | Decision |
|---|---|---|
| RUL-046 | Enforce the approved documentation hierarchy. Protected changes require formal owner approval. Preserve competing source references and escalate unresolved active conflicts. | D066 |
| RUL-047 | Preserve dated decision and audit evidence and keep actionable unresolved decisions linked to their sources and gates. Consolidation does not close a decision. | D063,D065 |
| RUL-048 | Separate proposed acceptance criteria, configuration ranges and risk mitigations from observed implementation evidence and approval. | D067–D069 |
| RUL-049 | Keep P0.10 final owner approval and subsequent phase authorization separate from P0.9 readiness recommendations. | D070 |

## Stable final-planning and task rules

| Rule ID | Protected operating commitment | Decision |
|---|---|---|
| RUL-050 | Final P0 planning acceptance closes only OD-056 and preserves prior approvals, 55 open deferrals and separate phase and activation gates. | D071–D072 |
| RUL-051 | From P3, split approved features into independently testable tasks. Keep one active implementation task or explicitly authorized risk-based group. Each task retains explicit authorization, scope, validation, independent review and acceptance. Stop dependent work on prerequisite failure and obtain explicit approval for further work. | D073–D074,D079,D118 |
| RUL-052 | Use stable task IDs, consistent folders and actual evidence. Keep tasks active through failures, corrections, independent review and pending acceptance. Preserve identity and evidence when reopening. | D074–D078 |
| RUL-053 | Require applicable local and manual tests, regression and safeguard checks, implementation push, independent review and explicit owner acceptance before Completed. Commit and push the acceptance status separately. | D075–D079 |
| RUL-054 | Document the purpose, usage and cost, limits, security/privacy and alternatives of paid services. Obtain explicit owner approval before paid commitments or activation. No real payment collection follows from final planning approval. | D080 |

## Restricted Development and registration capacity

| Rule ID | Protected operating commitment | Decision |
|---|---|---|
| RUL-055 | Maintain one primary restricted hosted Development environment initially for the owner test account and the testing partner account under D097. D293 authorizes capped normal P8.2 registration with private APK distribution, tester acknowledgement and adult eligibility. Keep local automated validation, independently reviewed deployment, non-sensitive content, actual scoped functionality and separate infrastructure, privacy, security and financial gates. No public registration or authentication bypass. | D097,D293 |
| RUL-056 | Enforce global new-member capacity server-side in PostgreSQL using the lower of environment maximum and authorized operational limit. Preserve other registration and activation gates, the owner-authorized Development cap under D293, and existing-account continuity. Reject invalid or unverifiable admission state. No automatic removal of accounts or unapproved waitlist. | D098,D293 |
