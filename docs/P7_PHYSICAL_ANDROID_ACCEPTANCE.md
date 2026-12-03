# P7 physical Android acceptance

**Runtime:** iBeseech Backend Version 1, Build 11 at `81ffe8ab2ab0b58cd7e8492bcf7fb7bf5e4a320c`. Use the final Development APK at `.tmp/p7-final-android/app-development-debug.apk`, from Android source `e8e4d3ddd150e85d4975fb1d68c399b489300e9c`, with SHA-256 `0004e5b4bb6aad1a74577de2246bfc5dbda829c6a55b01fb45166240883de4f8`. Start with Discovery revision 1 and onboarding revision 4. [Final P7 Android release candidate](P7_DISCOVERY_RELEASE_CANDIDATE.md#final-p7-android-release-candidate)

## D272 owner physical acceptance

On 2026-12-02 the owner confirmed all **nine original P7 physical checks** and all **eight Build 11 presence checks** passed. The Build 11 confirmation expressly includes Founder Discovery Management timing configuration, publication and rollback. This is owner-reported acceptance. Device identifiers, the exact installed APK checksum for each check and per-check logs were outside the supplied evidence.

A read-only check at 8:37 p.m. CST on December 2 verified that hosted Development's published Discovery revision 1 and its effective timing both matched the approved defaults. The policy validated and there were zero drafts. The hosted revision records no restoration lineage. The check establishes the current hosted values and the owner report supplies the rollback acceptance evidence.

| Setting | Approved and verified |
| --- | --- |
| Foreground heartbeat interval | 60 seconds |
| Online timeout | 120 seconds |
| Recently active timeout | 1,800 seconds |

[Final Android UI validation before P7 closure](P7_DISCOVERY_RELEASE_CANDIDATE.md#d272-owner-acceptance-and-final-android-ui-validation)

## Reusable physical checklist

### Set up the two admitted accounts

- [ ] Install the APK on the test devices and sign in with the two existing authorized Development accounts. Verify both completed members open the dashboard and their saved answers and media are still present.
- [ ] Use foreground device location on both devices and confirm reciprocal dating preferences and overlapping radii. Use standard profile visibility for the positive case.
- [ ] Sign into the local Founder Center and open **Discovery**. Verify **Published revision 1**, the filter catalog and **Development evidence**. Renew MFA if prompted. Use time-bound photo test evidence for the two existing accounts where required for the test. Keep any approved tier test evidence scoped to these accounts. Development evidence should enable eligibility without showing a public verification badge.

### Discover, Search and privacy

- [ ] Verify each eligible member appears to the other in Discover and Search. Verify navigation, detail and authorized media load. The test pool only contains the two admitted accounts.
- [ ] Apply a visible profile filter and confirm the expected result. Change the partner's visibility for that answer, refresh, and verify the answer disappears from the profile and can no longer produce a filter match or common-ground highlight. Restore the original visibility after the test.
- [ ] Verify Free retains its approved filters. If testing Gold or Platinum with Development evidence, verify its extra filters and saved-filter limits. Test selected cities only where the market is authorized and check that selected places do not replace physical location or disclose remote distance.
- [ ] Opt into **Online** and **Recently active** on one account. With the app in the foreground, verify the other eligible account sees **Online**. Background the first app and verify the badge changes to **Recently active** on refresh. After 30 minutes without foreground activity, verify the badge disappears. Confirm no exact activity time appears.
- [ ] Turn **Online** off and verify it stays hidden while the member is foregrounded. Turn **Recently active** off and verify the offline badge and paid filter match disappear independently. Restore the original settings.
- [ ] If a third test device is available, use it as a second session for one of the two admitted accounts. Verify stopping one session leaves the member Online while the second session is foregrounded. Sign out or stop the remaining session and verify the Online badge clears. This test uses the existing accounts and requires no new registration.
- [ ] Verify approximate distance uses a supported band and the selected display units. Exercise location permission denial or stale location and confirm Discovery stops when evidence is unusable while the completed member can still open the private dashboard. Restore permission and refresh to recover.
- [ ] Pause or restrict one test profile through its supported privacy control, then refresh Discover and Search. Verify the profile is excluded and restore the original setting.

Record the device and app version, approximate test time, pass or fail for each item, and redacted observations. Keep account identifiers, credentials, photos and exact locations out of shared evidence. See D272 above for the recorded owner outcome and remaining formal closure work.

## Final candidate visual and interaction check

Use the exact APK identified above with the two admitted Development accounts. D272 already records the underlying physical P7 and presence acceptance.

- [ ] In light and dark themes, confirm Discover opens by default, the dotted backdrop and faint portrait border read clearly, the green Online dot and label sit above the name, and the intended profile sections remain legible while scrolling. Check the navigation layout and that leaving Discover and returning retains the card.
- [ ] Check Recently active on an eligible profile and the two independent, explained privacy switches. Confirm Search, profile details and the tap-to-open photo viewer behave as expected.
- [ ] Confirm Recently active appears with the Upgrade placeholder on Free, and is selectable only with eligible Gold or Platinum access when authorized tier evidence is available. Restore any profile privacy settings changed during the check.

Record the APK checksum, the tested surfaces and the owner outcome. See below for the recorded review and explicit final acceptance.

## D274 final candidate acceptance

On 2026-12-02 the owner explicitly accepted the exact APK and Android source named above. The D272 report confirms all nine original P7 physical checks and all eight Build 11 presence checks. Those checks cover the two admitted accounts, profile and media preservation, Discover and Search, authorized profiles and media, preferences and filter entitlements, privacy and common ground, distance and location recovery, and excluded profiles. The presence acceptance covers Online and Recently active, foreground lifecycle, independent sharing controls, the premium filter and Founder timing configuration, publication and rollback.

The final device checklist above documents the surfaces covered by the candidate acceptance. The owner supplied an overall outcome for the exact candidate. Per-device measurements, item-by-item timestamps and fresh execution logs were not supplied. [D274 review and artifacts](P7_DISCOVERY_RELEASE_CANDIDATE.md#d274-final-review-and-development-acceptance)
