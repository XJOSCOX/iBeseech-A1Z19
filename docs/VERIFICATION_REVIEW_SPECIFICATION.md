# Verification and Independent Review Specification

D045 placed mandatory Level 1 photo and video verification and optional-by-default Level 2 in resumable onboarding. D275 changes the planned Discovery entry rule. Eligible unverified members may participate in the Level 0 cohort without a verification task blocking ordinary onboarding or Discovery. Account authentication and contact confirmations remain separate. Under D044, production email and phone confirmation apply at their approved gates and authorized development test accounts may defer phone confirmation. No ordinary dating access or publication of incomplete or ineligible profiles. Accessibility alternatives remain subject to approval. [Authentication Specification](AUTHENTICATION_SPECIFICATION.md) · [Onboarding Specification](ONBOARDING_SPECIFICATION.md).

D038 supersedes the earlier three-level description. Email and phone confirmation remain required registration security checks. Photo Verified is public Level 1. Identity Verified is public Level 2. Targeted screening is internal and governed separately. [Targeted Safety Screening Specification](TARGETED_SAFETY_SCREENING_SPECIFICATION.md).

## P0.6.4 — Verification and independent review

D275 establishes Level 0 Unverified, Level 1 Photo and Video Verified and Level 2 Identity Verified. Only genuine completed verification can produce a verified badge. P8.1 defines durable authorization and evidence contracts. Actual capture, proof processing and provider integration stay in P12. [P8.1 plan](P8_1_VERIFICATION_ELIGIBILITY_PLAN.md)

Email and phone confirmation remain registration security requirements, not additional public verification levels.

### Level 1 — Photo Verified

Required for capabilities whose approved policy requires Level 1. D275 permits eligible Level 0 members to discover each other, and eligible Level 1 and Level 2 members to discover each other. Other capability requirements, including Hot Match, retain their approved scope.

Available free across Free, Gold and Platinum.

Require:

- Clear profile photograph.
- Live selfie photograph captured through the application.
- Short live verification video.
- Facial comparison against profile photographs.
- Liveness detection.
- Age assurance.
- Fraud and manipulation detection.
- Deepfake detection capability.
- Authorized manual review of uncertain results.
- Free independent appeals.

Initial proposed video duration: five to ten seconds, subject to technical and accessibility validation.

Do not accept uploaded prerecorded videos as substitutes for live verification.

Duplicate identity detection requires separate privacy and legal validation.

Provide accessible alternative verification workflows where appropriate without weakening eligibility safeguards.

Level 1 permits eligible members to:

- Browse profiles.
- Send likes.
- Match.
- Communicate.
- Participate in Hot Match.
- Subscribe to paid memberships.

### Level 2 — Identity Verified

Optional by default.

Additional identity verification may be required for legitimate age-assurance, fraud, safety or applicable legal reasons.

Available free across all membership tiers.

Support validated government-issued documents, including:

- Passports.
- Driver's licenses.
- National identity cards.
- Supported permanent resident cards.
- Other approved jurisdiction-specific identity documents.

Verification checks include:

- Document authenticity.
- Document validity and expiration.
- Legal identity confirmation.
- Date of birth.
- Adult eligibility.
- Document photograph comparison.
- Comparison against Level 1 verification.
- Fraud and manipulation detection.
- Authorized human review of uncertain results.

Never publicly disclose legal names collected through verification, government document numbers, document images, residential addresses or confidential verification evidence.

Members may filter discovery and restrict communication to Identity Verified members without a paid subscription.

Level 2 is not a general prerequisite for ordinary dating or Hot Match.

Verification badges must accurately describe what was verified.

Neither verification level guarantees personal safety, absence of criminal history or comprehensive background clearance.

### Verification statuses

Support:

- Not submitted.
- Pending.
- Under review.
- Additional information required.
- Verified.
- Rejected.
- Expired.
- Revoked.
- Appealed.

Track each verification level independently and enforce applicable dependencies.

## Independent review

Require appropriate independent secondary review for:

- Suspected identity fraud.
- Disputed age eligibility.
- High-impact verification revocation.
- Confirmed high-impact safety screening recommendations.
- Permanent-ban recommendations.

Require two independent reviewers for designated high-impact cases.

Founder retains final permanent-ban authority.

Reviewers cannot:

- Review their own verification.
- Review their own decisions on appeal.
- Review cases involving personal conflicts.
- Access unrelated sensitive evidence.

Disagreement requires escalation to another eligible independent reviewer.

Permanent-ban appeals require independent review and an authorized final resolution that does not permit the original decision-maker to act as the sole appeal adjudicator.

Exact escalation and final authorization workflows remain pending detailed specification.

## D276 assurance lifecycle and evidence contract

Use the [P8.1-T001 contract](P8_1_VERIFICATION_PRIVACY_CONTRACT.md) for the authoritative P8.1 design. Level 1 defaults to 12 months and Level 2 to 24 months or earlier trusted identity document expiration. Level 2 always requires active Level 1 for the same member. Support controlled configurable validity periods, forward-looking renewal notices, immediate authorized revocation, audited reinstatement and independent fraud or safety restrictions. Prefer Veriff for future P12 evaluation behind the provider-independent interface. Public badges require genuine validated evidence and Discovery has no access to biometric materials or identity documents. Scope and independent review govern strong decisions. Actual proof processing remains in P12.
