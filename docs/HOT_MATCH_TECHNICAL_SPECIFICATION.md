# Hot Match Technical Specification

D026/D090 preserve Friday, Saturday and Sunday regional sessions, 6 PM to 2 AM local, free voluntary admission, no paid priority, independent acceptance, private match selections, mutual consent, one success per session and automatic exit on success. Region-scoped policy, elapsed server time and inherited [Hot Match product rules](HOT_MATCH_SPECIFICATION.md) control the engine. Use stable session IDs, immutable IANA zone/local start date plus UTC instants and time-zone rule version. Do not pair after the approved five-minute cutoff. Ambiguous/nonexistent opening, traveling participants, cross-region session uniqueness, pending introduction behavior at cutoff and incident rescheduling remain unresolved.

| Transition | Preconditions and durable result |
|---|---|
| Plan/open/close | Versioned Dating Program policy and region eligibility. Idempotent worker uses server clock and stored UTC boundaries. Preserve approved closing behavior. Existing activity follows product end rules. |
| Reserve/cancel | Owner eligible, capacity policy and one reservation per session. Lock capacity; persist reservation and schedule consented reminders. |
| Join/leave/pause | Recheck eligibility, verification, blocks, voluntary entry, session band and no prior success. Persist authoritative participation before Redis acceleration. Explicit leave ends ephemeral eligibility. |
| Pair | Choose reciprocal eligible participants with fair waits and zero paid ranking. Lock both in canonical order, check active/available and cutoff again, write one active introduction and expiry per participant. |
| Accept/decline | Record independent acceptance. Only both timely acceptances open a temporary conversation. Decline/expiry closes the attempt. Requeue only if still eligible and policy permits. |
| Temporary conversation | Authorized event chat only. Enforce approved media/consent and time limits, privacy, reporting and server-timed warnings. |
| Select/withdraw | Persist private choice by actor with revision. Reveal no unilateral choice. Permit withdrawal only where product policy allows before mutual commit. |
| Mutual match | Lock event participation rows, current blocks, introduction and canonical pair. Validate both selections and no success. Insert or reconcile match under uniqueness, mark each participant successful and exited, promote authorized conversation and publish after commit. |
| Disconnect/recover | Reconnect to last authoritative snapshot. During degraded queue state pause matching, rebuild eligible Redis projection, dedupe outbox/jobs and recheck deadlines. Use established five-minute inactivity check and 60-second response window. |
| Block/report/cancel/expire | Immediately remove incompatible participation and suppress disclosure. Attach only authorized evidence and preserve approved recent-interaction reporting. Audit cancellation, issue authorized notices, end activity by authoritative time. |

A command has a stable attempt ID and expected state revision. Use bounded serializable retry or explicit row locking and uniqueness for admission, pairing and success. A worker crash before commit yields no state; after commit retries reconcile the same operation. Scheduled BullMQ work covers opening/closing, approved reminders, leases, housekeeping and repair. No permanent state depends on Redis. Event IDs, countdown deadline and projected state replay over authorized WebSockets. On unknown clock, authorization, privacy or geography fail closed for new participation. Never restore expired introductions on reconnect.

Owner inputs remain OD-029–034: late admissions and pending introductions at cutoff, multi-region eligibility and identity, incident rescheduling, opening DST edges, post-interaction reporting and suppression windows, evidence retention and tested recovery targets. Preserve the approved no-paid-priority invariant and reporting rights while those contracts are pending.
