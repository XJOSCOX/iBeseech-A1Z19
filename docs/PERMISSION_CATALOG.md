# Permission Catalog

D051 adds candidate authentication and location configuration capabilities below. Existing staff role limits, scope, independent review, MFA and audit obligations govern these controls. No additional role or initial access package is created. [Founder Center Specification](FOUNDER_CENTER_SPECIFICATION.md).

D035 approves a catalog of registered staff capabilities. The stable IDs below form a planning inventory. Their candidate role eligibility, scope checks, delegation and approval mappings require review before implementation. Entries do not grant rights by themselves. D025 and D036 role limits apply to every assignment, including custom packages. Member accounts are ineligible for all entries.

D200 approves Founder-issued, explicitly scoped Administrator authority for Moderator and Reviewer appointment or removal, grant management and custom package authoring. Those grants are individually scoped and do not allow redelegation. Founder-only Administrator appointment and protected publication retain their existing boundaries. T001 registers the later domain IDs without granting or enabling their authority. [T001 implementation](Tasks/Completed/P5-T001.md)

## Requirements

- **Candidate roles** use F for Founder, A for Administrator, M for Moderator and R for Reviewer. Multiple letters list independent candidates. A grant must still be authorized, scoped, unexpired and conflict-free. A Moderator needs explicit delegation for moderation actions.
- **Sensitivity** uses O for operational, S for sensitive and H for high impact. Every capability requires a separate privileged identity and staff MFA. S and H require recent authentication within five minutes. Designated high-impact operations require independent approval under the eventual approved action matrix.
- **Delegation** uses Y for a candidate grant within explicit scope, N for nondelegable, and F for Founder assignment or expressly authorized Administrator delegation. Delegation of delegation is disabled by default. Expiry and immediate revocation apply.
- **Audit** uses R for access/action history, E for restricted evidence or export history, and C for a tamper-resistant change record with justification and applicable approvals. Avoid storing sensitive evidence in the audit log. The audit requirements are cumulative where more than one applies.
- **Conflict restrictions** use scope for need-to-know, evidence for scoped evidence and no unrelated access, case for no personal conflicts or self-review, independent for separate case/appeal/decision review as required, self for no self-assignment or elevation, publish for authorized impact review and publication separation, and financial for separation of financial duties.

| Stable capability ID | Module / package context | Description | Candidate roles | Required scope | Sensitivity | Delegation | Audit | Conflict restriction |
|---|---|---|---|---|---|---|---|---|
| overview.view | Overview | View authorized operations summary | FAMR | operational | O | Y | R | scope |
| member.view | Member Management | Read minimum member details for assigned work | FAMR | assigned case | S | Y | C | evidence |
| staff.role.assign | Staff Management | Assign or revoke Moderator and Reviewer roles | FA | global for Founder or explicitly delegated staff scope for Administrator | H | F | C | self |
| staff.admin.appoint | Staff Management | Appoint or remove Administrators | F | global | H | N | C | self |
| staff.grant.manage | Staff Management | Assign or revoke package and direct grants | FA | explicitly delegable scope | H | F | C | self |
| staff.package.draft | Staff Management | Create or edit package drafts, including later governed duplication, disabling or archiving | FA | global for Founder or explicitly delegated scope for Administrator | H | F | C | publish |
| staff.package.publish | Staff Management | Review impact and publish an authorized package version | F | global | H | N | C | publish |
| staff.effective.view | Staff Management | Preview effective access and view grant history | FAMR | authorized staff population | S | Y | R | scope |
| auth.policy.draft | Authentication configuration | Draft scoped sign-in, contact confirmation and registration settings | FAMR | authorized policy and market | H | Y | C | publish |
| auth.policy.publish | Authentication configuration | Authorize versioned settings with protected gates and lockout review | F | authorized policy and market | H | N | C | publish |
| location.policy.draft | Authentication and location configuration | Draft approved location update and discovery distance settings | FAMR | authorized region or operational policy | H | Y | C | publish |
| moderation.case.review | Moderation / Safety Reviewer | Review assigned safety or moderation case | FAMR | assigned case | S | Y | E | case |
| moderation.notice.issue | Moderation | Issue an educational notice or formal warning | AM | authorized case | S | Y | C | case |
| moderation.content.remove | Moderation / Content Reviewer | Remove violating content under protected role authority | AM | authorized case | H | Y | C | case |
| content.case.review | Moderation / Content Reviewer | Review assigned content and recommend action | FAMR | assigned case | S | Y | E | case |
| moderation.restriction.apply | Moderation | Apply authorized temporary feature restriction within role limits | FAM | authorized case | H | Y | C | case |
| moderation.suspension.apply | Moderation | Apply authorized temporary suspension within role limits | FAM | authorized case | H | Y | C | case |
| moderation.permanent-ban.issue | Moderation | Issue a permanent ban after required independent review | F | authorized case | H | N | C | independent |
| verification.photo.review | Verification / Photo Reviewer | Review authorized photo and live-video evidence | FAMR | assigned case | S | Y | E | evidence |
| verification.identity.review | Verification / Identity Reviewer | Review authorized government identity evidence | FAMR | assigned case | S | Y | E | evidence |
| verification.age.review | Verification / Age Reviewer | Review authorized age evidence | FAMR | assigned case | S | Y | E | evidence |
| screening.result.review | Safety Screening / Safety Screening Reviewer | Review assigned results and potential identity matches | FAMR | assigned case | S | Y | E | evidence |
| screening.evidence.request | Safety Screening / Safety Screening Reviewer | Request relevant additional evidence | FAMR | assigned case | S | Y | C | case |
| screening.match.dismiss | Safety Screening / Safety Screening Reviewer | Dismiss incorrect record match | FAMR | assigned case | S | Y | C | case |
| screening.enforcement.recommend | Safety Screening / Safety Screening Reviewer | Recommend restriction or permanent ban without deciding it | FAMR | assigned case | H | Y | C | independent |
| screening.dispute.review | Safety Screening / Safety Screening Reviewer | Review assigned screening dispute independently | FAMR | assigned case | H | Y | E | independent |
| appeal.case.review | Appeals / Appeals Reviewer | Review appeal and evidence independently | FAMR | assigned case | H | Y | E | independent |
| events.operations.monitor | Events / Event Manager | Monitor authorized events and aggregate statistics | FAMR | authorized event region | O | Y | R | scope |
| events.operations.manage | Events / Event Manager | Draft or operate events and reservations under approved authority | FAMR | authorized event region | S | Y | C | publish |
| events.session.cancel | Events / Event Manager | Cancel an authorized session with operational justification | FAMR | authorized event region | H | Y | C | publish |
| membership.entitlement.view | Membership | Inspect member entitlements for authorized support | FAMR | assigned case | S | Y | R | scope |
| finance.refund.authorize | Finance / Finance Manager | Authorize refund within separately approved policy | FAMR | assigned financial case | H | Y | C | financial |
| finance.records.export | Finance / Finance Manager | Export authorized financial records | FAMR | authorized financial scope | H | Y | E | financial |
| market.config.draft | Markets | Draft scoped market settings and readiness references | FAMR | authorized market | S | Y | C | publish |
| market.activation.publish | Markets | Authorize activation after documented readiness | F | authorized market | H | N | C | publish |
| localization.content.manage | Localization / Localization Manager | Manage translations and completeness | FAMR | authorized locale | S | Y | C | publish |
| localization.language.activate | Localization | Authorize language availability | F | authorized locale | H | N | C | publish |
| rules.config.draft | Rules | Draft governed rule changes | FAMR | authorized rule domain | S | Y | C | publish |
| rules.policy.publish | Rules | Authorize versioned policy within protected boundaries | F | authorized rule domain | H | N | C | publish |
| features.rollout.manage | Features | Manage authorized rollout and maintenance settings | FAMR | authorized feature and market | H | Y | C | publish |
| matching.policy.draft | Matching | Draft ranking or weight changes within approved limits | FAMR | authorized matching domain | S | Y | C | publish |
| notifications.template.manage | Notifications / Notification Manager | Manage approved templates and authorized delivery settings | FAMR | authorized channel and region | S | Y | C | publish |
| support.case.manage | Support / Support Agent | Handle assigned support cases with minimum necessary data | FAMR | assigned case | S | Y | C | case |
| analytics.aggregate.view | Analytics / Analytics Access | View approved aggregate analytics | FAMR | authorized dataset and region | O | Y | R | scope |
| legal.policy.review | Legal / Legal Manager | Review policy drafts and market compliance evidence | FAMR | authorized jurisdiction | S | Y | E | publish |
| audit.records.view | Audit / Auditor | Inspect authorized audit records | FAMR | assigned audit scope | S | Y | E | independent |
| health.status.view | System Health | View authorized health information | FAMR | operational | O | Y | R | scope |
| security.session.revoke | Security | Revoke staff sessions within authorized scope | FA | authorized staff population | H | Y | C | self |
| security.emergency.invoke | Security | Request emergency access with justification and preauthorization | FAMR | essential recovery only | H | N | C | independent |
| privacy.request.process | Privacy and data rights | Process assigned export or deletion request under approved policy | FAMR | assigned request | H | Y | C | evidence |

The Event Center specification supplies the finer-grained operations for regional capacity, reservation, reschedule and incident authority. Split the planning entries into independently assignable capabilities before implementation wherever operations require distinct scope or approval. Define exact package-to-capability mappings, conflict combinations, authorized appeal finalization and independent high-impact approvals in P2. A package can group registered capabilities only. [Functional access](FUNCTIONAL_ACCESS_SPECIFICATION.md) · [Staff security](STAFF_SECURITY_SPECIFICATION.md) · [Audit accountability](AUDIT_ACCOUNTABILITY_SPECIFICATION.md).

D276 distinguishes scoped verification decision authority from evidence read/review grants and from account or Discovery restriction authority. Future authorization changes must use registered action grants in the existing signed staff boundary and preserve recent authentication, audit, case scope, conflicts and independent review. Verification authority alone cannot impose a fraud hold or alter the validity policy. [P8.1-T001 contract](P8_1_VERIFICATION_PRIVACY_CONTRACT.md)
