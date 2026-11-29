# Targeted Safety Screening Specification

D052 includes targeted screening in launch scope subject to legal and provider readiness. D053 disables live criminal-record screening and real biometric processing in development. D039 screening remains internal, with lawful criteria and evidence processes separate from authentication and public verification. [Launch Feature Scope](LAUNCH_FEATURE_SCOPE.md) · [Development Environments](DEVELOPMENT_ENVIRONMENTS.md).

D039 approves the targeted screening framework and review workflow for planning. Listed offense categories remain proposals subject to lawful criteria, reliable sources and identity confirmation. No provider, source or jurisdiction has activation clearance.

## Targeted safety screening

Do not require comprehensive criminal background investigations.

Establish targeted safety screening focused on documented risks relevant to dating-platform safety.

Safety screening is an internal eligibility process, not a third public verification level.

The eligibility policy applies regardless of membership tier or verification level.

Subject to jurisdiction-specific legal review, reliable records and confirmed identity, establish the following proposed disqualifying categories:

- Registered sex offender status.
- Sexual assault and rape convictions.
- Child sexual abuse convictions.
- Defined serious child abuse convictions.
- Child sexual exploitation convictions.
- Human trafficking convictions.
- Murder convictions.
- Kidnapping convictions.

Require individual safety review for:

- Domestic violence convictions.
- Stalking convictions.
- Serious violent assault convictions.
- Romance scam and relevant fraud convictions.
- Relevant active protective orders.
- Other documented serious safety concerns.

Do not automatically exclude members solely because of:

- Unrelated nonviolent felony convictions.
- Drug possession convictions.
- Traffic violations.
- Arrests without convictions.
- Unconfirmed allegations.
- Similar names or uncertain identity matches.

Exact offense definitions, applicable time periods, jurisdiction-specific restrictions, rehabilitation considerations and lawful eligibility criteria require legal review before activation.

### Screening workflow

Support:

1. Confirm identity using authorized evidence.
2. Conduct targeted screening through lawful and approved sources where available.
3. Identify potential relevant record matches.
4. Independently confirm identity and record accuracy.
5. Review applicable eligibility criteria.
6. Recommend authorized action.
7. Obtain required independent review.
8. Notify affected members appropriately.
9. Provide free appeals and correction mechanisms.

Maintain distinct internal outcomes for:

- Not screened.
- Screening pending.
- Screening unavailable.
- No relevant record found in checked sources.
- Potential record match.
- Independent review required.
- Confirmed eligible under applicable policy.
- Confirmed ineligible under applicable policy.
- Appealed.

Incomplete or unavailable screening must never be represented as successful clearance.

A negative result does not establish that a person has no criminal history.

Never permanently ban someone solely because of an automated or unconfirmed record match.

### Safety Screening Reviewer package

Add the fifteenth functional access package.

Support granular permissions to:

- Review assigned screening results.
- Review potential identity matches.
- Request relevant additional evidence.
- Dismiss incorrect record matches.
- Recommend account restrictions.
- Recommend permanent bans.
- Review assigned screening disputes when independent.

Do not grant permanent-ban authority through this package.

Prohibit access to unrelated criminal records and public disclosure of screening information.

### Safety enforcement for Level 1 members

Because Level 2 is optional, not every member will undergo identity-based targeted screening.

Document this limitation explicitly.

Support:

- Registration eligibility declarations.
- Credible safety report investigations.
- Risk-based additional identity verification.
- Authorized temporary safety restrictions.
- Reverification when identity discrepancies arise.
- Independent review of confirmed prohibited records.
- Founder-exclusive permanent bans.
- Free appeals.

Do not market iBeseech as a comprehensively background-checked dating platform.

### Ongoing verification and screening

Support approved review triggers:

- Initial Level 2 verification.
- Credible safety reports.
- Suspected identity fraud.
- Relevant registry updates where lawfully supported.
- Identity document expiration where applicable.
- Significant identity discrepancies.
- Confirmed prohibited offenses.

Periodic screening frequency remains pending legal, provider and financial review.

### Provider-independent verification architecture

Design separate replaceable provider interfaces for:

- Photo and video verification.
- Liveness detection.
- Government identity verification.
- Age assurance.
- Targeted safety screening.

Support future third-party providers without redesigning member verification states or administrative workflows.

Founder Center must support approved provider availability, regional configuration, operational monitoring, cost monitoring and controlled provider migration.

Provider secrets remain outside the administration interface.

No provider is selected or activated by this phase.

### Verification and screening privacy

Require:

- Appropriate consent and lawful processing basis.
- Data minimization.
- Encryption.
- Restricted and audited evidence access.
- Limited evidence retention.
- Independent correction and appeal workflows.
- No public criminal-history disclosure.
- No sale of verification or screening information.
- No unrelated advertising or AI training use.
- No unnecessary permanent storage of raw verification videos or identity documents.
- Jurisdiction-specific retention and deletion policies.

Retain necessary verification outcomes and evidence references rather than unnecessary raw documents where appropriate.
