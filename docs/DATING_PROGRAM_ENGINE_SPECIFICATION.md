# Dating Program Engine Specification

Use the [Hot Match technical specification](HOT_MATCH_TECHNICAL_SPECIFICATION.md) for D090 reference contracts, with independently approved policies for other programs.

Enforce approved public Level 1 Photo Verified and adult eligibility. Apply lawful account restrictions while keeping private screening evidence outside event data and operations. P0.4 schedule, role boundaries, consent and activation rules carry forward. [Verification Review Specification](VERIFICATION_REVIEW_SPECIFICATION.md).

Program and event-region activation remain distinct from market lifecycle and readiness approval. A market toggle cannot authorize participation on its own. P0.5 adds localization and market-level availability. The P0.4 regional scheduling, entitlement and consent rules still apply. [Market Activation Specification](MARKET_ACTIVATION_SPECIFICATION.md).

D026 approves reusable product requirements. P2 owns implementation design and validation. Program-specific policies govern future concepts only after their own approval and release gates.

Document a reusable architecture supporting program-specific:

- Scheduled and continuous availability, with program-specific regions.
- Eligibility.
- Membership access.
- Participant limits.
- Matchmaking policies.
- Communication methods.
- Consent requirements.
- Participation states.
- Completion rules.
- Recovery behavior.
- Administrative permissions.
- Audit requirements.

Program lifecycle:

- Draft.
- Development.
- Internal testing.
- Pilot.
- Active.
- Paused.
- Retired.

Founder controls program activation subject to approved release gates.

Future programs remain disabled until independently approved, implemented, tested and cleared for activation.

## Scheduling, state and policy boundaries

D273 requires P17 to support two availability modes through the shared engine. Scheduled programs such as Hot Match use approved session windows and stable session identity. Continuous programs such as Beyond Borders accept voluntary participation 24/7 in approved active markets without a recurring session window. Both modes use the shared participation, consent, safety, audit, authorization and recovery contracts. P18.1 planning defines Beyond Borders membership benefits and participation rules.

Keep program lifecycle, regional activation, session display status, operational health, participant state and pending Match selections distinct. See the [Events section](EVENTS_SECTION_SPECIFICATION.md) and [Hot Match specification](HOT_MATCH_SPECIFICATION.md) for the approved states and defaults.

Model stable scheduled-session identity across devices and regions. Preserve the local schedule with an IANA time zone and persist authoritative UTC instants. Enforce single active participation, a single queue entry and pending introduction, and one successful Hot Match per scheduled session. Program policies remain subject to global safety, mutual consent and governance protections. Define distinct consent gates for introduction acceptance and a regular match. On mutual match, atomically commit the match, conversation association and both participation outcomes. Notify after commit. Reconcile committed state safely after failures.

The persistence model, transition table, concurrency and retry contracts, delivery design, outage recovery targets, capacity, and provider choices remain P2 work. [Event Engine planning index](EVENT_ENGINE.md).
