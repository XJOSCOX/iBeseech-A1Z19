# Hot Match Specification

D090 defines [technical state, concurrency and recovery contracts](HOT_MATCH_TECHNICAL_SPECIFICATION.md) without changing event policies. Open OD-029–034 edge cases remain gated.

Android Events exposes approved event flows. Keep event region distinct from physical, ordinary dating and selected discovery locations. Registration and Level 1 verification gates still apply. Synthetic testing uses isolated environments. D026 schedule, reminder, queue and consent policies carry forward. [Onboarding Specification](ONBOARDING_SPECIFICATION.md) · [Development Environments](DEVELOPMENT_ENVIRONMENTS.md).

The existing photo-verified eligibility requirement uses mandatory free Level 1 Photo Verified. Level 2 Identity Verified is optional by default and is not a general Hot Match prerequisite. No new public screening badge, paid screening priority or schedule change. [Verification Review Specification](VERIFICATION_REVIEW_SPECIFICATION.md).

Market readiness and regional event activation are separate prerequisites. The approved weekend schedule, local-time rules, eligibility, queue and consent policies below carry forward. Cross-region eligibility and session identity remain open. [Market Activation Specification](MARKET_ACTIVATION_SPECIFICATION.md) · [P0.4 reconciliation report](P0_DATING_PROGRAM_RECONCILIATION_REPORT.md).

D026 records the approved P0.4 product policy. D273 adds Beyond Borders alongside Hot Match to the launch scope. Hot Match retains the scheduled rules in this specification. The [Events section](EVENTS_SECTION_SPECIFICATION.md) covers discovery, reservations and reminders. The [administration specification](ADMINISTRATION_SPECIFICATION.md) covers Event Center controls.

Preserve P0.3 voluntary entry and exit, one active partner, same-session skip exclusions, reentry after unsuccessful pairings and the remaining eligible participant's return to queue after a skip or exit. A report or block ends interaction immediately. A block prevents future pairing. Remove suspended participants immediately. A committed block or exit prevents subsequent match creation. Send cancellation notices and close canceled sessions safely.

## P0.4.2 — Regional sessions and scheduling

Hot Match operates three independent weekly sessions:

- Friday 6 PM through Saturday 2 AM.
- Saturday 6 PM through Sunday 2 AM.
- Sunday 6 PM through Monday 2 AM.

Use regional local time, IANA time zones, UTC persistence and server-authoritative timing.

Preserve advertised local opening and closing times during daylight-saving changes. Sessions normally last eight elapsed hours but may differ during clock transitions.

For nonexistent closing times, use the next valid local time. For ambiguous closing times, use the later occurrence.

Separate normal discovery location from event region.

Support eligible temporary regional participation for traveling members and authorized cross-region matchmaking.

Prevent regional changes, VPN manipulation or device clock changes from bypassing participation limits.

Preserve reciprocal mandatory preferences and existing membership discovery entitlements.

Regional activation statuses:

- Disabled.
- Coming soon.
- Pilot.
- Active.
- Paused.
- Maintenance.

Default operational settings:

- Generate upcoming sessions automatically.
- Publish schedules 30 days ahead.
- Open reservations seven days before sessions.
- Starting soon indicator: 30 minutes before opening.
- Closing soon indicator: 30 minutes before closing.
- Stop new pairings five minutes before closing.
- Existing conversations and mutual match confirmation remain available until closing.
- Close sessions automatically.

Founder controls regional activation. Event Managers operate authorized regional sessions through granular permissions.

Exact geographic boundaries, cross-region eligibility, staffing and capacity thresholds remain pending.

## P0.4.3 — Waiting lobby and matchmaking queue

Support:

- Join matchmaking queue.
- Pause and resume matchmaking.
- Voluntary event exit.
- Review and edit eligible preferences.
- Privacy-protected aggregate participant statistics.
- Aggregate successful match statistics.
- Session countdown.
- Safety Center access.
- Optional background introduction notifications.

Matchmaking evaluates three stages:

1. Reciprocal eligibility, verification, safety, blocking, visibility and mandatory preferences.
2. Mutual compatibility.
3. Queue fairness and waiting time.

Approved initial Hot Match scoring weights:

- Relationship intentions: 25%.
- Flexible mutual preferences: 20%.
- Values and family goals: 15%.
- Queue waiting time: 15%.
- Shared interests: 10%.
- Lifestyle compatibility: 10%.
- Geographic suitability: 5%.
- Subscription status: 0%.
- Purchased boosts: 0%.
- Profile popularity: 0%.

These are initial product-design weights, not scientifically validated compatibility measurements. Algorithm normalization, missing-data handling, fairness validation and implementation contracts remain pending P2.

Enforce:

- One active queue entry per member.
- One pending introduction per member.
- One active partner per member.
- No paid matchmaking priority.
- No fabricated participants.
- No staff-manipulated individual pairings.
- No pairing with existing regular matches.
- No pairing with blocked members.
- No repeated pairing with previously skipped participants during the same session.
- No silent relaxation of mandatory preferences.
- No artificial queue advantage from repeated exit and reentry.

Do not display a misleading fixed queue position.

Waiting experience:

- After two minutes, display extended-wait information.
- After five minutes, offer voluntary review of flexible preferences.
- After ten minutes, offer continued waiting, pausing or leaving.

Ordinary unsuccessful pairings remain unlimited, subject to abuse prevention.

Support bot detection, presence checks, configurable anti-abuse cooldowns, atomic queue reservations and authoritative cross-device participation state.

Public statistics must be aggregated and suppressed when counts are insufficient to protect privacy.

## P0.4.4 — Partner introduction and acceptance

Present both participants with an authorized profile introduction simultaneously.

Display permitted profile information, including first name, age, photographs, verification indicators, biography, prompts, relationship intentions, shared interests, approximate distance and meaningful compatibility explanations.

Respect all profile privacy settings.

Never disclose precise location, automatically disclose contact information or expose private acceptance decisions.

Introduction acceptance window: 60 seconds.

Both participants must independently accept before a temporary conversation begins.

Support:

- Accept.
- Pass.
- Withdraw pending acceptance.
- Automatic expiration.
- Return eligible participants to matchmaking after unsuccessful introductions.

Introductions consume no membership allowances.

Do not disclose whether another participant declined, blocked or reported someone.

No public rejection statistics, acceptance rankings or attractiveness ratings.

Support in-app notifications and optional privacy-conscious push notifications. Lock-screen notifications must not expose sensitive profile information.

Revalidate both participants before opening a conversation.

Handle simultaneous acceptance, duplicate requests, preference changes, restrictions, blocking, reporting, multiple devices, network interruption and event closure.

Network interruptions do not extend the original introduction deadline.

## P0.4.5 — Private conversation experience

Temporary Hot Match conversations support:

- Unlimited authorized text messaging.
- Emojis.
- Message reactions.
- Replies.
- Message editing and deletion under approved messaging rules.
- Typing indicators.
- Delivery status.
- Optional conversation starters.
- Authorized partner profile viewing.
- Gold and Platinum read receipts with recipient consent.
- Platinum automatic translation, subject to privacy and cost validation.

Disable temporary conversation attachments:

- Photos.
- GIFs.
- Voice messages.
- Voice calls.
- Video calls.

Regular messaging entitlements become available after successful mutual matching.

Use a curated multilingual conversation starter library at launch.

No mandatory questions, minimum conversation duration or forced match decisions.

Members may converse until session closure.

Support:

- Elapsed conversation time.
- Remaining session time.
- Private Match selection.
- Withdrawal before mutual confirmation.
- Next Partner.
- Leave Event.
- Report.
- Block.

Ordinary skip and exit actions may use brief accidental-action confirmation. Safety actions must remain immediately accessible.

Notify participants of closing at 30 minutes, 10 minutes, five minutes and one minute remaining.

Do not pressure participants into matching.

Unmatched conversations become inaccessible to participants after pairing termination, subject to authorized reporting and evidence retention workflows.

Provide reporting access for recently ended interactions through personal event history.

## P0.4.6 — Mutual confirmation and automatic exit

A successful match requires two independent private match selections.

The first selection remains confidential and withdrawable until mutual confirmation.

Pending selections expire when the pairing or session ends.

Selecting Match does not interrupt the active conversation.

On successful mutual confirmation:

1. Revalidate both participants and pairing eligibility.
2. Validate independent mutual consent.
3. Create exactly one regular match.
4. Preserve and transfer the successful conversation.
5. Mark both participants successfully matched.
6. Automatically remove both participants from the event and queue.
7. Notify both members after successful transaction commitment.

Match creation, conversation association and participation completion must be atomic and idempotent.

Notification failure must not invalidate a committed match.

Successful matches consume no membership allowances.

Enforce one successful match per scheduled session.

Unmatching or changing regions must not permit reentry into that same scheduled session.

Subsequent independent sessions remain available.

Successful matching does not impose relationship exclusivity or restrict ordinary discovery and messaging.

Support personal event history without exposing private decisions, rejection reasons or confidential safety reports.

Resolve conflicting match, withdrawal, skip, block, report, exit and expiration actions through authoritative server-side transaction ordering.

## P0.4.7 — Disconnections and exceptional situations

Standard reconnection window: 120 seconds.

Inactivity confirmation begins after five minutes, followed by a 60-second response window.

Reading, typing, messaging or explicit presence confirmation may demonstrate activity.

Preserve authoritative participation during eligible temporary disconnections, application crashes and device restarts.

Repeated reconnection attempts cannot indefinitely extend recovery deadlines.

The remaining participant may voluntarily leave during recovery.

Expired or terminated pairings cannot be restored.

Define participation states:

- Reserved.
- Waiting.
- Paused.
- Introduction pending.
- Conversing.
- Reconnecting.
- Successfully matched.
- Left.
- Expired.
- Restricted.
- Completed.
- Cancelled.

Track pending match decisions separately.

Support message pending, delivery, failure, safe retry, deduplication and authoritative ordering.

Prevent messages from being delivered into terminated conversations or to subsequent partners.

Preserve valid messages during successful conversation transition.

Operational health statuses:

- Operational.
- Degraded.
- Temporarily paused.
- Unavailable.

Support regional and global incident handling.

Pause new matchmaking during applicable service degradation.

Essential safety, blocking, reporting, eligibility or authorization failures require safe suspension or termination.

On restart, reconcile schedules, active sessions, queue entries, introductions, conversations, pending decisions, successful matches, restrictions, notifications and expired sessions.

Never duplicate matches, reopen expired sessions or restore blocked conversations.

Preserve committed successful matches.

Exact state transitions, retry policies, transaction boundaries and recovery targets remain pending P2.

See the [reusable engine](DATING_PROGRAM_ENGINE_SPECIFICATION.md) for the state and policy boundaries and the [reconciliation report](P0_DATING_PROGRAM_RECONCILIATION_REPORT.md) for open decisions.
