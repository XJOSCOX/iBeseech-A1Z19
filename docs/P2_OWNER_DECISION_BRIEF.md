# P2 Final Owner Decision Brief

P2.1–P2.19 are Complete and Owner-Accepted under D093. At the P3-T001 checkpoint, P3 was Authorized and In Progress under D099 with no active implementation task. D152 later completed P3. P4–P33 remain Planned. D093 accepts D085–D092. D094 approves the local-first foundation with synthetic data, no staff mutations and no live authentication integration in P3. D095 assigns delivery, independent repository-level review and acceptance responsibilities. D097 makes the approved restricted Render/Supabase Development environment primary for the owner and testing partner, and preserves local implementation/tests. D098 approves capacity controls with new outstanding policy choices. [P2 final approval record](P2_FINAL_APPROVAL_RECORD.md).

## Remaining authorizations and validation for the foundation

| Confirmation | Relevant decisions |
|---|---|
| Use the accepted foundation topology and demonstrate a supported local toolchain, exact compatible PostgreSQL/PostGIS, Node/Prisma, Android build intersection and reviewed migration/connectivity/recovery evidence in the applicable authorized environment. If scope includes an unresolved integration, require its compatibility proof or approve a synthetic adapter-only boundary first. | OD-005–007, OD-054 |
| Preserve the accepted monorepo boundaries, one migration history and local evidence baseline. Validate exact Prisma schema/migration placement and compatible runtime, formatting, lint, validation and scan versions. The chosen toolchain needs compatibility evidence before dependent setup. | D092, OD-005–007, OD-049, OD-054 |
| D101 approves Android Lint and ktlint temporarily, subject to successful integration validation. Detekt remains deferred until stable compatibility is demonstrated. Prerelease dependencies require explicit approval. Keep ordinary format, compile, security and review checks applicable. | D092, OD-049, OD-054 |
| P3 and its first task were separately authorized. P3-T001 is Completed under D102. Authorize any later task individually, with applicable acceptance bounds and independent review. | OD-049, D061, D073–D079 |
| Preserve the restricted local P3 staff shell with no privileged mutation routes. Privileged hosted administrative access remains prohibited until independent validation of gateway isolation, direct-origin routing and operational controls. | OD-014, OD-027–028, D087, D091 |
| If any paid or hosted service is required, provide separate purpose, limits, usage, cost, risks and alternatives, plus explicit financial and provisioning approval. D097 approves primary restricted hosted Development direction. Provisioning, deployment and optional services require individually authorized tasks. Obtain explicit approval for paid plans. | OD-007, OD-041, D080 |

## Architecture reconciliation and proposed review outcomes

- Prisma documents separate path configuration, but exact path behavior for the selected version/toolchain is untested. Validate the split or agree one co-located path without a second migration history. Final pins remain proposed. [Repository structure](REPOSITORY_STRUCTURE.md)
- Detekt compatibility evidence does not establish a supported full intersection with the proposed Android baseline. Keep its integration conditional and confirm an evidence standard before any dependent task. [Tooling evaluation](ENGINEERING_STANDARDS.md#tooling-evaluation-and-local-checks)
- Shared web tokens and contracts do not alter D087. Validate independent builds, public/server import boundaries, leak prevention and same-origin isolation before privileged hosted use. If that proof fails, request approval for a different isolation boundary. [Web standards](WEB_CODING_STANDARDS.md)
- The REST error contract distinguishes request IDs from internal correlation IDs without changing realtime event correlation or public authorization behavior. Existing event and job contracts remain authoritative for their respective envelopes. [Error handling](ERROR_HANDLING_SPECIFICATION.md)

## Outstanding decision review

No new owner choice is implied for already-approved commitments. Review of all 56 open decisions follows, including 54 preserved and two new policy items. Suggested deferrals apply only under the constrained P3 boundary above and preserve original gates. Initial P7 contract removes a technical sequencing dependency while scoring and evidence remain open. An unvalidated provider, release readiness or legal review remains open.

| Decision | Evidence or owner input still needed | Foundation boundary or timing |
|---|---|---|
| OD-001 | Brand approvals and accessibility review | P3 may use independently styled placeholders; no approved branding claim |
| OD-002 | Entity/IP/domain diligence | No public operator representations or activation; local synthetic foundation only |
| OD-003 | Banking, taxes and insurance | No financial or operating commitment |
| OD-005 | Review topology, tooling intersection and Prisma/PostGIS boundary | Foundation scope needs approved compatible runtime/DB choice |
| OD-006 | Review data/environment contract, fixture isolation and migration rollback evidence | Foundation scope needs accepted local schema and recovery criteria |
| OD-007 | Review local topology and necessary provider interfaces | Hosted service choices and quotes can defer if shell is local and adapter-only |
| OD-008 | Validate exact OTP, linking and session/revocation safety | Before actual P4 integration; P3 synthetic identity boundary only |
| OD-009 | Select delivery provider and abuse controls | Before email integration; local synthetic transport only |
| OD-010 | SMS and phone confirmation readiness | Before applicable phone testing and market-specific launch gates |
| OD-011 | Google claims and phone-first verified email | Before actual OAuth integration |
| OD-012 | Linking, last method and recovery evidence | Before related identity workflows |
| OD-013 | Approve legal-first transaction, gate precedence and reviewed documents | Before actual enrollment |
| OD-014 | AUD-001 reviewed read-only/inaccessible P4 design and denial evidence | P3 staff shell can remain inaccessible with no mutations |
| OD-015 | Location precision and retention | Before P7 location policy; synthetic/dummy data only in foundation |
| OD-016 | Travel, geography precedence and spoof-resistance policy | Before geographic enrollment/discovery |
| OD-017 | Photo minimum and profile publication | Before P6 production policy |
| OD-018 | Visibility and consent-safe contact matching | Before collection or matching |
| OD-019 | Biometrics, age, provider and lawful consent; AUD-002 | No live evidence or processing |
| OD-020 | Accessibility and video evidence duration | Before applicable verification implementation/workflow acceptance |
| OD-021 | Provider transition, outages and verification review | Before P12 integration and evidence acceptance |
| OD-022 | Offence definitions, lawful criteria; AUD-003 | No live targeted screening |
| OD-023 | Source coverage, recurring charges and cadence | Before candidate use under intended purpose |
| OD-024 | Risk-based ID and unavailable screening rules | Before P13 enforcement |
| OD-025 | Moderation holds and cumulative limits | Before P14 automation |
| OD-026 | Independent appeals and final permanent-ban appeal | Before P14 enforcement |
| OD-027 | Staff rights, package granularity and subordinate scopes | Can defer to P5 if P3 has no privileged actions; review guard boundaries first |
| OD-028 | Emergency custody, recovery and succession | Can defer specifics until P5; require review before privileged hosted activation |
| OD-029 | Late entry and cutoff pending introductions | Before P17/P18 dependent contract |
| OD-030 | Cross-region eligibility/identity | Before cross-region event implementation |
| OD-031 | Incident rescheduling scope | Before P17/P18 operator changes |
| OD-032 | DST opening decisions | Before P17 schedule implementation |
| OD-033 | Post-interaction reports, evidence and aggregate masking | Before P18 governance design approval |
| OD-034 | Event ordering and validated recovery | Draft state contracts exist; performance/recovery evidence before P18 |
| OD-035 | P7 weights/fairness; verify independent ranking | P2 specifies dependency resolution; ranking criteria/owner acceptance still before P7 |
| OD-036 | Advanced compatibility and benefit fairness | Before scored P16 and relevant benefit behavior |
| OD-037 | Entitlement and reset race policy | P3 interfaces only, full semantics before P8 |
| OD-038 | Store channel verification, disputes and settlement | Before sandbox/live scope as applicable |
| OD-039 | Regional pricing and conversion | Before market commerce |
| OD-040 | Tax/refund/grace/cancel/renewal and consumer policies | Before payment launch |
| OD-041 | Full runway, costs and unit economics | Cost model partial; spending still D080 |
| OD-042 | Privacy, rights, transfers and retention | P3 synthetic only; real-data gates remain |
| OD-043 | Case evidence, deletion and audit scope | Before live case/evidence operations |
| OD-044 | Delivery/evidence lifecycle and translation | Before messaging-dependent behavior |
| OD-045 | Market legal clearance and localized documents | Before regional activation |
| OD-046 | Staffing, support, localization and escalation | Before live operations and market launch |
| OD-047 | Capacity, sizing, SLO and pool density | Local test budget at P3, measured live acceptance later |
| OD-048 | Operational publish ranges and approvers | Approved hierarchy captured; exact settings before dependent privileged writes |
| OD-049 | Name independent reviewer and approve P3 foundation evidence | Foundation gate before acceptance and separate task authorization |
| OD-050 | Real-user alpha/beta/production gates | Outside synthetic foundation |
| OD-051 | Notification/public content and consent | Before publishing or customer messaging |
| OD-052 | Referral policy and limits | Future growth only |
| OD-053 | Rights continuity and alternate channels | Before affected real-user restrictions or outages |
| OD-054 | Android runtime, build compatibility and store criteria | Accept local build matrix before P3; storefront evidence later |
| OD-055 | Deferred clients/programs/features | Independent later decisions |
| OD-057 | Confirm proposed initial capacity, counted account states, deletion release, validation and provider reconciliation | Before dependent P4/P5 capacity enablement |
| OD-058 | Confirm proposed advisory thresholds, recipients, channels and rearm behavior | Before related P5/P11 advisories |

Keep design proposals (e.g. presence timings, telemetry sizing, RPO/RTO and design visuals) pending applicable review. Decide exact email OTP fallback and identity integration before P4, same-origin isolated release feasibility before privileged hosted use, event policy before dependent transitions, and regional activation only against D084's full checklist. [Authoritative decision register](OUTSTANDING_DECISION_REGISTER.md).
