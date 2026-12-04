# Founder Center Specification

D098 adds the authorized operational registration capacity section under P5. The environment maximum is read-only. D293 and D326 authorize ordinary hosted Development admission at a ceiling of 20. D087/AUD-001 remain in force. [Registration capacity specification](REGISTRATION_CAPACITY_SPECIFICATION.md).

D041 approves the module inventory and governance of configurable rules. D025 and D035–D042 set authority boundaries. See the [permission catalog](PERMISSION_CATALOG.md) and [staff security](STAFF_SECURITY_SPECIFICATION.md).

## P0.6.6 — Founder Center and configurable rules

Document administrative modules:

- Overview.
- Member Management.
- Staff Management.
- Moderation.
- Verification.
- Safety Screening.
- Appeals.
- Events.
- Membership.
- Finance.
- Markets.
- Localization.
- Rules.
- Features.
- Matching.
- Notifications.
- Support.
- Analytics.
- Legal.
- Audit.
- System Health.
- Security.
- Privacy and data-rights operations.

Classify platform rules into:

1. Protected rules.
2. Governed business rules.
3. Operational settings.
4. Infrastructure settings.

Support authorized configuration of:

- Registration availability.
- Membership feature allocations and limits.
- Authorized promotions.
- Discovery ranking.
- Matching weights.
- Messaging rate limits.
- Abuse thresholds.
- Event capacity and operational timing.
- Moderation presets.
- Verification workflows.
- Approved verification and screening providers.
- Market activation.
- Language activation.
- Notification templates.
- Referral controls.
- Feature flags.
- Staged rollouts.
- Maintenance controls.

Configuration lifecycle:

1. Draft.
2. Validate.
3. Review impact.
4. Authorize.
5. Publish.
6. Monitor.
7. Roll back where appropriate.

Require versioned configurations and audit records.

Rollback cannot erase history, undo protected safety actions or improperly remove existing subscription commitments.

Exact configurable ranges remain pending approval. Do not treat illustrative interface slider ranges as approved policy.

### Protected commitments

Preserve:

- Exactly five platform roles.
- Exactly three membership tiers.
- Free membership availability.
- Free $0, Gold $5.99/month and Platinum $9.99/month.
- Monthly billing only.
- $9.99 USD base membership ceiling.
- Permanent no-advertisement policy.
- Minimum age of 18.
- Mandatory Level 1 verification.
- Optional Level 2 by default.
- Free verification and safety screening.
- Free essential safety and privacy.
- Free authorized text messaging.
- Free Hot Match participation.
- No paid event matchmaking priority.
- Mutual consent.
- Voluntary event exit.
- Blocking protections.
- Independent appeals.
- Mandatory staff MFA.
- Audit integrity.
- No fabricated participants or matches.
- No unauthorized private conversation access.
- No administrative dating advantage.

Confirmed subscription prices and the standing Hot Match schedule require formal owner-approved changes.

Infrastructure credentials, encryption keys, payment secrets, OAuth secrets, storage credentials, signing keys and deployment secrets remain outside the Founder Center.

## P0.7.9 — Founder Center and staff administration

Establish a separate secured web administration application.

D087 supersedes the previous predictable-subdomain proposal. Use the [Private Administration Gateway](PRIVATE_ADMINISTRATION_GATEWAY.md) with a privately configured path under ibeseech.com and a separate application. Hosted privilege remains gated on same-origin security review. See the [Founder Center architecture](FOUNDER_CENTER_ARCHITECTURE.md).

Do not include staff administration inside the ordinary Android dating application at launch.

Preserve exactly five platform roles and 15 initial functional access packages.

Display only authorized administrative modules and actions.

Include all approved P0.6 administration modules plus authentication configuration.

### Authentication configuration

Founder Center must support independently controlled:

- Email sign-in availability.
- Google sign-in availability.
- Phone sign-in availability.
- Email confirmation requirements.
- Phone confirmation requirements.
- Automatic new-account registration.
- Public registration.
- Invitation-only registration.
- Authorized test-account access.
- Regional registration availability.
- Member MFA settings within approved policy.
- Staff authentication policies within protected requirements.
- Approved location update policies.
- Approved discovery distance limits.

Development defaults:

- Email sign-in enabled.
- Google sign-in enabled.
- Phone sign-in disabled.
- Email confirmation enabled.
- Phone confirmation disabled or deferred for authorized test accounts.
- Public Production registration disabled. Hosted Development registration is authorized under D293 and D326.
- Authorized test accounts enabled.
- Staff MFA mandatory.

Backend authorization must enforce every setting.

Hiding a client button is not sufficient enforcement.

Prevent authentication configuration changes from unintentionally locking existing members out of their accounts.

OAuth secrets, SMS credentials, email provider credentials, signing keys and infrastructure secrets remain outside Founder Center.

## P0.8.6 — Progressive Founder Center development

Develop administrative functionality alongside its corresponding platform feature.

- P3: Administration application shell.
- P4: Authentication and registration settings.
- P5: Staff roles, permissions and functional access packages.
- P6: Member and profile management.
- P7: Discovery and location configuration.
- P8: Membership feature limits.
- P9: Authorized aggregate matching statistics.
- P10: Messaging safety configuration.
- P11: Notification management.
- P12: Verification Center.
- P13: Safety Screening Center.
- P14: Moderation and Appeals Center.
- P15: Complete governance and privacy operations.
- P16: Compatibility configuration.
- P17–P18: Event Center.
- P19: Finance and subscription management.

Enforce the approved five-role architecture, 15 initial functional access packages, granular permissions, scope, staff MFA and audit requirements.

Administrative functionality must never bypass protected platform rules.

This sequence follows D059 and the [phase dependency matrix](PHASE_DEPENDENCY_MATRIX.md). P3 supplies the shell. Privileged operations depend on server authorization and approved permissions. The stage alignment for P4 settings and the P5 authorization foundation is tracked in the [roadmap reconciliation report](P0_ROADMAP_RECONCILIATION_REPORT.md).
