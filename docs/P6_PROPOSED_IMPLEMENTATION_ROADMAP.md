# P6 proposed implementation roadmap

P6 is Planned and unregistered. D213 updates the approved requirements for the proposal. Implementation requires owner approval of the roadmap and the specific first group. Preserve D156 provider independence, D186 integrated enforcement, D189 configuration synchronization, D192 environment boundaries and D199 sequential grouping. [P5 handoff](P5_FINAL_ACCEPTANCE_EVIDENCE.md)

## Approved product baseline

- Start onboarding with name, sex, date of birth, dating preference (men, women or both), religion, relationship intentions, education and school, occupation, smoking habits, drinking habits, then the other approved personal information, interests and lifestyle fields. Name, sex, date of birth and profile photos are mandatory. Support automatic saving, resume, back navigation and skipping optional questions. Collect profile photos and the optional profile video in the final onboarding stage before profile review and final eligibility.
- Preserve the remaining D045 requirements pending owner review. Confirm whether dating preference, gender identity as a separate field from sex, relationship intentions and structure, usable dating location and preferred distance, and languages are required during onboarding or enforced at a later approved gate. Confirm field options and whether any currently optional or recommended fields become mandatory. Level 1 and profile review remain eligibility requirements.
- Enforce 18+ on the server with no platform age ceiling. Keep birth date private and present derived age only where authorized. Preserve the approved intentions and structures, inclusive eligibility, profile languages separate from app locale, and the distinction between self-description and partner preferences. Never relax a mandatory preference silently.
- Require two to ten profile photos and allow one optional profile video. The maximum remains five prompts. Keep collection separate from disclosure. Include approved optional fields, profile preview and completion, and protect membership status unless the member chooses display. Preserve free privacy protections and the approved visibility modes. Incomplete, ineligible, restricted or unverified accounts cannot enter dating or publish a visible profile.
- Use foreground and approximate location with permission explanation and manual fallback. Separate physical location, ordinary dating location, selected discovery location and Hot Match region. Protect exact coordinates and never require background or continuous tracking. Manual fallback cannot bypass territory or tier restrictions.
- Keep mandatory free Level 1 and optional-by-default Level 2. P6 implements verification state integration and fails closed using synthetic outcomes only. Real biometric processing, identity evidence and verification workflows stay in their authorized phases. Existing access to applicable safety, account and rights surfaces remains protected. [Onboarding](ONBOARDING_SPECIFICATION.md) · [Audience](AUDIENCE_SPECIFICATION.md) · [Profile](PROFILE_SPECIFICATION.md) · [Privacy](PRIVACY_ARCHITECTURE.md)

## Proposed tasks and groups

The proposed IDs identify scope for review. No task has been registered.

| Group | Proposed task | Deliverable and local acceptance |
| --- | --- | --- |
| A | P6-T001 — Onboarding, profile data, age gate and backend release identification | Add account-owned private drafts and PostgreSQL/Prisma history. Use a server-authoritative completion projection and enforce write ownership, age, legal and restriction checks. Add and validate public read-only `GET /version` starting at Version 1, Build 1. Test conflicting edits, age boundaries, cross-account denials, missing required fields and upgrade/restore. |
| A | P6-T002 — Android resumable onboarding and profile entry | Integrate the D213 opening sequence with localized, accessible light/dark UI. Support save/resume across restarts and devices, back and optional skips. Prove server reconciliation, offline retry without duplicate changes and restricted session routing. Await the T001 gate first. |
| B | P6-T003 — Preferences and foreground dating location | Add versioned preference policies, required versus flexible values, distance units, approved location abstractions, permission handling and manual fallback. Test coarse, denied and stale permission states, data minimization and separation of location purposes. Preserve existing tier and market gates. Gate concrete precision/retention and geographic enforcement on OD-015 and applicable OD-016 decisions. |
| B | P6-T004 — Final-stage profile media and review | Use Supabase Storage initially behind the centralized media adapter. Implement centrally configured limits, automatic compression, private quarantine, server validation, GPS and metadata stripping, ordering, moderation and deletion. Validate authorized upload and reads, retries, interrupted uploads, limits, deletion and ineligible publication using synthetic media. Exact publication criteria and sensitive field visibility remain under OD-017. |
| C | P6-T005 — Privacy and scoped Founder Center | Apply field visibility and approved mode precedence at every read. Wire member privacy UI and narrow local administrative access inherited from P5. Extend authorized member details only to approved fields with resource scope, recent MFA where applicable and transactional audit. Prove blocking, eligibility, combined modes, cross-member isolation and denial of precise location, birth date and raw media/evidence access. Gate contact matching and precedence on OD-018 and staff mappings on OD-027. |
| C | P6-T006 — Integrated acceptance and P7 handoff | Prove versioned migrations, data preservation, Android flows, effective privacy projections and complete/blocked synthetic eligibility. Document accepted interface contracts for P7 discovery and later verification, outstanding requirements and rollback. |

Recommend **Group A** first under D118/D199, T001 then T002. It creates the private server-owned draft and Android flow before later location, media and visibility decisions. The final dating/publication gate stays closed for incomplete and ineligible fixtures. Groups B and C follow passing prerequisite evidence. Keep individual criteria, review and acceptance even where work is grouped.

## Implementation contracts

### Backend release identification

P6-T001 will add a public, read-only `GET /version` returning the application name, backend version, backend build number and environment. Development may also report the deployed Git revision when it comes from trusted build metadata. The response contains no credentials, infrastructure details or sensitive configuration.

Track a single backend release metadata source in the repository. The first release under this procedure is Version 1, Build 1. Increase the build number once per new backend release, including releases with an explicitly approved version change. Version changes require an explicit release decision. Include the metadata in the release artifact so all instances of that release report identical version and build values. Restarts, scaling, documentation-only commits and redeploying the same release leave both numbers unchanged. Keep release identification independent of Android numbering.

For an authorized backend release, update the tracked build number in the release candidate, apply any separately approved version change, and build from that exact revision. Check the public read-only response, required fields, Development-only revision, omission when unavailable and absence of sensitive fields before promotion. Verify that multiple instances and restarts of the same artifact return the recorded version and build. Reuse the same metadata when promoting or redeploying that release. Ship the endpoint with the next otherwise authorized backend release.

### Onboarding and profile media

The API resolves the account from the existing application session. Use separate owner, dating and staff projections backed by least-privilege roles and forced RLS where applicable. Store durable onboarding steps, a server revision, profile and preference state, limited media references and only data with an approved purpose. Advance completion server-side after validating exact policy versions, age, restriction status, usable location, photo requirements, verification and explicit review. A client step marker is a navigation hint. Use optimistic concurrency, stable change IDs for retried commands and transactional updates. Fail closed on stale eligibility or restricted resources.

Use a centralized, provider-independent adapter for private Supabase Storage. Enforce the approved limits and retention boundaries on the server, with matching guidance and automatic compression in the upload flow. Validate original sizes and media properties, process in quarantine, remove GPS and unnecessary metadata, and publish only authorized moderated assets. Preserve ownership, access control, authorized deletion and orphan cleanup. Hosted provisioning and purchases require separate authorization.

| Profile media | Approved limits |
| --- | --- |
| Photos | At least two and at most ten. Original upload maximum 15 MB per photo. Compressed target 200–500 KB per photo. |
| Optional video | At most one, 5–10 seconds, 720p. Original upload maximum 25 MB. Compressed target 2–3 MB. |

The optional profile video is separate from Level 1 verification evidence. Its presence does not satisfy any verification requirement.

### Future synchronization

Maintain versioned APIs and durable entity revisions so future real-time clients can detect missed changes and re-fetch authoritative state. Keep writes independent of the transport and free of process-owned truth. Later delivery for conversations, likes/matches, presence, Hot Match, notifications, revocation and account/permission changes can use authenticated subscriptions and a cursor-based resync contract. P6 adds no gateway, cache, Redis, broker, distributed events or hosted scaling. [Deferred requirements](P5_FINAL_ACCEPTANCE_EVIDENCE.md#deferred-real-time-planning-input)

## Owner decisions and gates

| Decision | Exact action and timing |
| --- | --- |
| OD-017 | The approved photo limits are two to ten. Confirm the remaining required versus optional fields, how sex and gender identity are represented and disclosed, and exact publication criteria before implementing the affected eligibility or visibility rules. |
| OD-015 and applicable OD-016 | Approve collection precision, rounding, update cadence, retention, manual precedence, anti-triangulation and geo/anti-spoof boundaries before real location or discovery. A synthetic location adapter can validate interfaces first. |
| OD-018 | Approve combined visibility precedence, defaults and consent for optional contact matching. Automatic address-book uploads remain prohibited. |
| OD-027 and OD-042/043 | Approve any new P6 staff field projections or mutations and their audit/retention boundaries before activation. Founder Center stays local. |
| OD-019–021 and OD-007 | Preserve actual age assurance, verification evidence, accessible verification and provider approval gates. Synthetic fixtures and approved local media adapters suffice for P6 design/testing. No real media or infrastructure provisioning follows. |

Group A needs task authorization and review of the proposed age computation and minimum private draft contract. The adult threshold, lack of an age ceiling, mandatory Level 1 and restricted access are already approved. Qualified privacy and legal review remains required before live collection or public activation. [Outstanding decisions](OUTSTANDING_DECISION_REGISTER.md) · [Phase dependency matrix](PHASE_DEPENDENCY_MATRIX.md)
