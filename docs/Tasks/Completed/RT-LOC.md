# RT-LOC Persistent Accepted Member Locations

Status: **Completed** under D351 for Development. The Build 18 coordinated local candidate is 9bca0e192219e3a3ca9f4b1f5df72bb37e636240. Hosted Build 17 has separate activation authority.

Accepted Home, last known Current and selected/effective Dating state must not expire due solely to age or inactivity. Store accepted coarse state independently of temporary acquisition evidence. Distinguish last known location, observed time, refresh availability and optional freshly validated precision. Never present stored last known location as a live fix. Preserve explicit clear, permission handling, account lifecycle, reciprocal eligibility, market restrictions, privacy and current acquisition security. Keep existing travel rules under review where they depend on fresh evidence.

## Review inventory at the accepted baseline

| Surface | Reconcile in the separately authorized correction |
|---|---|
| D297, D317, D321–D323 and Location Management contract | Separate foreground grant and proof requirements from durable membership eligibility. Map every branch requiring a recent observation for Home confirmation, relocation, travel or effective Dating choice. Deprecate age-only ineligibility where it conflicts with D348. |
| Location SQL from migrations 49, 51 and 53, including location_origin, location_effective_observation, location_is_recent, location_precision_deadline, member_location_command and cleanup | Review evidence expires_at checks, precision owned by a live session, coarse fallback, effective Home/Current/Dating resolution and expired observations removed during sweeps. Protect acquisition challenges, idempotency, verification evidence deadlines and precision teardown independently. Confirm dual-write/backfill or compatibility steps avoid reviving explicitly removed or invalid entries. Preserve deployed migrations. |
| Discovery routing, reciprocal proximity, first page/detail/media/retention SQL and policy console | Review both actors’ effective origin, existing market authorization, candidate filters, lease checks and refresh requirements. Do not waive protection on loss of access. Keep current query budgets and shared one-minute Free refresh policy. |
| Location API and Android LocationManagement.kt, coordinator, cold launch, permission gate and Discovery capabilities | Split evidence expiresAt/recentUntil presentation and app-side timers from durable accepted status. Keep valid grant checks and truthful accuracy/last observation labels, foreground-only acquisition and explicit removal. Preserve profile/session lifecycle and D342. |
| Tests | Two accounts, both directions, accepted coarse location after evidence expiry and prolonged inactivity; explicit clear/deletion; revoked precision; failed acquisition; expiry still enforced on challenges/proofs/presence and Recently Active; boundary markets, invalid/unset location, travel behavior and stale snapshots; upgrade/rollback including absent legacy evidence. |

RT-LOC provides a protected origin comparison key for RT.4. Live invalidation and the historical incident remain outside this task. [Implementation, compatibility and test evidence](../../audits/RT_LOC/REPORT.md)


## D351 acceptance under D106

The owner accepts the D092 targeted source and evidence review of candidate 9bca0e192219e3a3ca9f4b1f5df72bb37e636240 and evidence at 525736d1b0a07aed5fccd9a3dd196ec22d4a17bf. Migration 61 SHA-256 is 5b9bfa8b67098299469a294dee8a1584d171e956d84c60a4f5e18e6509e763b7.

The clean and exact 59-to-61 upgrade, 61 checksums, protected fixture preservation, Build 17/18 compatibility, all nine ordered origins and simulated inactivity up to 100 years are accepted within the recorded local scope. 116 API tests and 177 Android JVM tests passed with one assumption skip per suite. API 36 instrumentation had 13 passes and two assumption skips. Physical acceptance and hosted activation retain their separate gates.

Prior cleanup may have deleted the accepted source observation and such cases need a new fix. Older APKs retain their own display deadline. Hosted migration 61 requires the mandatory pause and drain of all location writers, including legacy and permission-clear paths. [Accepted evidence and cutover requirements](../../audits/RT_LOC/REPORT.md)
