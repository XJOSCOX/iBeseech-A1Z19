# Development Roadmap

P1 competitive research is Complete and owner-accepted under D083–D084. OD-004 is Resolved. P2.1–P2.19 are Complete and Owner-Accepted under D093. P3 was authorized under D099 and is Completed under D152. P3-T001 is Completed under D102. P3-T002 is Completed under D104. P3-T003 is Completed under D107. P3-T004 is Completed with conditional acceptance under D109. P3-T005 is Completed under D111. P3-T005A is Completed under D113. P3-T006 is Completed under D115. P3-T007 is Completed under D117. P3-T008 and P3-T009 are Completed under D120. P3-T010 is Completed under D122. P3-T011 and P3-T012 are Completed under D126. P3-T013 and P3-T014 are Completed under D128. P3-T015, P3-T016 and P3-T017 are Completed under D131. P3-T018 and P3-T019 are Completed under D134. P3-T020 and P3-T021 are Completed under D136. P3-T021A is Completed under D139. P4 is Completed under D196 within the revised restricted Development scope. P5 is Completed under D210 at 100% of the approved local scope. P6 is Completed for restricted Development under D246. P7 is Completed for the accepted Development scope under D274. P7-T001 was accepted under D263 and T002–T007 under D274. P8.1-T001 design is Completed under D277. Later P8 tasks and P9–P33 remain Planned. [P2 final approval record](P2_FINAL_APPROVAL_RECORD.md). [P1 final approval record](P1_FINAL_APPROVAL_RECORD.md) · [Research report](P1_RESEARCH_REPORT.md).

P0.10 and P0 are Complete after final owner acceptance and local reconciliation. P3 was authorized under D099 and is Completed under D152. P3-T001 is Completed under D102. P3-T002 is Completed under D104. P3-T003 is Completed under D107. P3-T004 is Completed with conditional acceptance under D109. P3-T005 is Completed under D111. P3-T005A is Completed under D113. P3-T006 is Completed under D115. P3-T007 is Completed under D117. P3-T008 and P3-T009 are Completed under D120. P3-T010 is Completed under D122. P3-T011 and P3-T012 are Completed under D126. P3-T013 and P3-T014 are Completed under D128. P3-T015, P3-T016 and P3-T017 are Completed under D131. P3-T018 and P3-T019 are Completed under D134. P3-T020 and P3-T021 are Completed under D136. P3-T021A is Completed under D139. P4 is Completed under D196 within the revised restricted Development scope. P5 is Completed under D210 at 100% of the approved local scope. P6 is Completed for restricted Development under D246. P7 is Completed for the accepted Development scope under D274. P7-T001 was accepted under D263 and T002–T007 under D274. P8.1-T001 design is Completed under D277. Later P8 tasks and P9–P33 remain Planned. From P3, D073–D079 require individually authorized tasks with test evidence and owner acceptance. [Final approval](P0_FINAL_APPROVAL_RECORD.md) · [Task workflow](Tasks/TASK_WORKFLOW.md).

P0.9.1–P0.9.8 were owner-approved under D063–D070. P0.9.9 tracks locally verified consolidation. P0.10 final owner approval is recorded. D081 approved P1 scope and D083–D084 record final acceptance. [Readiness assessment](P0_FINAL_READINESS_ASSESSMENT.md).

The owner approved the P0.8 roadmap and workflow under D054–D062. P0.8.10 records documentation reconciliation. P0.9 consolidation is recorded in the [consolidation report](P0_DOCUMENTATION_CONSOLIDATION_REPORT.md). P0.10 final P0 approval is recorded. P3–P33 are Planned and separately gated. See the [phase matrix](PHASE_DEPENDENCY_MATRIX.md), [milestones](DEVELOPMENT_MILESTONES.md), [workflow](DEVELOPMENT_WORKFLOW.md) and [release gates](RELEASE_GATE_SPECIFICATION.md).

## P0.8.2 — Revised development roadmap

Preserve existing P0–P33 phase identifiers.

Execution order follows approved dependencies rather than numerical order alone.

### Stage A — Planning and architecture

- P0: Product vision, governance and business model.
- P1: Competitive research and feature analysis. Complete and owner-accepted.
- P2: Technical architecture, UI/UX and implementation specifications, including the [P2.19 engineering standards](ENGINEERING_STANDARDS.md). Complete and Owner-Accepted under D093.

### Stage B — Application foundation

- D147 inserts [P3-T025A](Tasks/Completed/P3-T025A.md) after Completed P3-T025 and before P3-T026. D148 authorizes only these foundation corrections and their local verification. P3-T026 retains its identifier. D151 authorizes [Final Foundation Acceptance](Tasks/Completed/P3-T026.md) after D150 closure. D152 completes P3-T026 and P3 at 100%, with 29 completed tasks and zero active. At D152 closure, no P4 task was active.
- P3: Repository, environment and database foundations, backend, Android and restricted local administration shells. D097 uses a primary restricted Supabase/Render Development environment when individually authorized. Capacity work is limited to explicitly required foundation configuration contracts. D099 authorizes P3. D102 closes [P3-T001](Tasks/Completed/P3-T001.md). D103 authorized [P3-T002](Tasks/Completed/P3-T002.md), which closed under D104. D105 authorized [P3-T003](Tasks/Completed/P3-T003.md), which closed under D107. D108 authorized [P3-T004](Tasks/Completed/P3-T004.md) for Supabase setup. D109 records conditional closure and outstanding security verification. D110 authorized [P3-T005](Tasks/Completed/P3-T005.md) for the database foundation. D111 closes that work and requires [P3-T005A](Tasks/Completed/P3-T005A.md) before schema creation or hosted backend database access. D112 authorized the security task and D113 records its completion. D114 authorized the local [P3-T006](Tasks/Completed/P3-T006.md) API foundation. D115 records acceptance. D116 authorizes [P3-T007](Tasks/Completed/P3-T007.md), which closed under D117 after independent review and owner acceptance.
- P4: Authentication and account lifecycle, including functional Android authentication. D194 narrows P4 acceptance to functional restricted Development email/password authentication. The original D157 Google integration and activation tasks are deferred until the core dating application is substantially developed. Email OTP, Facebook and phone authentication remain deferred. Verified email OTP, delivery setup and password retirement are a separate mandatory pre-Production milestone outside P4 completion. Include D098 new-account admission, capacity and provider reconciliation in the applicable authentication tasks. D157 supersedes the [historical D154 roadmap](P4_D154_HISTORICAL_TASK_INVENTORY.md) with the [eleven-task P4 roadmap](P4_PROPOSED_TASK_INVENTORY.md). [P4-T001](Tasks/Completed/P4-T001.md) is Completed under D158. [P4-T002](Tasks/Completed/P4-T002.md) is Completed under D165. [P4-T003](Tasks/Completed/P4-T003.md) is Completed under D169. D173 inserts [P4-T003A](Tasks/Completed/P4-T003A.md) before T004 in the twelve-task roadmap. D174 closes T003A and brings P4 to four of twelve tasks completed. D176 closes [P4-T004](Tasks/Completed/P4-T004.md) after the D175 authorization. D177 expands P4 to thirteen tasks. [P4-T004A](Tasks/Completed/P4-T004A.md) is Completed under D179. [P4-T005](Tasks/Completed/P4-T005.md) is Completed under D181. [P4-T006](Tasks/Completed/P4-T006.md) is Completed under D184 after the D183 disabled rollout. [P4-T007](Tasks/Completed/P4-T007.md) is Completed under D193. P4-T008 and P4-T009 are deferred and unregistered. D195 authorized the P4-T010 and P4-T011 evidence group in that order. D196 individually accepts both tasks and completes P4 at 100% of its revised scope. P5 remains Planned and unregistered. [Final evidence](P4_FINAL_ACCEPTANCE_EVIDENCE.md)
- P5: Five-role authorization, functional access packages and secured Founder Center foundation. Include authorized D098 registration capacity views and operational controls. D198 approves the roadmap. D201 authorized T001 and D205 closed T002. D206 and D207 approve the local administrative policies and sequential T003–T004 group. D208 accepted both. D209 authorized T005 and T006. D210 completed P5 within its approved local scope. D211 authorizes the exact member API rollout with the existing P4 schema. [Approved inventory and implementation sequence](P5_IMPLEMENTATION_PLAN.md)
- P6: Onboarding, profiles, preferences, profile media and privacy. D212 authorizes planning only. D213 adds planned backend release identification and revises onboarding and profile media requirements. D214 approved the roadmap. D215 authorizes only T001 and T002 in sequence. [Proposed implementation roadmap](P6_PROPOSED_IMPLEMENTATION_ROADMAP.md)

- P6.1: Completed for current Development under D259. Administration Center Foundation under D251, then the four Dynamic Onboarding Management tasks authorized under D247. T001 through T004 and the associated Founder Center improvements are accepted. [Closure](P6_1_DYNAMIC_ONBOARDING_RELEASE.md#final-development-acceptance-under-d259)

D221 prioritizes functional local development and defers production performance, sizing, scaling and load testing to pre-launch. Temporary hosting limits affect the roadmap only when they prevent necessary functional testing.

### Stage C — Core dating experience

- P7: Location-based discovery, browsing, swiping and search. Completed for Development under D274 after acceptance of T001 under D263 and T002–T007 as an integrated release. [T001 contract](P7_T001_DISCOVERY_CONTRACT.md) · [Implementation plan](P7_DISCOVERY_IMPLEMENTATION_PLAN.md)
- P8: Sequential subphases under D275 and D284. D291 completes P8.1 for the approved Development scope following hosted and two-device acceptance.
  - P8.1: Verification architecture and reciprocal Discovery eligibility for Level 0 and the Level 1/2 cohort. Real verification processing remains in P12. [P8.1 plan](P8_1_VERIFICATION_ELIGIBILITY_PLAN.md) [P8.1-T001 contract](P8_1_VERIFICATION_PRIVACY_CONTRACT.md)
  - P8.2: Completed for Development under D326. D293 authorizes normal Development registration up to 20 total members with private APK distribution to intended adult testers. The accepted scope includes ordinary Level 0 registration and Discovery, Home, Current and Dating location, and signed Founder Market Management. All seven tasks are Completed. D326 accepted Build 16 with 56 migrations at that checkpoint. The current D336 Development baseline is Build 17 with 59 migrations, US-only authorization and the same shared one-minute Free refresh. [D326 closure](P8_2_OWNER_ACCEPTANCE_CHECKLIST.md#d326-final-development-acceptance)
  - P8.2-R: Sequential stabilization before P8.3 under D327. D336 closes R1 Backend Audit and Stabilization after the integrated Build 17 and hosted Development acceptance. R2 covers Android and member experience and R3 covers the Founder Center web application. D338 closes R2.1 after targeted R2.2 review and authorizes only corrective group R2.3-A after D106. D339 accepts and closes R2.3-A and authorizes R2.3-B after the D106 checkpoint. D340 closes R2.3-B and authorizes R2.3-C after D106. D341 closes R2.3-C and authorizes R2.3-D after D106. D343 closes R2.3-D and authorizes R2.4 after D106. D344 closes R2.4 and R2 for Development after final targeted D092 review and nine owner-reported physical passes. [R2 closure](Tasks/Completed/P8.2-R2.4.md#d344-final-d092-acceptance-and-d106-closure) R3 remains planned. P8.3 retains the applicable stabilization and interaction-policy prerequisites. [R2.1 task](Tasks/Completed/P8.2-R2.1.md) [Final R1 closure](Tasks/Completed/P8.2-R1.4.md#d336-final-d092-acceptance-and-r1-closure) · [Corrective groups](audits/P8_2_R1_1/CORRECTIVE_GROUPS.md)
  - RT: Dedicated Real-Time Communication Foundation under D345, after R2 and before R3 and P8.3. RT.1 establishes architecture and technical contracts. RT.2 builds the backend gateway and event foundation, RT.3 adds the shared Android connection manager, RT.4 integrates Discovery, and RT.5 covers integrated security, performance and device acceptance. Each task requires separate authorization. [RT architecture](RT_1_ARCHITECTURE.md) · [Task sequence](RT_1_CAPACITY_AND_RELEASE.md#release-sequence-and-acceptance)
  - UXP: User Experience and Performance under D360. Planned after accepted RT.5 and R3 and before P8.3. UXP.1–UXP.7 cover all existing Android functionality and require separate start authorization. [Phase and benchmark plan](UXP_PERFORMANCE_PLAN.md). D364 prioritizes the limited startup and responsiveness audit while UXP implementation remains gated. [Audit](audits/UXP_STARTUP_AUDIT.md)
  - P8.3: Preserve the original scope of Likes, Passes, Super Likes, First Impressions, Rewinds, Boosts, membership entitlements and configurable limits. [Proposed P8.3 plan](P8_3_MEMBER_INTERACTION_PLAN.md) is ready for owner review. D326 closes P8.2. P8.3 awaits owner approval of the interaction policies and explicit task authorization.
  - P8.4: Real-Member Transition and Development Cleanup. Planned after P8.3 acceptance and before P9. With separate authorization and a verified backup, remove confirmed synthetic hosted member accounts and associated test data within approved scope. Preserve genuine testers and their data and rights, Founder administration, infrastructure, schema, migration history, published policies, security controls and required audit records. End simulated verification and artificial entitlements in the hosted real-member environment and keep synthetic fixtures isolated. The owner registers a new ordinary personal member account through the normal app flow. From P8.4 onward, protect genuine member data across releases and operate to Production standards while development continues. Destructive resets and exceptional approval paths for ordinary registration or Discovery remain prohibited. Public Production launch retains its own requirements. [Transition workflow](DEVELOPMENT_WORKFLOW.md#p84-real-member-transition-and-development-cleanup)
- P9: Mutual matching and connections after P8.4 acceptance. P8.3 interactions remain a prerequisite.
- P10: Private text messaging.
- P11: Notifications.

### Stage D — Verification, safety and governance

- P12: Photo and video verification, optional identity verification and age assurance.
- P13: Trust, safety, targeted safety screening and scam prevention.
- P14: Moderation, restrictions and independent appeals.
- P15: Founder operations, legal compliance and privacy rights.

Safety and authorization foundations must be integrated throughout earlier phases.

P12–P15 complete and validate operational safety capabilities rather than introducing security and privacy for the first time.

Earlier dating functionality must use synthetic data and authorized test accounts only.

### Stage E — Advanced dating and subscriptions

- P16: Compatibility and recommendation engine.
- P17: Reusable Dating Program Engine for scheduled and continuous programs.
- P18: Hot Match.
- P18.1: Beyond Borders. Required for the initial Android launch under D273. Voluntary international dating is available 24/7 through Events alongside Hot Match, using P17. Membership benefits and participation rules are decided during P18.1 planning.
- P19: Membership subscriptions and payments.

Introduce server-side membership entitlement architecture during foundation development.

Do not wait until P19 to implement entitlement enforcement.

Payment processing and billing activation remain separately gated.

### Stage F — Android completion and release

- P20: Android integration, completion and optimization.
- P23: Public website and Help Center completion.
- P24: Functional and integration testing.
- P25: Security, privacy and performance audits. Retain independent location privacy and provider-managed retention and recovery evidence. Under D221, benchmark Discovery and related workloads at 100, 1,000 and 10,000 members on representative infrastructure.
- P26: Closed alpha.
- P27: Regional beta.
- P28: Android production readiness and launch.

### Stage G — Post-Android expansion

- P21: Native iOS application.
- P22: Member web dating application.
- P29: Additional dating programs.
- P30: International expansion.
- P31: Advanced recommendations.
- P32: Evaluate voice and video functionality.
- P33: Continuous improvement.

P21 and P22 must not block P28.

Android must launch independently after satisfying all applicable readiness gates.

iOS development follows Android launch under the approved roadmap.

Member web dating follows mobile development.

Future dating programs and international expansion require separate implementation and activation approval.

## P0 subphases

| Phase | Scope |
|---|---|
| P0.0 | Documentation audit |
| P0.1 | Brand and identity |
| P0.2 | Business model and pricing |
| P0.3 | Membership feature matrix |
| P0.4 | Detailed dating program specification |
| P0.5 | Markets and audience |
| P0.6 | Governance and administration |
| P0.7 | Application scope |
| P0.8 | Roadmap reconciliation |
| P0.9 | Documentation consolidation |
| P0.10 | Final P0 approval |

Prior owner approvals and outstanding decisions remain recorded in the [Progress Register](PROGRESS_REGISTER.md). Historical phase IDs remain valid. P21 and P22 follow P28 in execution despite their numbering.

D132 changes only Android application environments. Development is enabled, Production is reserved, and Local and Staging are backend/testing concepts rather than Android variants. See the [Android environment guide](ANDROID_ENVIRONMENT_CONFIGURATION.md).

D137 inserts P3-T021A, Android Legal Entry and Authentication Preview, after P3-T021 and before P3-T022, without renumbering. D138 defines the one-time welcome and separates it from future P4 policy acceptance and authentication. [Task](Tasks/Completed/P3-T021A.md).

D140–D141 keep the Founder Center local and authorize P3-T022 followed by P3-T023. D142 closes both after owner acceptance. Later tasks remain subject to individual authorization. [Task register](Tasks/TASK_REGISTER.md).

## D308 Android and Google Play release compliance

P8.2 establishes the Android permission baseline and merged-manifest validation. Every Android feature and dependency change keeps the inventory current. P11 owns notification permission and SDK evidence, P12 owns permission minimization for verification, and P13–P15 own child safety, reporting, privacy rights and data handling. P25 independently validates permission, SDK and sensitive data flows. P28 requires completion of the Google Play release checks for the signed Android artifact and applicable markets. [Permission inventory](ANDROID_PERMISSION_INVENTORY.md) · [Play compliance register](GOOGLE_PLAY_COMPLIANCE_REGISTER.md)

## RT and P10 follow-ups

D351 closes [persistent accepted member locations](Tasks/Completed/RT-LOC.md) under D106 and authorizes [RT.4 Live Discovery](Tasks/In%20Progress/RT.4.md). D352 requires final integrated feature acceptance on actual hosted Development with the normal Android application. RT.4 stays open through its authorized hosted rollout and acceptance. RT.5 retains separate authorization. D347 schedules the [messaging storage evaluation](Tasks/Backlog/P10-STORAGE.md) within P10 architecture and retains profile photographs and verification media in Supabase Storage.
