# Real-Time Feature Research

D089 records the later [real-time architecture](REALTIME_ARCHITECTURE.md). This research retains evidence limitations and historical alternatives. Provider readiness and proposed timing targets remain gated.

P1 desk research, 2026-11-29. UI behavior and public descriptions are evidence only for the documented audience or client. No competitor WebSockets, Redis, Firebase, event transport, sync protocol or delivery SLA was verified. [Source register](P1_RESEARCH_SOURCE_REGISTER.md).

| Research dimension | Observable behavior or source evidence | Limitation |
|---|---|---|
| Online/offline presence | TI07: Online Now is a recent-activity window. BA06: activity dot. BU08: explicit absence of online/activity status. | No direct proof of instantaneous offline detection. |
| Last active timestamps | HI07 and TI06: coarse recent/activity labels; BA06 documents status dots. | Exact timestamps not established by these labels. |
| Activity visibility | TI06 TI07, HI07, BA07 provide controls. BU08 omits activity status. | Separate member setting and display rule; no sharing inference. |
| Recently active indicators | TI06, HI07, BA06; CM03 offers a Recently Active grouping. | Filter, badge and connection state differ. |
| Typing indicators | No sufficiently clear evidence in sample. | Keep approved iBeseech feature; validation pending. |
| Instant messaging | TI02 BU08 HI10 BA06 OK02 FB01 MA03 CM03 HA02 EH02 document conversations. | Operator UI functionality only; latency not measured. |
| Message delivery receipts | EH09 distinguishes delivered from read. | No protocol, ordering or universal delivery guarantee. |
| Read receipts | BA02 paid Credit item; OK02, MA02 and CM03 paid; EH09 status; BU08 explicitly absent. | No unverified tier or consent assumptions. |
| New likes | TI02 BU02 HI02 MA03 CM03 HA07 document inboxes/counters/notice game. | Immediate update behavior unverified. |
| Super Likes | TI01, BU02, HI02, OK02, CM03, HA06 reference priority interaction products. | No definitive instant notification SLA. |
| Mutual match notifications | MA03 documents subscriber match counter; TI13 documents notification controls. | Counter, push and live client state are distinct. |
| Unread counters | MA03 documents unread styling and subscriber match count; BU08 unread filter. | Do not infer numerical unread counts beyond described surface. |
| Live chat-list updates | BA06 BU08 MA03 document chat or inbox surfaces. | Reactivity, replay and synchronization unknown. |
| Discovery feed updates | CM04 publishes a batch, HA03 markets real-time crossed paths, TI14 reports activity-triggered test. | Batch and proximity are not interchangeable with live feed replication. |
| Live dating event participation | TI14 scoped iOS Surge test; MA09 UK events; FB04 historical events/groups. | No verified recurring queue matching equivalent to Hot Match. |
| Real-time introductions | FB01 announced weekly surprise recommendation; CM04 batch. | Neither verifies immediate paired introductions. |
| Event countdowns | BU05 match reply clock, CM06 conversation expiry. | These are communication timers, not event countdowns. |
| Connection recovery | No public product contract retained. | Test disconnect/reconnect before implementation claims. |
| Cross-device synchronization | TI03 BA03 MA03 document multiple clients. | State and cross-device freshness not established. |
| Push notifications | TI13 notification controls; HA07 notified game; Firebase RT03 candidate for Android delivery. | No underlying competitor transport or guaranteed delivery. |

## D082 owner-approved iBeseech requirement

Provide accurate current online presence and display recently active status or last-active information separately. Free activity privacy controls apply to online status and last-active visibility. Provide real-time messaging and live conversation updates, instant likes and mutual matches, live discovery updates, real-time Hot Match and notifications, immediate enforcement of blocks and restrictions, and authorized administrative updates, including applicable verification and account status changes. Eligibility, entitlements, blocking, visibility and contact consent apply before disclosure. Live video streaming and a social posting feed remain excluded. Provider selection, event contracts, presence expiration, connection recovery and infrastructure remain pending P2. [Privacy](PRIVACY_ARCHITECTURE.md) · [Hot Match](HOT_MATCH_SPECIFICATION.md) · [Decision Register](DECISION_REGISTER.md).

## P2 comparison only

| Candidate | Evaluation concern | Evidence or test needed |
|---|---|---|
| Supabase Realtime | Authorization for private topics, Postgres changes versus application-projected events, presence state and channel isolation. RT01 RT02 | Verify per-recipient RLS/topic access, safe allow-listed payloads, reconnection and cross-region budget. |
| Custom authenticated WebSockets | Application ownership of channel auth, sequencing, fan-out, reconnect and revocation. | Compare operational load, presence staleness and portability at approved scale. |
| Hybrid | Keep authoritative writes in backend; compare managed channels with a custom gateway or push as adjuncts. | Define single source of truth, event IDs, replay/deduplication, no double send. |
| Redis or equivalent | Candidate for ephemeral presence/leases and fan-out. | Define expiration, authority boundary, outage behavior and memory cost. |
| Firebase Cloud Messaging | Background Android delivery differs by payload and app state. RT03 | Evaluate privacy-safe notification text and re-fetch authoritative state. |

Do not select a provider in P1. P2 decisions include heartbeat, TTL, activity defaults, authorized projections, ordering, retries, offline reconciliation, cross-device behavior, cost, residency and metrics. Treat presence as a censored, potentially stale signal. Blocking and restrictions must prevent replay or stale subscriptions from disclosing revoked data. Applicable phases P5, P7, P9–P12, P14, P17–P18 and P25, linked to OD-005–OD-008, OD-034, OD-042 and OD-047. [Research report](P1_RESEARCH_REPORT.md).
