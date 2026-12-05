# RT-LOC Persistent Accepted Member Locations

Status: Planned under D348, separately authorized work and an RT.4 acceptance prerequisite. This record does not change the active Build 17 or RT.2 candidate location behavior.

Accepted Home, last known Current and selected/effective Dating state must not expire due solely to age or inactivity. Store accepted coarse state independently of temporary acquisition evidence. Distinguish last known location, observed time, refresh availability and optional freshly validated precision. Never present stored last known location as a live fix. Preserve explicit clear, permission handling, account lifecycle, reciprocal eligibility, market restrictions, privacy and current acquisition security. Keep existing travel rules under review where they depend on fresh evidence.

## Review inventory at the accepted baseline

| Surface | Reconcile in the separately authorized correction |
|---|---|
| D297, D317, D321–D323 and Location Management contract | Separate foreground grant and proof requirements from durable membership eligibility. Map every branch requiring a recent observation for Home confirmation, relocation, travel or effective Dating choice. Deprecate age-only ineligibility where it conflicts with D348. |
| Location SQL from migrations 49, 51 and 53, including location_origin, location_effective_observation, location_is_recent, location_precision_deadline, member_location_command and cleanup | Review evidence expires_at checks, precision owned by a live session, coarse fallback, effective Home/Current/Dating resolution and expired observations removed during sweeps. Protect acquisition challenges, idempotency, verification evidence deadlines and precision teardown independently. Confirm dual-write/backfill or compatibility steps avoid reviving explicitly removed or invalid entries. Preserve deployed migrations. |
| Discovery routing, reciprocal proximity, first page/detail/media/retention SQL and policy console | Review both actors’ effective origin, existing market authorization, candidate filters, lease checks and refresh requirements. Do not waive protection on loss of access. Keep current query budgets and shared one-minute Free refresh policy. |
| Location API and Android LocationManagement.kt, coordinator, cold launch, permission gate and Discovery capabilities | Split evidence expiresAt/recentUntil presentation and app-side timers from durable accepted status. Keep valid grant checks and truthful accuracy/last observation labels, foreground-only acquisition and explicit removal. Preserve profile/session lifecycle and D342. |
| Tests | Two accounts, both directions, accepted coarse location after evidence expiry and prolonged inactivity; explicit clear/deletion; revoked precision; failed acquisition; expiry still enforced on challenges/proofs/presence and Recently Active; boundary markets, invalid/unset location, travel behavior and stale snapshots; upgrade/rollback including absent legacy evidence. |

Any effective Dating location change should write an authorized scoped invalidation alongside the successful durable state update, using RT.2's protected dirty signal seam. Review coalescing/fallback and aggregate ordering with RT.4. This is a new product requirement. It does not resolve the historical two-account incident.
