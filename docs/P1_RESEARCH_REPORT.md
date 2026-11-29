# P1 Competitive Research Report

**P1 is Complete and owner-accepted.** The owner approved scope under D081, real-time functionality under D082 and the research and all 90 dispositions under D083–D084. Evidence cutoff and acceptance date are 2026-11-29. OD-004 is Resolved. At final P1 acceptance P2 was Planned. For current status see the [P2 readiness assessment](P2_READINESS_ASSESSMENT.md). [P1 final approval record](P1_FINAL_APPROVAL_RECORD.md).

## Scope and deliverables

All ten named competitors reviewed: Tinder, Bumble, Hinge, Badoo, OkCupid, Facebook Dating, Match, Coffee Meets Bagel, happn and eharmony. The [source register](P1_RESEARCH_SOURCE_REGISTER.md) records 127 directly reviewed unique public references and 2 limited indexed extracts. Sources include operator help, US and Canadian storefront examples, regulator records, independent research and self-selected public experiences. Matrix has 74 feature dimensions. Authentication, real-time and safety analyses have separate comparison rubrics.

| Deliverable | Result |
|---|---|
| [Competitor profiles](COMPETITOR_PROFILES.md) | Ten scoped dossiers. |
| [Pricing matrix](COMPETITIVE_PRICING_MATRIX.md) | US comparison, uniquely labeled periods, visible variant prices and Canadian comparison sample. |
| [Feature matrix](COMPETITIVE_FEATURE_MATRIX.md) | 74 dimensions, documented evidence and explicit unknowns. |
| [Authentication UX](AUTHENTICATION_UX_RESEARCH.md) | Ten entry/completion comparisons and security-preserving UX hypotheses. |
| [Real-time research](REALTIME_FEATURE_RESEARCH.md) | 19 dimensions, owner-approved scope and candidate validation for P2. |
| [Safety](COMPETITIVE_SAFETY_RESEARCH.md) | Public process versus actual coverage, screening and claim limits. |
| [Market opportunities](MARKET_OPPORTUNITY_ANALYSIS.md) | Complaint evidence, qualitative limitations and competitive differentiation. |
| [Adoption register](FEATURE_ADOPTION_REGISTER.md) | 90 entries, 49 Already approved, 1 Adopt, 21 Improve, 8 Defer, 5 Reject and 6 Investigate. D082 remains approved. REC-076 adds the regional readiness checklist under D084. Improve entries require detailed specification and applicable implementation approval. |

## Findings and implications

- **Pricing.** Period-labeled US iOS samples for Match, Coffee Meets Bagel and happn exceed iBeseech’s approved $9.99 USD monthly ceiling numerically, without equivalence of offer or features. Meta describes Dating as free. Public catalogs expose multiple prices with no usable term and eharmony lists conflicting duration sets. No universal price ranking or personalized offer was inferred. TI01 BU01 HI01 BA01 OK01 FB01 MA01 CM01 CM02 HA01 EH01 EH02 EH08.
- **Product.** Free matched chat appears across several competitors. Curated batches, compatibility questionnaires and photo/prompt likes give useful experience patterns. Different free quotas, timer policies, paid privacy surfaces and monetization complicate comparison. The protected iBeseech combination of Free essential privacy, free event participation and zero paid event priority needs operating evidence, not uniqueness or superior-safety claims. OK02 HI02 HI10 FB01 MA03 CM03 CM04 CM06 EH03.
- **Real-time.** Tinder reports activity windows as long as two hours for Online Now, Bumble says it omits online/activity status and read receipts, and other products document different indicators. None establishes competitor transport or live update guarantees. D082 covers iBeseech presence, updates and reactivity with user controls, authorized event projection and blocking enforcement. TI06 TI07 BU08 HI07 BA06 EH09.
- **Safety.** Bumble documents mandatory US photo verification and Hinge describes staged or regional Face Check and optional badge flows. Match’s Colorado disclosure describes conditional registry checks when sufficient information exists, while CMB discloses no criminal background checks. Interpret operator statements by scope, not as evidence of universal screening or result accuracy. BU06 HI05 HI06 MA06 CM09.
- **Opportunity.** Public survey, anecdotal and enforcement evidence supports investigating price clarity, cancellation, safe verification recovery, report handling and privacy. Avoid frequency or comparative reliability claims. IN01–IN08.
- **Financial and operational.** Maintain protected tier amounts and permanent ad-free policy; validate fee, verification/screening, moderation and weekend queue costs before commercial activation. Real-time operations bring event fan-out, retention, presence and on-call cost. Use synthetic load and per-region sizing scenarios before adopting deployment options. [Financial Model](FINANCIAL_MODEL.md) · [Risk register](PROJECT_RISK_REGISTER.md).

## P2 evaluation docket only

| Workstream | Candidate(s) carried for evaluation | Required decision inputs |
|---|---|---|
| Database and identity | PostgreSQL, PostGIS, Supabase database hosting and Supabase Auth | Spatial query plan, regional/data-residency limits, email OTP and linking fit, provider portability and backup/restore. |
| Backend and hosting | NestJS with Fastify, Render hosting, dedicated server and VPS alternatives | Cost ranges, capacity, service isolation, recovery, staffing, patching burden and portability. Render and alternatives are research candidates, not selections. |
| Real-time and jobs | Redis/BullMQ, Supabase Realtime, custom authenticated WebSockets, hybrid, Firebase Cloud Messaging | Privacy-scoped streams, source of truth, buffering/order, stale presence, reconnection, revocation, fan-out and separate push topology. RT01–RT03. |
| Storage and network | Cloudflare R2, Cloudflare DNS and network protection | Evidence retention, signed/authorized access, cross-region costs and data processing, incident protection and portability. |
| Clients | Kotlin and Jetpack Compose Android | Accessibility, localization, reconnect/device tests, Android-first independent release readiness and operational support. |
| External providers | Email OTP, future SMS, verification/age assurance, targeted safety screening and push | Review legitimate use and law, consent, coverage, outage handling, accessibility, pricing/overage, support, data residency and vendor migration. |

The approved roadmap still governs P2 and later work. No vendor is selected, provisioned or purchased. OD-004 was resolved by owner acceptance. Other decisions and deferrals are preserved, including OD-005–OD-014, OD-019–OD-024, OD-034–OD-036, OD-041–OD-043 and OD-046–OD-050. Phase and financial authorization remain separate.

## Evidence limits and local validation

Public pages and storefronts only. No account setup, purchases, in-app regression, region simulation, live event join or identity collection. Country-by-feature coverage, full onboarding and accessibility behavior, actual checkout and refunds, private architecture, activity accuracy and screening outcomes remain limited or unknown. Public reviews have no sampling frame; no competitor frequency estimated. IN04 and PX01 are indexed-only after direct fetch restrictions.

At the research milestone, local checks verified all 108 indexed Markdown files and their internal links and anchors, ten competitors in the dossiers and specialist comparisons, 129 unique source IDs and URLs, 74 feature rows and 90 adoption entries. Selected labeled US and Canadian prices were cross-checked against the retrieved storefront extracts. The 34-phase dependency graph and earlier decision rows were preserved, with only OD-004's review status note updated. The later acceptance of REC-076 and retention of D082 are recorded under D084 and D082 respectively. No application tests ran. The task register remains empty and markets and real-user operations remain Disabled.
