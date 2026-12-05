# RT.1 Real-Time Communication Foundation

**D345 authorizes architecture and isolated investigation.** D346 records D092 independent architectural review and owner acceptance. The [RT.2 candidate handoff](audits/RT_2/PROTOCOL.md) records the implementation contract for future RT.3 work. Build 17 at 7c85330423a29f6213ffb4c05f755a1eda1cb1e9, 59 migrations, and Android runtime 86fec691c38310a32da86ef6445a0cba02066fa2 are the accepted Development baselines. D082, D089, D186, D189, D221, D261, D269, D317, D323 and D342 continue to govern. Phase order is R1 → R2 → RT.1–RT.5 → R3 → P8.3, each separately authorized. Existing P8.3 interaction policy gates still apply.

[Incident and source evidence](audits/RT_1/DISCOVERY.md) · [Protocol and protection](RT_1_PROTOCOL.md) · [Capacity and release plan](RT_1_CAPACITY_AND_RELEASE.md)

## Accepted surfaces and integration points

| Existing surface | Boundary to preserve and proposed integration |
|---|---|
| NestJS/Fastify member API and separate signed Founder runtime | REST still owns public API queries and mutations. Mount one member WSS endpoint on approved HTTPS origins in the same deployment. Founder access, signatures, MFA and connection pool stay separate. No staff sockets in RT. Reuse safe error contracts, operational readiness semantics and R1.3-A drain/disposal. |
| Protected Postgres routines, policies and storage | Business operations run under existing bounded actor/runtime routines. Use the same transaction for a durable write and its outbox action when required. Inventory media finalization, account/restriction/auth revocation, member privacy/location/preference and Founder policy commit paths. Emit from the authoritative owner of each transaction, including workers, rather than inferring success from controller callbacks. Keep forced RLS, worker privileges, fixed search paths, protected schema, separate migrator/runtime and no raw CDC. |
| Auth, R1 durable credential protection and R2 session custody | Validate access token digest, session/environment, generation and deadlines through existing auth APIs. Preserve single-flight rotation, immediate local retirement and operation cancellation. Add bounded gateway session ownership and committed revocation signals. Apply event-level authorization separately from handshake authentication. |
| D269 presence | Continue using bounded session leases and existing foreground endpoint. Keep Recently Active separate. Socket pings provide transport liveness and never refresh session or presence. Later visible presence invalidation requires explicit authorization and coarse disclosure. |
| Discover, Search, detail and media | Preserve existing capability preflight, actor/entitlement/market checks, reciprocal proximity and preferences, snapshot/cursor accounting, query budgets, ranking and impression records, detail authorization and D342 media lease behavior. Invalidations cause authorized reads and supply no new source of eligibility. |
| Android entry, location and protected cache | Reuse R2 application session custody, lifecycle/deadline coordination and cancellable networking. Connection is app-scoped, per authenticated active session, while feature subscriptions and UI state follow actual routes. Preserve cold/resume semantics, permission gate, one-minute shared Free allowance and media expiry. |
| Runtime configuration | Use centralized config with distinct private Local/Render profiles, tracked examples and D189 verification. RT default disabled. Proposed numeric limits need review and RT.5 validation. Protected invariants have non-bypassable ceilings. Production approval and prerequisites stay separate. |

The [R1 operation inventory](audits/P8_2_R1_1/r14/operation-inventory.json), [effective authorization and regressions](audits/P8_2_R1_1/r14/REPORT.md), [R2 Android inventory](audits/P8_2_R2_4/inventory.json), [R2 integrated evidence](audits/P8_2_R2_4/REPORT.md), [API architecture](API_ARCHITECTURE.md) and [baseline real-time principles](REALTIME_ARCHITECTURE.md) provide the accepted starting surfaces. Existing event-like mechanisms are REST-triggered state changes, mutable presence leases, bounded database/worker maintenance, signed audit entries, and Android state flows/foreground observers. These have distinct lifecycles. None is an application-wide server-to-client event bus.

## Architecture decisions proposed for review

| Decision | Selected design | Rationale and boundary |
|---|---|---|
| Transport | REST plus backend-owned WSS multiplexing | One negotiation and session across features. Socket handles control and projections, and clients obtain facts and mutations through authoritative APIs. |
| Internal delivery | Protected transaction outbox plus replaceable distribution and work interfaces | Durable acceptance survives process failure. No new provider at this stage. Workers lease/claim fairly, release before network calls, and recheck authorization before projection. |
| Invalidation | Bounded expiring dirty scopes, coalesced publication and REST recovery | Dirty scopes cover post-commit loss and bursts without an event log per change. Scope selection uses broad safe internal routing then final actor authorization. |
| Adapters | Separate bounded durable work store, wake signal, transport fanout and authorized projector | Shims for existing PostgreSQL and local socket maps. Later brokers distribute opaque work references behind the same interfaces. Canonical delivery state stays protected and recoverable across replacement. |
| Presence and push | Keep D269 source, adapt future notification delivery separately | Socket liveness is distinct from presence. Future FCM uses authorized generic prompts, explicit permission where applicable and a protected read on open. |
| Geography | No coordinate disclosure or event-driven GPS | Effective origin transitions undergo existing protected predicates. Every final query retains reciprocal eligibility. |

~~~mermaid
flowchart LR
  A[Android session custody] --> R[Authoritative REST]
  A --> W[Authenticated WSS gateway]
  R --> P[Protected PostgreSQL routines]
  P --> D[Domain state]
  P --> O[Durable outbox or dirty scope]
  O --> Q[Bounded processor]
  Q --> F[Replaceable distribution]
  F --> W
  W --> V[Recipient projection and session fence]
  V --> A
  V --> P
  Q -. Future approved notification adapter .-> N[Generic push]
~~~

## Android connection lifecycle

One application-level owner observes restored authenticated session generation, actual OS foreground state, approved origin and connectivity. Start after session resolution, in parallel with usable dashboard rendering and independent of GPS. Foreground start or handoff waits for usable network, uses current access custody, and obtains one socket for the active session. Background stops subscriptions and closes promptly. Activity/configuration recreation shares the app owner while the app process lives. Process death drops volatile cursors and performs normal authoritative recovery. No background acquisition, new wake lock, polling timer or unrelated request on heartbeat.

On transport loss retry at 0.5, 1, 2, 4, 8, 16 and capped 30-second delays with full jitter, honoring bounded server retry instructions. Schedule one retry only, reset the exponent after a 30-second healthy connection, park while offline, and coalesce foreground/network/refresh signals. After eight consecutive failures schedule a single recovery attempt per 60 seconds while foreground and active, with server backoff prioritized. Unsupported version or disabled capability falls back to REST for that server session. Activation capabilities are read through existing REST bootstrap/maintenance seams. A canceled older generation cannot attach, deliver an event, update UI, or write credentials after handoff or sign-out. On signed denial, credential expiry or revocation use the existing session lifecycle, not a separate refresh owner. Close and clear routes, cursors, delta dedup and auth-bound media on confirmed session loss. Keep D342 lease timers and fresh authorized media delivery unchanged.

Feature handlers receive typed hints scoped to the current generation and subscription. Maintain bounded recent event dedup (proposed 256 IDs per subscription, capped by connection budget), track monotonic revisions in the correct epoch, and use one work slot per affected feature. Lost event cursor, unsupported revision or stream gap triggers bounded REST reconciliation. Process-local Android cache is scoped to session, never assumed durable. Keep WebSocket timeout/cancellation isolation so protected socket I/O cannot delay sign-out. Reconnect and resume do not reset navigation, drafts, scroll, search, traversal or saved filters.

## Discovery delivery

Commit sources are completed/eligible onboarding, account lifecycle and restriction, block/visibility/verification/entitlement, profile/media eligibility, preference mutations, active market or matching policy publication, and effective Home/Current/remote origin transitions. Expiry and scheduled policy transitions are deadline-driven and reconciled on resume. A GPS update that does not change the eligibility dependency need not signal every viewer. Use actual committed coarse internal effective-scope old/new change, never coordinates on the wire. Generate self invalidation where own authorization/inputs changed. For cross-viewer route hints derive destinations from bounded active subscriptions, scope relevance across both directions, and ordinary authorization. For disappearing access use prior authorized/presented view scopes or generic fixed-cadence stale marking, without acknowledging whether any specific profile exists or why one went away. Pair-aware invalidation and current eligibility checks must protect media/detail. Avoid market-wide event fanout for one profile transition and avoid exposing candidate counts, linked identities, cohorts, location identifiers, blocks or event causes. If safe targeting is uncertain, omit the cross-member hint and use bounded authorized recovery. Treat generic invalidation timing as sensitive and measure inference risk.

~~~mermaid
sequenceDiagram
  participant U as Eligible member mutation
  participant P as Protected database
  participant G as Processor and gateway
  participant A as Foreground Android
  U->>P: Commit effective change and mark affected internal scopes dirty
  P-->>G: Coalesced wake hint
  G->>P: Confirm current viewer scope and authorization
  G-->>A: discovery.invalidate (subscription revision)
  A->>P: Authorized REST reconciliation using current filters
  P-->>A: Authorized query result or canonical state
~~~

- **Empty Discover or Search.** When the visible feed has no profiles, permit one coalesced first-page query with the effective saved and transient filters. Resume or reconnect marks an empty view dirty once, even after a missed hint. Empty, missing location and transient failure are distinct states. Show actionable native recovery for missing evidence, respect location access and allowances, and prevent unbounded queries when location is invalid. Feed sync never requests device fixes, challenges or proofs. Clearing transient filters never silently edits durable preferences.
- **Active browse.** Keep the current authorized profile, card order, scroll and filter draft. Revalidate displayed authorization separately using the existing detail path, without a feed exposure increment. Remove confirmed unauthorized profiles, invalidate all affected media through R2, and move deliberately to the next authorized item. Transient failure leaves usable authorized state subject to existing expiry. Mark the next traversal dirty. Items that become eligible appear at the next safe boundary. Do not splice ranking from another snapshot into an existing cursor chain. No background first-page request that books impressions for a hidden set.
- **Pagination and impression contract.** Continue existing snapshot, cursor TTL, live final authorization, budgets, and exact dedupe/impression rules. If the cursor is invalid return to a versioned first-page boundary, deduping seen IDs in bounded traversal state. Refresh later at a safe UI boundary, preserving current filters and scroll anchors. Changes in account/session, filter signature, authorization epoch or selected dating origin fence in-flight responses. When privacy is uncertain, hide affected content while checking. Use coarse distance and existing disclosure policy in all origins.
- **Coalescing and budgets.** One revision per server-side scope per short window, initial 250 ms server coalesce and 250 ms client quiet period capped at 750 ms. Use one in-flight query and at most one queued dirty marker per visible mode and effective filter signature. Respect server query quotas and retry deadlines without a parallel client bypass. Background and off-route invalidations only mark the active scope dirty in memory. Never retry continuously on network outage. Proposed healthy Development target is first eligible profile surfaced in empty visible Discover within 1–3 seconds from committed change, subject to current permission, capacity, policy and quota and measured end-to-end in RT.5. Record initial onboarding, both movement directions and duplicate/missed signals separately.

### Future integration

P8.3 Likes, Super Likes, First Impressions, Matches and related counters use idempotent domain commits and authorized inbox projections with tier and identity masking. P10 Chat decides durable content storage, encrypted local storage and key lifecycle, server retention and deletion, end-to-end encryption feasibility, multi-device sync, backup/restore and abuse-report access, moderation evidence and media storage. RT supplies only ordered acceptance/projection seams. Typing and online signals are expiring best-effort. Read receipts need consent and applicable tier and use monotonic high-water state. Events and Hot Match use existing program, market and interaction authority plus durable transitions, expiring timers and generic updates. Push delivery, retention, notification suppression, user consent and staff statistics need the appropriate later approval. No future business logic or cryptographic protocol is introduced here.

| Future contract | Required integration evidence |
|---|---|
| [Messaging](MESSAGING_SPECIFICATION.md) | Preserve the existing approved product limits, including max 5,000 characters, 15-minute edits and 24-hour delete-for-everyone. The RT projection never carries content, and its frame caps do not become REST content limits. Match/unmatch, block and participant state fence send, read, replay and recovery. Temporary program conversations keep distinct rights and media rules. |
| [Notifications](NOTIFICATION_SPECIFICATION.md) | Per-category preferences and consent, muted conversations, quiet hours and protected device ownership. Push tokens are bound to sessions/devices and revoked appropriately. A notification is an authorized hint and opening it resolves current visibility. |
| [Events](EVENTS_SECTION_SPECIFICATION.md) and [Hot Match](HOT_MATCH_TECHNICAL_SPECIFICATION.md) | Commit program registration and state with authoritative deadlines and current eligibility. Rapid countdown changes are locally derived from a server timestamp. Preserve no-paid-priority, geographies, consent, temporary conversation access and later reviewed cleanup/reporting rights. |

## Subsequent owner directions

D348 makes [persistent accepted member locations](Tasks/In%20Progress/RT-LOC.md) an RT.4 acceptance prerequisite. A successful change in effective Dating location can be coupled to an authorized dirty scope within the transaction. RT.2 preserves the current runtime location policies pending that separate task.

D347 preserves Supabase Storage for profile and verification objects. [P10 storage planning](Tasks/Backlog/P10-STORAGE.md) will evaluate R2 for Messaging and encrypted archives/backups with PostgreSQL authoritative for structured data.
