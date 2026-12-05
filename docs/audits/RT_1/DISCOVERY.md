# RT.1 Discovery investigation

## Report and scope

The owner described two accounts that used a physical device in Texas and later signed into separate Android simulators. Neither initially appeared to the other. Clearing filters and refreshing location together restored mutual visibility. The report did not include pre-fix filters, capabilities, effective origin or evidence timestamps. The original account-specific cause cannot be established from the post-fix outcome. No hosted member identifiers, session material, geographic evidence, configuration or protected data were accessed for this task.

## Controlled reproduction

Run from the repository root:

~~~powershell
node docs/audits/P8_2_R1_1/collect-schema-and-plans.mjs .tmp/rt1 --rt-discovery
~~~

The harness starts disposable PostgreSQL 17.12/PostGIS 3.3 on an isolated Docker network, loads all 59 SQL migration blobs from exact Build 17 commit 7c85330423a29f6213ffb4c05f755a1eda1cb1e9 and checks that the working tree matches their LF-canonical bytes. It applies the policy defaults and synthetic US geometry, then seeds two complete ordinary Level 0 profiles with reciprocal basic preferences and valid sessions. It uses the protected discovery_query through the runtime role with deterministic fixture controls. Test-only mutations change expiry, synthetic location and the two request filter inputs independently. Each of the six cases asserts both directions. The diagnostic is a controlled database reproduction with a separate Android source trace. It does not exercise real device permission dialogs, GPS, hosted performance or the onboarded accounts.

| Conditions varied | A sees B | B sees A | Observed mechanism |
|---|---:|---:|---|
| Expired evidence, age [18, 24] | Unavailable | Unavailable | Effective origin is unavailable before ranking. |
| Expired evidence, filter cleared | Unavailable | Unavailable | Clearing filters does not recover a missing origin. |
| Valid nearby evidence, age [18, 24] | 0 | 0 | The selected age range excludes the synthetic peer in both directions. |
| Valid nearby evidence, filter cleared | 1 | 1 | Both protected eligibility paths return the peer. |
| Valid but distant evidence, filter cleared | 0 | 0 | Proximity independently excludes the peer in both directions. |
| Valid nearby evidence restored, filter cleared | 1 | 1 | Proximity alone recovers when the effective origins are nearby. |

[Executable fixture](discovery-isolation.mjs) · [Sanitized results](discovery-isolation.json)

## Accepted Android and backend trace

- Android sends actual authorized filters through the existing Discovery query. It combines active filters, applicable verification controls and a saved-age fallback when allowed. Clearing a screen filter need not clear a distinct stored preference. The fixture uses explicit request filters with unchanged synthetic saved preferences. The [Android Discovery screen](../../../apps/android/app/src/development/java/com/ibeseech/app/feature/entry/DiscoveryScreen.kt) independently loads capabilities and stops a query when location is unavailable. A manual refresh or filter application starts a new query. The app's permission check and server's usable evidence decision are distinct.
- The protected [delivery query](../../../database/migrations/20261204000300_discovery_delivery_performance/migration.sql) screens query budget, snapshot, viewer eligibility, effective location and verification before final projection. The [operational retention upgrade](../../../database/migrations/20261204000400_discovery_operational_retention/migration.sql) preserves the protected request paths while coordinating cleanup. A valid point can still be outside reciprocal distance, in an unauthorized market, or superseded by Home or remote Dating selection. Changing emulator coordinates does not itself commit new server evidence. Legitimate D317 refresh cannot bypass allowance/eligibility safeguards.
- The accepted screen starts its initial page load while the feed has no page and after any location wait clears. Its session-check effect retries certain transient failures when the page is null. A previously successful empty page is still a page, so no effect provides cross-member freshness for a newly eligible peer. Periodic foreground detail checks refresh a currently displayed profile/presence rather than discovering a new profile. This separately confirms a synchronization limitation in source. It does not prove that an empty page was the original account-specific cause. The authoritative query can only surface authorized peers after valid origin, reciprocal preferences and other protections all pass.

A WebSocket hint can cause the authoritative query to be repeated when a peer becomes eligible. It cannot correct stale, distant or expired evidence, or override any saved preference, privacy rule, market or block. Keep these as separate diagnostic branches in RT.4 and measure both directions in RT.5.
