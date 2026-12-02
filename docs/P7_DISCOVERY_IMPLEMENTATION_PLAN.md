# P7 discovery implementation plan

**D260 plan; D262 authorizes T001 only.** P7-T001 is active as a documentation
contract. T002–T007 and hosted validation require separate authorization.
The [P7-T001 contract](P7_T001_DISCOVERY_CONTRACT.md) controls this plan where
it settles an earlier assumption. P6.1 is closed under D259. The accepted Development
baseline is Backend Version 1, Build 9, 36 migrations, published onboarding
revision 3, and the loopback Administration Center. [P6.1 acceptance](P6_1_DYNAMIC_ONBOARDING_RELEASE.md#final-development-acceptance-under-d259)

## Scope and dependencies

Deliver location-based discovery, a swipeable browse experience and
structured member search for eligible members. Both Android surfaces use one
server-owned eligibility and profile projection contract. A swipe in P7
navigates cards. Durable likes, passes, rewinds, boosts and benefits counters
belong to P8. Mutual connections are P9 and messaging is P10. Existing
exclusions must be honored when the corresponding relationship state is
available through its authoritative module. P7 does not implement a
replacement relationship or notification system.

Use P5 scoped authorization, audit, eligibility and entitlement boundaries;
P6 profiles, privacy, protected foreground location and media; and P6.1's
effective versioned settings. Under D090, P7 has no runtime dependency on
P16 advanced recommendations. P12 verification and later safety and market
activation gates remain prerequisites for real-user discovery. Prove the
contract locally with synthetic eligible, restricted and unverified states.
No real account becomes discovery eligible by passing onboarding or losing
access to an optional profile field. All markets retain their current
availability and separate owner approval requirement. [Discovery](DISCOVERY_SPECIFICATION.md) · [Matchmaking architecture](MATCHMAKING_ARCHITECTURE.md) · [Release gates](RELEASE_GATE_SPECIFICATION.md)

## Proposed task sequence

| Task | Dependencies | Deliverable and local exit criterion |
| --- | --- | --- |
| P7-T001 — Eligibility, geography and privacy contract | D259 closure and individual authorization | Decide the approved candidate and viewer inputs, visibility projection, location precedence, distance disclosure, tier behavior, ranking rules, cursor invalidation and acceptance thresholds. Record unresolved items, evidence owners and synthetic test cases. Exit when owner review resolves the decisions needed by T002. |
| P7-T002 — Protected PostgreSQL foundation | Accepted T001 | Define protected eligible read operations, authoritative eligibility and filter revisions, and only the supporting indexes and private records the reviewed contract needs. Reuse current P6/P6.1 data. Clean and upgraded disposable fixtures must preserve all existing records, enforce least privilege and deny unauthorized reads. |
| P7-T003 — Location and proximity enforcement | Validated T002 | Connect effective dating radius, foreground location expiry and clearing, catalog resolution, separately entitled discovery locations and applicable geographic policy. Implement private range evaluation and approve public distance suppression. Exit on deterministic permission, spoofing, expiry, boundary and privacy tests. |
| P7-T004 — Discovery and search API | Validated T003 | Implement one eligibility-first query, approved ranking, safe filter delivery and validation, signed cursors, authorized profile detail and media access. Prove reciprocal exclusions, tier enforcement, cursor integrity and revalidation under concurrent changes. |
| P7-T005 — Android browse and search | Validated T004 contracts | Add Discovery and Search to the approved authenticated navigation. Support swipeable cards, list/profile views, filters, distance units and recovery states. Prove the same APK respects server policy changes, visibility revocation and location refresh in all relevant flows. |
| P7-T006 — Administration Center controls | Validated T004 and T005 | Add scoped discovery policy and operational visibility through the existing loopback staff gateway. Validate ranges, previews, authorization, audit, publication and rollback for the settings approved in T001. Exit with direct-route denials and preserved protected rules. |
| P7-T007 — Integrated verification and candidate | Validated T002–T006 | Run clean and upgrade database tests, Android and staff browser journeys, privacy and security regression, backup and isolated restore. Record reviewed artifacts, measurable criteria and failures. Prepare one candidate for separately authorized rollout and physical acceptance. |

## Database and eligibility architecture

Reuse PostgreSQL and PostGIS in the `ibeseech` schema. Keep the existing
single Prisma history and dedicated migration role. An additive migration may
add supporting indexes, private saved discovery settings and an immutable
operational policy revision where the design review confirms those are needed.
Do not create a second member profile, copy raw positions into a new discovery
table, or backfill sensitive identity fields into a search index. Use query
plans on fixed synthetic fixtures to prove bounded indexed range and filter
queries. Review any denormalized read model for transactional invalidation
before choosing it. Accuracy of enforcement takes precedence over caches.

- **Authoritative inputs.** Account lifecycle, session, current legal receipts,
  adult eligibility, Level 1 Photo Verified, profile completion, current
  published eligibility requirements, effective field privacy, usable approved
  media, restrictions, and blocks in both directions. Consume optional Level 2
  verification as the approved free filter. Keep targeted screening internal.
  Missing, expired or ambiguous prerequisite state fails closed to discovery
  while preserving private dashboard, settings and applicable account rights.
- **Location ownership.** Reuse `device_dating_location` and
  `device_location_challenge` as protected unlogged current state,
  `dating_location` as the existing private dating-location record, and
  `dating_preferences` and the effective onboarding configuration as the
  sources of saved radius and allowed ranges. Review the existing
  `dating_radius_contains` helper against the P7 reciprocal and expiry
  contract before sharing or extending it. Expired or permission-incompatible
  points are excluded immediately. Use a GiST-supported, bounded PostGIS
  geography query only on server-side data with an authorized usable source.
  A precise point may support internal calculation. It is never placed in
  candidate payloads, indexes outside protected state, logs or cursor claims.
- **Eligibility pipeline.** Resolve the authenticated viewer and effective
  market/path policy before constructing the eligible set. Remove self,
  invisible and restricted profiles, blocks in either direction, existing
  prohibited relationship states, and candidates who fail reciprocal mandatory
  preferences. Apply authorized filters to eligible candidates only. A filter,
  tier, rank score or temporary cache cannot override an exclusion. Invalidate
  or recheck against both members' current privacy, verification and block
  state at the point of delivery.
- **Ordering and paging.** Propose coarse proximity, approved flexible
  preference fit, and fair exposure as separate versioned components under
  OD-035. Handle missing values as unknown and review fairness across sparse
  pools and visibility settings. Use a stable tie key and keyset pagination.
  Freeze the rank inputs needed for paging only for a bounded request window.
  Sign opaque cursors and bind them to the authenticated viewer, filter and
  policy revisions, eligible scope and expiry. Revalidate candidates on each
  page. If the request scope or policy changes, restart paging rather than
  continuing with stale visibility. D262 fixes the initial weights and the
  T001 contract specifies component normalization and missing-data behavior.
  No compatibility or relationship outcome guarantee.
- **Privileges and recovery.** Grant execution on approved narrow member
  operations only. Keep direct protected relation reads denied to member and
  staff runtimes. Reuse the signed staff dispatcher and transactional audit.
  Use application-schema backups with authorized durable data. Exclude
  unlogged location and challenge records and confirm restore fails closed
  for discovery until fresh authorized evidence exists. Preserve existing
  profiles, preferences, media, sessions and onboarding configuration.

## Location privacy and discovery entitlements

D243 supersedes historical manual dating city selection. Distinguish physical
evidence, ordinary dating location, a separately selected discovery location,
and event regions. Use the approved foreground precise or approximate flow,
server-held expiry and one-use challenges. A search location never becomes
physical proof. Location denied, stale, permission downgraded or spoofed must
produce a safe recovery state. Do not add continuous tracking, history, a
manual physical city fallback or VPN/device-clock trust.

Free keeps local discovery. Gold and Platinum may use an approved selected
discovery location and worldwide discovery only where both eligibility and
market controls permit. Multiple discovery locations remain Platinum.
Derive entitlements server-side and cover downgrade, unavailable markets
and stale permissions. Use synthetic entitlement fixtures until live billing
is separately approved. Honor the Discovery Specification's filter catalog
and saved-filter tier limits only within the approved data and privacy
contract. Distinguish structured profile filters from staff identity search.
A filter must not disclose a hidden answer or allow it to be inferred from
counts, omission reasons, alternate sorts or repeated boundary probes.

Return only approved approximate bands when visibility and cohort policy
permit them. Validate small-pool suppression, stable bands, cooldown
and repeated query behavior under OD-015. Avoid precise-distance sort keys,
candidate counts or payload fields that make locations inferable. Keep
member-facing projection restricted to approved public profile fields and
authorized media. Exclude exact positions, addresses, provider identifiers,
private responses, legal records, biometric/screening data and D258 staff
identity fields. Public previews must never expose private originals or
allow resolution after access expires or privacy changes.

## Proposed member API

Route names are illustrative. Finalize schemas and compatibility during
T001 and T004. Use existing bearer session verification, typed validation,
bounded page sizes and query cost, no-store member responses, redacted
diagnostics and explicit policy revision fields where appropriate. Reuse the
existing private key lifecycle where suitable. Apply D189 to any approved
configuration addition and keep signing credentials server-side.

| Operation | Expected behavior |
| --- | --- |
| `GET /discovery/capabilities` | Return the viewer's permitted discovery modes, filters and limits, units, location recovery state and relevant policy revisions. Keep protected eligibility reasons and exact locations server-side. |
| `POST /discovery/browse` | Page through the ranked eligible pool using approved filters and an optional opaque cursor. Return permitted card fields and media references only. Respect exclusions on every page. |
| `POST /discovery/search` | Validate structured filters against entitlement, visibility and configuration. Reuse the same eligible candidate read and paging rules. Exclude name or email lookup and unrestricted text search from this contract. |
| `GET /discovery/profiles/{profileRef}` | Recheck current reciprocal eligibility, blocks, privacy and media grants before returning the allowed detail. Return uniform inaccessible responses where separate failures would disclose membership. |
| Protected discovery settings and authorized media access | Reuse existing owner preference, location and private media entry points where their contracts fit. Add a narrow operation only when an approved selected-location or saved-filter workflow requires it. Recheck entitlement and scope on writes and media reads. |

Cover a closed or ineligible discovery state, location refresh required,
stale policy or cursor, invalid or unavailable filter, exhausted limits,
temporarily unreachable service and neutral empty results. Keep personal
filter preferences local or in approved private owner settings. Do not
emit raw filters, coordinates, credential data or identifiable candidate
records into telemetry. Do not automatically relax a mandatory filter.

## Android and Administration Center

Android reads typed server capabilities and uses one discovery session state
for search, browse and details. Keep existing themes, accessibility and
eight languages. Handle permission prompts at the point of use, refreshing
on the foreground when allowed by P6. Clear sensitive results when a member
signs out, changes identity or loses access. On policy changes or invalidated
paging, retain valid member-controlled filter choices and refresh safely.
Include loading, empty, offline, retry and locked states, and show why a
viewer needs to act using safe, localized guidance. Test compact and large
layouts, TalkBack, large text and usable focus and navigation on swipe
screens. Maintain separate dashboard access for completed ineligible members.

Use the local Administration Center at `localhost:3200` through its existing
signed server-to-server API. Propose policy status and revision history,
allowed filter and radius configuration bounded by hard protections, and
aggregate readiness or suppression diagnostics with small-count protection.
Any approved edit follows draft, validation, impact preview and versioned
publication. Recent MFA, scoped staff capabilities and transactional audit
apply to publish and rollback. Reuse the established approval separation
where applicable. Deny direct navigation and API requests outside scope.
An ordinary discovery setting cannot enable a market, bypass verification,
expose private data or widen D258 staff identity access.

## Decisions and acceptance evidence

| Decision area | Required before the affected task or activation |
| --- | --- |
| OD-015 and OD-016 | Confirm paging-level distance bands, small-cohort suppression, abuse bounds, lifecycle precedence, travel rules and catalog fallback. Preserve D243 while resolving older manual-location wording. |
| OD-017 | Approve which profile fields and filter outcomes can be disclosed and how protected identity fields may contribute to reciprocal eligibility without exposure. |
| OD-035, OD-036 and OD-037 | D262 approves initial ranking weights and T001 defines missing-data and fairness criteria. Validate them in later tasks. Advanced compatibility scoring and standalone interaction counters remain in their assigned phases. |
| OD-019, OD-021, D084 and D061 | Set the verification contract and separate readiness gates for real-user and geographic activation. Local synthetic evidence does not authorize provider or market operation. |
| OD-048 and OD-049 | Approve operational ranges, publication authority, test thresholds, evidence owners and rollback criteria. Keep production capacity tests in their applicable later phases under D221. |

Acceptance requires a reproducible, synthetic matrix across PostgreSQL, API,
Android and the signed staff browser workflow. At minimum:

1. An eligible Free member can browse and search locally using approved
   reciprocal filters. Table-driven denials cover either direction of a
   block, hidden fields, unavailable markets, missing legal or age gates,
   unverified or restricted members and inactive sessions.
2. Precise and approximate foreground paths work with the approved radius.
   Permission denial, downgrade, expiry, mock/replay and ambiguous borders
   fail safely. Protected location remains absent from public responses,
   logs, analytics, backups and ranking or cursor details.
3. Cross-tier tests prove Free, Gold and Platinum boundaries with synthetic
   entitlements and no upgrade bypass of mandatory eligibility. Cross-view,
   range and repeated paging tests prove approved distance suppression,
   no duplicate cards in a valid paging sequence, no stale blocks or
   visibility, and safe invalidated cursor behavior.
4. The Android member reaches cards, search and permitted detail through
   the normal entry points. Stale location, policy changes, sign-out and
   process recreation retain only the appropriate state. Confirm applicable
   localization, themes, accessibility and physical Android evidence when
   a restricted Development rollout is separately authorized.
5. Admin read and mutation tests prove scope, recent MFA, preview,
   simultaneous publication and stale revision denial, rollback as a new
   auditable revision and no privilege escalation. No private member
   coordinates or identity values enter configuration payloads or audit.
6. The exact candidate builds locally. Clean and upgrade rehearsals preserve
   the accepted P6/P6.1 data. Verify backup and encrypted restore, migration
   checksums, old-runtime compatibility where applicable, and a safe
   disablement path for discovery if privacy or eligibility checks fail.
   Record local test results, targeted independent review and owner
   acceptance separately. Hosted migrations, Render deployment, real-user
   activation and P8 remain separately authorized.

[Outstanding decisions](OUTSTANDING_DECISION_REGISTER.md) · [Phase acceptance](PHASE_ACCEPTANCE_FRAMEWORK.md) · [Location policy](P6_LOCATION_PRIVACY_PLAN.md) · [Staff security](STAFF_SECURITY_SPECIFICATION.md)
