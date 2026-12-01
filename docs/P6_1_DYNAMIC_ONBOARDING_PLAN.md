# P6.1 Dynamic Onboarding Management

**Planned and unregistered under D220.** Schedule P6.1 after P6 implementation and physical-device onboarding validation and before P7. P6.1 requires separate task registration and authorization. The P6 decision to prepare one consolidated Development rollout after Group C remains under D219. [P6 roadmap](P6_PROPOSED_IMPLEMENTATION_ROADMAP.md) · [Decision Register](DECISION_REGISTER.md)

## Owner requirements

| Founder Center setting | Required capability |
| --- | --- |
| Onboarding fields | Mark supported fields required, optional or disabled, and change question order. |
| Photos and uploads | Configure minimum and maximum photos, photo and video upload limits, and supported media compression and resolution settings. |
| Video | Configure availability and duration within approved limits. |
| Text and lists | Configure text length and interest and prompt limits for supported questions. |
| Discovery | Configure the radius default and supported range and increments within the approved policy. |
| Configuration lifecycle | Support versioned drafts, validation, publication, history, auditable changes and rollback. |
| Applicability | Preview and explicitly choose how the revision applies to new, incomplete and existing profiles. |

Publishing supported settings must take effect without an Android rebuild or backend redeployment. Use the server as the source of effective configuration. Protected security, privacy and legal requirements, and infrastructure ceilings, remain server enforced. A Founder Center change cannot weaken them.

## Proposed implementation boundaries

- Reuse P5 authorization, scoped privileges, recent authentication where applicable and transactional audits. Validate drafts and permissions on the server. Publish the version atomically and retain a safe, auditable rollback to an allowed configuration. If old values now exceed a protected limit, rollback still enforces the current limit.
- Use stable field IDs, typed constraints, purpose and visibility rules, locale coverage and an Android capability contract for supported controls. Publication can alter questions and limits described by that contract. A new unsupported control type or policy may still require application implementation. An unsupported required field fails closed and prompts the approved compatibility behavior.
- Keep mandatory legal acknowledgments, minimum age, separate Level 1 verification, account restrictions, visibility rules and media validation outside discretionary configuration. Keep private data private when a field becomes optional or disabled, and apply approved retention and rights policies independently.
- Require an applicability preview for each cohort. Record whether new profiles receive the new revision, how in-progress drafts reconcile or continue, and whether an existing profile needs an explicit review or transition. Preserve captured answers and receipts during reordering and avoid silently changing eligibility or public disclosure. Require owner review of these transition rules before implementing them.
- Test local publication and rollback without client rebuild or server redeployment, concurrent edits and stale-version denial, unauthorized publication, app compatibility, and new, in-progress and existing profile behavior. Cover server enforcement of maximum upload size, quota, age and legal rules when configuration is malformed or out of bounds.

P6.1 does not inherit authorization to operate a hosted Founder Center, change infrastructure, or relax existing P6/P7 privacy decisions.
