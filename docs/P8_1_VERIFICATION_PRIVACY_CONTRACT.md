# P8.1-T001 Verification, Privacy and Evidence Contract

This contract records D275 and D276 for independent review. It governs the planned P8.1 behavior. The accepted Development release remains Build 11 with 44 migrations and `LIMIT_USER=2`. P8.1-T001 delivers design only. [Approved plan](P8_1_VERIFICATION_ELIGIBILITY_PLAN.md) · [Task record](Tasks/Completed/P8.1-T001.md)

## Assurance and reciprocal eligibility

Level 0 means no current genuine verification. Level 1 means current genuine photo and video assurance. Level 2 means current genuine identity assurance and current Level 1 assurance for the same account. Derive effective assurance on the server at the point of authorization. The highest available level is a consequence of evidence, not a member flag, paid entitlement, display preference or staff override.

| Viewer and candidate | Candidate Level 0 | Candidate Level 1 | Candidate Level 2 |
| --- | --- | --- | --- |
| Viewer Level 0 | Allow | Deny | Deny |
| Viewer Level 1 | Deny | Allow | Allow |
| Viewer Level 2 | Deny | Allow | Allow |

Allow means the level check passes. Both accounts must separately pass adult, account, onboarding, processed-photo, current permitted location, legal and market gates. Apply reciprocal mandatory preferences and distance as applicable, both members' privacy settings, and blocks, safety holds and account sanctions. Require an authenticated eligible requester and exclude self. Apply the predicate before ranking, pagination, result projections and authorized media, with no relaxation for sparse cohorts. Level 0 admission is automatic following genuine base eligibility. The ordinary path requires no Founder evidence.

## Lifecycle and authoritative time

| Event or state | Effective assurance and downstream effect |
| --- | --- |
| No evidence, first submission pending, rejected or under review | Level 0 unless another current accepted proof qualifies. A pending renewal does not change an otherwise valid approval. |
| Genuine Level 1 approval | Level 1 while the approved photo and live video evidence remains valid. Level 2 requires separate accepted identity proof. |
| Genuine Level 2 approval | Level 2 only while both assurances remain valid. A valid identity approval can be recorded independently, but never grants or displays Level 2 without valid Level 1. |
| Identity expiry or revocation | Fall to Level 1 if photo assurance still qualifies, otherwise to Level 0. Remove the identity badge as soon as the transition is effective. |
| Photo expiry or revocation | Fall to Level 0, remove both badges and cease Level 2 benefits even if the identity proof itself is still current. |
| Renewal | A new approved proof is evaluated on its own dates and authority. Level 2 can resume when both proofs qualify for the same subject and their binding remains valid. Renewal cannot reactivate a revoked decision or release a restriction. |
| Reinstatement | An authorized, audited decision may restore assurance only using evidence that is still valid and approved for that purpose. Preserve the revoked record and all decision history. A proof known invalid cannot be reinstated. |
| Fraud review, safety hold or sanction | Evaluate the independent restriction even if proof remains current. Discovery availability can be suspended by an authorized bounded hold during suspected fraud review. Releasing a hold does not approve or reinstate a proof. |

Use trusted server time and store timestamps as UTC instants. A proof is usable at and after its authorized issuance time and before its expiry, provided it is not revoked or superseded. Acceptance takes effect only after the authorized decision commits. Evidence valid from the approved issuance instant has these policy defaults:

- Level 1 expires at issuance plus **12 calendar months**.
- Level 2 expires at the earlier of issuance plus **24 calendar months** and the trusted identity document expiry. A valid Level 1 remains a separate prerequisite at every check.
- Add calendar months in UTC, preserving time of day and using the last valid day if the target month lacks the starting day. Where evidence supplies a legally defined date with no time, P12 must normalize it using the reviewed issuer or jurisdiction rule before it can be trusted. No use after a trusted source's expiry, even if configuration allows a longer term.
- Effective Level 2 ceases at the first invalidation of either proof. Expiry is enforced during authorization without waiting for cleanup, cache refresh or a notification worker. An unavailable policy or evidence lookup fails closed for affected delivery. Ordinary absence of evidence follows the Level 0 path.

### Policy publication and renewal notices

Reuse the existing draft, validation, preview, publication, rollback and audit pattern for typed validity periods in calendar months. Authoritative protected bounds constrain each period, independently of ordinary administrators and clients. Validate positive whole months and approved bounds on both writes and consumption. Defaults are 12 and 24 months. The exact editable min/max values beyond the approved defaults require protected policy approval before non-default values may be published. Always enforce provider/document limits, Level 2 dependency and evidence integrity. Configuration cannot issue assurance, override a revocation, bypass a hold or create a badge.

Capture the issuance policy revision and expire-by time in each decision. Apply published duration changes prospectively to new or renewed approvals. Rollback is a new policy revision for future decisions and does not extend issued proofs or resurrect revoked ones. An explicitly authorized evidence invalidation or restriction is the path for urgent action on existing cases.

Provide a versioned private renewal notice contract for P11/P12. Use a deduplication key derived from account, assurance decision, scheduled window and policy revision. Recompute effective renewal timing at change or expiry, cancel obsolete notices on supersession or revocation, and deliver only through approved channels subject to policy. Lock-screen and external text stay generic. Exact evidence expiry belongs in the authenticated owner's own status, where authorized. Reminder lead times, channels and delivery policy are future decisions. Notification availability never determines verification or Discovery access.

## Evidence provenance and custody

| Boundary | Contract |
| --- | --- |
| Verification decision | Identify the member by the existing environment-bound account reference. Record proof purpose and level, trusted issuer type and provider reference where applicable, validation result, authorized decision or verified service principal, policy version, issuance, expiry, and revocation or supersession lineage. Retain minimum reason codes and audit references appropriate for the scope. Keep provider identifiers and private reasons out of member discovery responses. |
| Real provider integration | Treat provider events as input to P12, not as public claims. Validate authenticity, environment, case-to-account binding, required checks, expiry and final decision against trusted provider evidence. Handle duplicate and out-of-order events idempotently and prevent older evidence from reversing newer decisions. Genuine Level 2 requires validated provider evidence and genuine Level 1. Veriff is preferred for future P12 evaluation. Use a provider-independent contract and keep provider selection, legal/cost review, credentials and integration separate. |
| Photos and documents | A profile photo, uploaded clip, paid membership, client claim or manually set status cannot create assurance. Raw government documents, identity details, biometrics and verification-media material stay outside the Discovery boundary. They belong only in an independently approved P12 evidence system. Discovery responses carry approved badge booleans or labels and no exact dates, provider, raw assurance record, filter-exclusion reason or internal review data. |
| Non-production evidence | Preserve controlled local or restricted Development evidence through the existing scope, signed authority, audit and expiry controls. Explicitly authorized fixtures can exercise the pair matrix with test assurance. They cannot create public badges, genuine Level 2 or a match for genuine Level 2-only controls. No automatic simulated verification, environment crossover, account exceptions or paid bypass. |
| State changes | Enforce current role, scope, assignment and conflict checks when committing a decision. Serialize competing changes per subject/assurance and check the expected decision state. Commit decision and audit together. Use existing versioned records and audited delivery hooks for downstream updates. A repeated request is idempotent and neither undoes a revocation nor emits another notice. |

## Scoped authority and fraud review

Founder, appropriately authorized Administrators and delegated verification reviewers may act only within verified case, action, level, environment and time scopes. Reuse registered capabilities, staff identity and MFA, recent authentication where required, signed routing and the existing independent review requirements. Evidence read and recommendation grants do not automatically confer revoke or reinstate authority. Protected self-review, conflicts and sole review of one's own decision on appeal remain prohibited. A Moderator's existing authority is unchanged.

When a revocation decision becomes authorized and commits, remove the affected assurance and badges immediately from subsequent authorized responses, recompute eligibility, and invalidate or re-evaluate stale deliveries and media authorization. Retain the independent secondary review and dual-review rules for designated high-impact cases. Use a separate time-bounded Discovery hold for suspected fraud only through an actor who already has the applicable restriction authority. The hold records its case, reason category, scope, expiry and review path. A verification reviewer without that separate enforcement grant can refer the case. Existing restriction ceilings, appeals and protected account access continue to apply. Do not disclose a fraud reason to other members.

## Free preferences and private delivery

- A verified viewer can discover the whole verified cohort or restrict results to Level 2. A verified subject can independently limit incoming Discovery to genuine Level 2 viewers. Both controls are free for every tier and do not modify unrelated privacy or communication settings. For delivery from A to B, apply requester B's result filter and subject A's visibility rule after reciprocal base eligibility. For delivery from B to A, apply requester A's result filter and subject B's visibility rule. A result filter does not change the requester's inbound visibility. A one-sided match never overrides the other member's privacy rule.
- Preserve stored Level 2-only results and stricter profile visibility choices. If a member drops to Level 0, keep saved selections private and prohibit enabling or using them to enter a verified cohort. A previously selected stricter inbound rule remains enforced and is not silently widened. A previously selected stricter result requirement can yield an empty result until the member clears the filter or regains eligibility. Permit clearing an outbound filter without granting a different cohort. Explain only the member's own setting and recovery options. Level 0 defaults still permit ordinary 0/0 discovery.
- Recheck on every list, Search, detail and media authorization using the same evidence and policy rules. A stale traversal must suppress ineligible identities or safely restart. A direct ID request, cached Android card, presence refresh or outstanding media reference provides no entitlement to fresh content. On expiry, revocation, privacy or safety changes, stop returning affected badges/cards and issuing grants, use the existing bounded media grant and reauthorization model, and clear affected client state on refresh. A file already delivered to a client cannot be recalled. D342 requires Android to hide an already decoded protected photo at its delivery lease deadline, including offline, until online revalidation succeeds. Confirmed loss of visibility invalidates the affected content sooner. [Android implementation and review evidence](audits/P8_2_R2_1/R2_3_D.md#protected-media)
- Denials and empty results do not expose third-party assurance changes or reasons, small cohort counts, hidden responses, exact location, exact presence or exact verification times. Preserve ranking, distance bands, visibility policy, presence opt-ins, query budgets and paid filter limits. Entitlements may narrow a valid path and cannot promote a verification level or cross a boundary.

## Interaction and connection continuity

P8.3 checks current reciprocal eligibility and applicable capability rules when creating, delivering, opening or acting on pending interactions. Likes, Super Likes and equivalent interactions remain stored but unavailable during incompatible eligibility. Suppression includes previews, counts, notifications, accept/consume actions and delivery retries. If compatibility later returns, normal expiration, consent, target eligibility and quotas still control availability. A level change supplies no new interaction, match or quota charge.

P9 preserves existing mutual matches through ordinary expiry, revocation, renewal or reinstatement. P10 preserves corresponding existing authorized conversations without deleting history or using the Discovery cohort change alone to terminate access. Separately approved communication restrictions, consent rules, unmatch, block and safety enforcement override availability. Do not reveal the private event that caused an unavailable interaction. New matches and new communication contexts retain their approved phase-specific gates. Hot Match and other events retain their separate verification, regional and consent policies.

## Review cases and implementation boundary

| Review area | Required case |
| --- | --- |
| Pair predicate | Check all nine combinations in both directions, self denial, ordinary Level 0 after completed eligibility, and each separate base gate. |
| Exact time | Check before/at expiry, February and month-end, earlier document expiry, identity-only lapse, photo lapse with live identity, pending renewal, and prospective policy publication or rollback. |
| Evidence and authority | Reject expired, revoked, wrong-scope or unsupported proof from badges and protected controls. Check conflicting staff, repeated decisions, stale callbacks, independent review, authorized hold and safe reinstatement. |
| Privacy | Exercise both controls independently, compatibility with stored choices, expired Level 0 with a stricter choice, and no detail, paging, media, count or presence leaks. |
| Continuity | Stored pending interactions become unavailable on incompatible levels. Existing authorized matches and chats survive ordinary level change. Safety and blocks still deny and cannot be erased by proof changes. |
| Boundary | Preserve the 44-migration baseline, existing P7 data, D261 registration limits and rights. Actual fixture, runtime and device results belong to the applicable later authorized tasks. |

Proceed to P8.1-T002 only after independent review, explicit T001 acceptance and separate authorization. No migration, schema or runtime change, provider integration, hosted configuration, real evidence handling or enrollment is part of this task.
