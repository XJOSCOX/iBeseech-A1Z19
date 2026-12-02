# P6.1 Dynamic Onboarding Management

**Completed in Development under D259.** [Final acceptance](P6_1_DYNAMIC_ONBOARDING_RELEASE.md#final-development-acceptance-under-d259). The implementation was authorized under D247. T001 through T004 retain their order and scope. D251 inserts [P6.1-T000 Administration Center Foundation](Tasks/P6.1-T000.md) before further onboarding implementation. D254 closes the accepted T000 group and resumes sequential implementation of T001 through T004 from the preserved draft. P6 closure was pushed at `3ab66968bcd6ff1d3806200e734b7307388ce4d3`. Publication and external activation retain their own approval boundaries. [P6 roadmap](P6_PROPOSED_IMPLEMENTATION_ROADMAP.md) · [Task Register](Tasks/TASK_REGISTER.md)

## Outcome

Authorized Founder Center staff can draft, validate, publish and roll back supported onboarding settings. The backend owns the effective configuration and enforces it for onboarding writes, completion, media handling and preference changes. Android uses the same versioned configuration for the screens it renders and the guidance it shows. Once that integration is in place, a supported publication reaches the specified member cohort without rebuilding Android or redeploying the backend.

The owner approved the hosted Development staff architecture on 2026-12-01 within P6.1. Founder Center stays at `localhost:3200` with manual startup under D248. Its server calls the existing Render backend at `https://api-dev.ibeseech.com` with HMAC-signed requests under D250. PostgreSQL enforces atomic replay protection and credential revocation across instances. Staff authentication, MFA, sessions, scopes and audits remain separately enforced through the staff database role. Use isolated local services for automated tests. Review and validate the signed boundary before hosted activation. [Hosted Development operation](FOUNDER_CENTER_FOUNDATION.md#hosted-development-staff-api)

## Configuration scope

| Setting | Scope |
| --- | --- |
| Questions and ordering | Stable field IDs, display order and conditional dependencies. Allow supported questions to be required, optional or disabled where approved policy permits. Validate ordering of dependent questions and protect required policy checks. |
| Choices, interests and prompts | Stable answer IDs, localized labels, ordering, single or multiple selections, selection limits, supported interests and profile prompts. Deactivation keeps stored answers and makes unavailable choices ineligible for new selection. Prompt settings respect approved visibility and retention rules. |
| Text and lists | Supported text lengths and item counts for fields, interests and prompts. Validate against the same limits in Android, the API and the protected write path. |
| Photos and videos | Approved per-kind and combined counts, requirements, optional video availability and supported duration. Seed the current two-photo minimum, combined limit of ten items and at most one optional video. Changes to approved minimums or whether a video is required remain subject to owner policy. |
| Upload and processing | Per-file upload byte limits, permitted compression presets and target sizes, supported output resolutions and video limits. Enforce existing hard bounds, media inspection, private custody, metadata stripping, signed previews, quotas and processing constraints on the server. |
| Dating radius | Default, minimum, maximum and adjustment step within approved bounds. Store a single canonical distance and retain miles and kilometers as display units. Preserve existing member preferences through publication. |

## Configuration lifecycle and member compatibility

1. **Draft.** Fork from an immutable revision. Saved edits carry the revision they were based on so concurrent edits surface a conflict rather than overwrite each other.
2. **Validate.** The backend checks types, bounds, locales, dependencies, supported Android controls, and protected requirements. Show server errors beside the relevant settings and preview the differences and affected cohorts before publication.
3. **Publish.** Reuse P5 scoped roles, recent authentication where applicable and transactional audits. Atomically publish the approved revision, effective cohort assignment and audit event. Record the actor, time, approved reason and previous revision. Repeated or stale requests cannot create unintended publications.
4. **Apply.** New onboarding uses the current published revision. The proposed default for an incomplete draft is to stay on its compatible revision. If an explicitly approved transition moves it forward, reconcile answers by stable ID, preserve saved answers and media, and explain any newly required action. Completed profiles keep completed status and media, with the current configuration used for applicable future edits. A revision change cannot silently widen visibility or grant eligibility. The owner reviews the cohort rules before implementation.
5. **Roll back.** Preview and activate a compatible earlier configuration as a new audited publication. Retain history and member writes since the earlier revision. Revalidate against present-day protected rules and client capabilities. Rollback must preserve media, receipts, completion state, and in-flight operation integrity.

Android reads the effective revision when beginning or resuming onboarding and after server-reported changes. Writes and review use the applicable revision. A stale client gets an explicit refresh or compatibility response and keeps its saved answers. A supported publication updates running services through normal configuration reads. A new control outside the supported contract requires application work. The server enforces current permanent protections on every revision, including already assigned drafts and rollback revisions.

## Sequential tasks

### T001 Dynamic onboarding configuration and database foundation

Requires P6 closure and owner authorization. Define the typed supported configuration contract, stable field and option IDs, feature availability, protected bounds and client compatibility. Seed an immutable P6 baseline from the verified hosted policy using the single Prisma migration history. Implement the configuration store, effective revision lookup for new and resumed drafts, concurrency and validation contracts, authorized publication and rollback primitives, and transactional audit records. Cover draft writes, completion, preferences and media limits through the applicable server paths.

Acceptance evidence covers clean migration and upgrade, preservation of existing answers, drafts and media, bounded config validation, stale-version and duplicate request handling, immutable published versions, scoped authorization and rollback safety. Existing members can continue using the baseline and capacity and inventory remain unchanged.

### T002 Founder Center onboarding management

Follows local validation of T001 within the owner-authorized implementation sequence. Final acceptance remains explicit. Add a scoped Founder Center workspace for draft editing, question reorder and dependencies, fields and choices, text limits, interests and prompts, media policies, dating radius and cohort applicability. Show backend validation, differences from the current revision, structured preview, publication history and rollback preview. Use the same server authorization and audit path for previews and mutations. Keep the ability to edit a draft distinct from approval to publish or roll back.

Acceptance evidence covers authorized operations, denial of unscoped or recently unauthenticated staff where applicable, conflicts across editors, actionable validation, authorized publication, accessibility and responsive local browser use, and audit records tied to the exact revision and reason.

### T003 Dynamic Android onboarding integration

Follows local validation of T002 within the owner-authorized implementation sequence. Render supported fields, order, controls, choices, required states and limits from the backend configuration. Keep applicable translations, accessible selection and navigation across screen sizes. Preserve the P6 section resume behavior, profile review, media workflow, D243 device-only location and dashboard routing. Reconcile a changed effective revision without dropping saved answers, retained media or recoverable edits. Use the media and radius guidance from the effective policy while keeping final enforcement on the server.

Acceptance evidence covers runtime changes to supported fields, selections, media and radius with the same installed test APK, compatibility responses, resume on the assigned revision, preservation of stored values across field and option changes, and existing completion and privacy regressions.

### T004 Integrated validation, publication and rollback

Follows local validation of T003 within the owner-authorized implementation sequence. Use one local integrated scenario across the protected database, API, Founder Center and Android. Publish field/order/choice, media and radius changes to the authorized test cohorts, observe effective behavior in the running backend and installed APK, and demonstrate rollback as a new auditable event. Cover staff denials, stale revisions, concurrent publication and writes, in-flight uploads, lifetime of existing answers and media, recovery from a backup, and the separate location, privacy, legal and security boundaries. Record exact artifacts and test results for independent review and owner acceptance. Restricted hosted validation and activation require their own authorization.

Acceptance evidence shows new, incomplete and completed profiles behave according to the explicitly approved cohort policy. Compare profiles and existing media before and after publication and rollback, prove invalid policies are rejected, verify protected ceilings and device-derived location still apply, and demonstrate supported changes through the same backend process and Android APK.

## Standing protections

Preserve D221 functional-first development, D225 durable production-quality policy, and D243 device-derived foreground location. Legal receipts, adult eligibility, authentication and restrictions, private storage and authorization, field visibility, geographic privacy and separate verification and discovery eligibility remain protected. Founder Center configuration cannot make exact coordinates public, reintroduce a manual physical city override, open a market, activate discovery, or grant access to private media. P6.1 covers onboarding configuration through T004. P7 and public availability remain separately gated.
