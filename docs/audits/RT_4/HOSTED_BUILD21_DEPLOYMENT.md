# Build 21 hosted Development execution

D371 records D092 acceptance of release readiness at `3262b7845b1d32e95245175c76b74560fcacaa6b` and the owner's authorization for exact Backend Version 1 Build 21 at `12905af3744cf34cde6fd71576c35c1e4184ea60`. RT.4 remains In Progress. [Release and rollback runbook](HOSTED_BUILD21_RUNBOOK.md)

## Preflight and cutover

- At 22:37:09 UTC on December 10, 2026, both approved origins returned exact Build 19, readiness, available authentication and the expected unauthorized protection responses. Render showed the live Build 19 recovery deployment, no queued build, Auto-Deploy Off and the existing Oregon service.
- Confirmed real-time enabled, limit 24 and D192 shared authentication. The trusted-ingress and trusted-proxy fields were empty. The read-only baseline matched the 63 applied migration checksums against both pinned Git trees with zero pending, failed or rolled-back entries. Captured an encrypted comparison baseline with 47 protected fingerprints.
- Synchronized only `APPROVED_DEPLOY_SHA` in the ignored private Render profile and in Render. **Save only** left the Build 19 recovery deployment serving. Manually selected exact Build 21 and observed Render start deployment `dep-dcdik8flot8c738it7m0`.
- Android Studio's normal `developmentDebug` APK assembled successfully with the merged permission and UTF-8 verification tasks. No Android source or app ID changes were required.

## Acceptance

| Gate | Observed result |
| --- | --- |
| Public runtime | Both approved origins reported exact Build 21 and ready at 22:41:08 UTC. Authentication and registration availability remained enabled. Anonymous startup/session/Discovery/media requests and native upgrades without valid credentials returned 401. |
| First authenticated startup | The owner reported reaching Discover and repeatedly seeing “We couldn’t load profiles just now.” This is a failed first-profile gate. The Android package revision on that phone was not verified. Successful context metadata was not independently correlated, and no complete first-photo timing or first-attempt success rate was measured on Build 21. |
| Render investigation | Protected routes are masked in request completion logs. Six HTTP 503 `DEPENDENCY_UNAVAILABLE` responses appeared from 22:41:13.821 through 22:41:40.959 UTC, with server times of 266–4,052 ms. The approximately 250 ms and 4,000 ms groupings warrant checking database lock and statement deadlines. The authentication controller normalizes uncategorized dependency exceptions to this same code, so the timings and status cannot establish a SQL error or identify an exact cause. The Pixel 10 Pro XL Perfetto capture was signed out. It reported about 1,045 ms to initial display and only a public availability response, so it supplied no device request ID for the owner’s failure. |
| Real-time on Build 21 | A read-only sample at 22:42:27 UTC saw one authorized Discovery subscription, no invalid leases and two runtime DB connections. This is successful agreement between the lease and eligibility checks, not a measured reconnect or secondary-origin authenticated upgrade. |
| Protected data | All 63 checksums still matched. The sole difference among 47 fingerprints was `member_accepted_current`. One row accepted at 22:41:21.501 UTC matched the existing protected writer projection exactly. Four coarse rows were retained, with no coarse bound or US market violations. Other fingerprints, roles, location policy and runtime deadlines matched. No protected records were repaired or replaced. |
| Build 21 functional acceptance | Protected first photograph, signed Founder, legacy Android on Build 21, live reconnect, Search and saved-location device checks were not completed on Build 21 before recovery. |

## Recovery

Restored the exact Build 19 approval pin with **Save only** and synchronized the ignored private profile. Render's commit picker omitted that older SHA. Selected the existing verified recovery artifact `dep-dcdi8ddbedkc7398dd30` after Render confirmed no configuration changes. Render accepted recovery deployment `dep-dcdimpgu01pc73aiie5g`. Both origins reported exact Build 19 and readiness at 22:45:46 UTC, with real-time enabled and unauthorized native upgrades denied.

Both origins passed again at 22:51:57 and 22:53:39 UTC, beyond the six-minute retirement cutoff counted from the first matching recovery probes. Direct termination evidence was unavailable. Render confirmed the recovery deployment, the restored approval pin, real-time enabled at 24, D192 shared admission and Auto-Deploy Off. No release beyond the authorized cutover and exact rollback, migrations, policy edits or new infrastructure was performed.

The signed-in Pixel 10 Pro XL cold launch against restored Build 19 reached initial display at 1,104.4 ms and drew the first authorized photograph at 8,002.5 ms. The context probe received the expected 404 and the app proceeded through legacy restore, capabilities, Discovery page, protected grant and portrait, each with HTTP 200. The page, grant and portrait each succeeded on one observed request. This is one emulator recovery sample. The trace contains no Build 21 first-photo timing. A separate read-only sample at 22:47:43 UTC found one authorized Discovery subscription, no invalid leases and two runtime connections after recovery.

After the normal recovery sign-in, the unfiltered database comparison also showed a session fingerprint change. Restricting that comparison to sessions created before the recovery observation matched the original session fingerprint. The earlier confirmed location-writer record remained the sole difference in that scoped comparison. All 63 checksums, database roles, deadlines and policies passed.

Windows reserved port 3200 and no process was listening there. Under D372 the owner moved the local-only Founder binding to 3310. The new listener returned HTTP 200 and was bound only to `127.0.0.1`. On restored Build 19, after normal Founder sign-in, signed read-only views loaded Location revision 2 with the one-minute shared Free allowance, Discovery revision 1 and Development Market revision 0 with the United States active. No policies were changed.

The owner separately approved Development APK build identification. Android App info now identifies the installed APK revision independently of the hosted backend. The label was added after the rollout and supplies no retroactive identification for the phone used in the failed trial. [Android install identity](../../ANDROID_ENVIRONMENT_CONFIGURATION.md#build-and-manual-launch)
