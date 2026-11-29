# Hot Match Specification

Status: P0.3 product policy owner-approved; authoritative transition design, retention, daylight-saving and failure recovery remain for P2. Program name: **Hot Match**.

## Schedule and access

Three independent eight-hour sessions in regional local time: Friday 6 PM–Saturday 2 AM; Saturday 6 PM–Sunday 2 AM; Sunday 6 PM–Monday 2 AM. Total: 24 scheduled hours per weekend. Time-zone assignment and daylight-saving handling require P2 rules. Free to all tiers, with no extra charge or paid pairing priority. Only photo-verified adults in good standing may enter. Optional advance reservation; entry anytime during an active session; voluntary exit at any time.

## Pairing and consent

One active partner per participant and one successful match per session. Unsuccessful pairings are unlimited subject to abuse controls; there is no forced conversation duration during an active session. Both participants independently accept an introduction before temporary private text begins. Match decisions remain private until mutual; pending decisions can be withdrawn. Mutual confirmation transactionally creates exactly one regular match, transfers that successful conversation and automatically exits both participants. Neither may reenter that session after success, even after unmatching; subsequent sessions remain available. Reentry after an unsuccessful pairing or voluntary exit is permitted.

Never pair existing matches or participants previously skipped with each other in the same session. Respect reciprocal mandatory preferences, blocks, age/photo verification and account restrictions. Pairing considers compatibility, mutual preferences, geographic suitability and queue wait time, never subscription status.

## Exceptional outcomes

- Declined introduction or skip: eligible available participants return to the queue; do not re-pair the same pair in that session.
- Voluntary exit: the remaining eligible participant may return to queue.
- Disconnect: allow a 120-second reconnection window.
- Inactivity: prompt at five minutes, then end the pairing after 60 additional seconds without response.
- Report: immediately end interaction and preserve authorized evidence under the future retention policy.
- Block: immediately end interaction and prevent future pairing or communication.
- Simultaneous confirmations: create exactly one match. Resolve match, skip, block and exit races atomically; a committed block or exit prevents later match creation.
- Session expiry without mutual match: end temporary conversation. Unmatched chats become participant-inaccessible after pairing ends, subject to reporting and retention workflows.
- Cancellation: notify participants and close sessions safely. Suspension: remove participant immediately. No compatible candidate: keep waiting or voluntarily leave.

P2 must define authoritative event/participant/pair state transitions, transactional uniqueness and idempotency, daylight-saving behavior, retry/failure recovery and evidence retention. Test all outcomes above before activation. See [EVENT_ENGINE.md](EVENT_ENGINE.md) and [P0_MEMBERSHIP_APPROVAL_RECORD.md](P0_MEMBERSHIP_APPROVAL_RECORD.md).
