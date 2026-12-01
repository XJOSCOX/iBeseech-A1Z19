# P6 proposed implementation roadmap

P6 is Planned and unregistered. D210 closed the P5 local scope. This proposal carries forward D156 provider independence, D186 integrated enforcement, D189 configuration synchronization, D192 environment boundaries and D199 sequential grouping. Implementation requires owner approval of this roadmap and the specific first group. [P5 handoff](P5_FINAL_ACCEPTANCE_EVIDENCE.md)

## Approved product baseline

- Preserve D045's 19-step sequence, automatic saving and resume, back navigation, optional-step skipping and explanatory copy. Required fields include first name, date of birth, gender identity, dating preferences, relationship intentions and structure, usable dating location and distance, languages, required photos, Level 1 verification and profile review. Interests, biography and prompts are recommended. Lifestyle, education and occupation remain optional.
- Enforce 18+ on the server with no platform age ceiling. Keep birth date private and present derived age only where authorized. Preserve the approved intentions and structures, inclusive eligibility, profile languages separate from app locale, and the distinction between self-description and partner preferences. Never relax a mandatory preference silently.
- Preserve the maximum of nine photos and five prompts. Keep profile field collection separate from disclosure. Include approved optional fields, profile preview and completion, and protect membership status unless the member chooses display. Preserve free privacy protections and the approved visibility modes. Incomplete, ineligible, restricted or unverified accounts cannot enter dating or publish a visible profile.
- Use foreground and approximate location with permission explanation and manual fallback. Separate physical location, ordinary dating location, selected discovery location and Hot Match region. Protect exact coordinates and never require background or continuous tracking. Manual fallback cannot bypass territory or tier restrictions.
- Keep mandatory free Level 1 and optional-by-default Level 2. P6 implements verification state integration and fails closed using synthetic outcomes only. Real biometric processing, identity evidence and verification workflows stay in their authorized phases. Existing access to applicable safety, account and rights surfaces remains protected. [Onboarding](ONBOARDING_SPECIFICATION.md) · [Audience](AUDIENCE_SPECIFICATION.md) · [Profile](PROFILE_SPECIFICATION.md) · [Privacy](PRIVACY_ARCHITECTURE.md)

## Proposed tasks and groups

The proposed IDs identify scope for review. No task has been registered.

| Group | Proposed task | Deliverable and local acceptance |
| --- | --- | --- |
| A | P6-T001 — Onboarding, profile data and age gate | Add account-owned private drafts and PostgreSQL/Prisma history. Use one server-authoritative, versioned completion projection and enforce write ownership, age eligibility and current legal and restriction checks. Test interrupted and conflicting edits, leap-year birthdays, cutoff and clock handling, cross-account denials, missing required fields and upgrade/restore. |
| A | P6-T002 — Android resumable onboarding and profile entry | Integrate D045 navigation, save/resume across restarts and devices, back and optional skips. Collect first name, private birth date, identity, languages, intentions, structure, biography, hobbies and approved optional details using localized, accessible light/dark UI. Prove server reconciliation, offline retry without duplicate changes and restricted session routing. Await the T001 gate first. |
| B | P6-T003 — Preferences and foreground dating location | Add versioned preference policies, required versus flexible values, distance units, approved location abstractions, permission handling and manual fallback. Test coarse, denied and stale permission states, data minimization and separation of location purposes. Preserve existing tier and market gates. Gate concrete precision/retention and geographic enforcement on OD-015 and applicable OD-016 decisions. |
| B | P6-T004 — Profile media and review | Add a provider-independent media adapter, owner-bound upload intents, private quarantine, byte/type/size checks, metadata stripping, safe preview, ordering, removal, moderation state and orphan cleanup with synthetic media. Show server-owned completion, profile review and verification status. Test unauthorized access, interrupted uploads, limits, replay-safe mutations and ineligible publication. Gate minimum and final publication rules on OD-017. |
| C | P6-T005 — Privacy and scoped Founder Center | Apply field visibility and approved mode precedence at every read. Wire member privacy UI and narrow local administrative access inherited from P5. Extend authorized member details only to approved fields with resource scope, recent MFA where applicable and transactional audit. Prove blocking, eligibility, combined modes, cross-member isolation and denial of precise location, birth date and raw media/evidence access. Gate contact matching and precedence on OD-018 and staff mappings on OD-027. |
| C | P6-T006 — Integrated acceptance and P7 handoff | Prove versioned migrations, data preservation, Android flows, effective privacy projections and complete/blocked synthetic eligibility. Document accepted interface contracts for P7 discovery and later verification, outstanding requirements and rollback. |

Recommend **Group A** first under D118/D199, T001 then T002. It creates the private server-owned draft and Android flow before later location, media and visibility decisions. The final dating/publication gate stays closed for incomplete and ineligible fixtures. Groups B and C follow passing prerequisite evidence. Keep individual criteria, review and acceptance even where work is grouped.

## Implementation contracts

The API resolves the account from the existing application session. Use separate owner, dating and staff projections backed by least-privilege roles and forced RLS where applicable. Store durable onboarding steps, a server revision, profile and preference state, limited media references and only data with an approved purpose. Advance completion server-side after validating exact policy versions, age, restriction status, usable location, photo requirements, verification and explicit review. A client step marker is a navigation hint. Use optimistic concurrency, stable change IDs for retried commands and transactional updates. Fail closed on stale eligibility or restricted resources.

Maintain versioned APIs and durable entity revisions so future real-time clients can detect missed changes and re-fetch authoritative state. Keep writes independent of the transport and free of process-owned truth. Later delivery for conversations, likes/matches, presence, Hot Match, notifications, revocation and account/permission changes can use authenticated subscriptions and a cursor-based resync contract. P6 adds no gateway, cache, Redis, broker, distributed events or hosted scaling. [Deferred requirements](P5_FINAL_ACCEPTANCE_EVIDENCE.md#deferred-real-time-planning-input)

## Owner decisions and gates

| Decision | Exact action and timing |
| --- | --- |
| OD-017 | Approve minimum photos, which required identity fields can be displayed, and exact publication criteria before media completion or public profile reads. Existing caps and the eligibility/verification requirement stand. |
| OD-015 and applicable OD-016 | Approve collection precision, rounding, update cadence, retention, manual precedence, anti-triangulation and geo/anti-spoof boundaries before real location or discovery. A synthetic location adapter can validate interfaces first. |
| OD-018 | Approve combined visibility precedence, defaults and consent for optional contact matching. Automatic address-book uploads remain prohibited. |
| OD-027 and OD-042/043 | Approve any new P6 staff field projections or mutations and their audit/retention boundaries before activation. Founder Center stays local. |
| OD-019–021 and OD-007 | Preserve actual age assurance, verification evidence, accessible verification and provider approval gates. Synthetic fixtures and approved local media adapters suffice for P6 design/testing. No real media or infrastructure provisioning follows. |

Group A needs task authorization and review of the proposed age computation and minimum private draft contract. The adult threshold, lack of an age ceiling, mandatory Level 1 and restricted access are already approved. Qualified privacy and legal review remains required before live collection or public activation. [Outstanding decisions](OUTSTANDING_DECISION_REGISTER.md) · [Phase dependency matrix](PHASE_DEPENDENCY_MATRIX.md)
