# R2.4 owner physical-device acceptance

In Android Studio, open the candidate revision in the [report](REPORT.md), select **developmentDebug** and use **Run**. Use authorized Development test accounts and synthetic media. Use stock Android and an OEM device where both are available. For each row record device model, OS version, app revision, date, outcome and the observed behavior. Redact credentials, private coordinates, member identities and image content. Leave unavailable scenarios pending.

| Step | Physical action | Expected result and evidence |
| --- | --- | --- |
| 1. Exact Build 17 and fresh sign-in | In the device browser check the Development version endpoint. Launch the installed app signed out and sign in with an authorized account. Open Discover and Search. | The version endpoint reports Version 1, Build 17 at 7c85330423a29f6213ffb4c05f755a1eda1cb1e9. The expected profile, preferences and permitted results appear. Record version response fields and whether sign-in completed on each physical device. |
| 2. Cold launch, warm return and session restoration | Select a profile or member tab, go Home, then return without killing the app. Close the process and relaunch. Briefly disconnect and restore the network during a read. | Warm return retains the route and supported scroll state. Cold launch restores the authorized account and uses the correct current route. Reconnection resumes authorized reads. Record which route and selection persisted. |
| 3. Native permission recovery | Revoke through system settings. Exercise dismissal, denial and Settings recovery. Grant approximate, then optional precise and one-time access separately where supported. Revoke or downgrade while away and return. | The core journey works with approximate access. Optional precise access follows the disclosure. Revocation, downgrade and one-time expiry lead to the approved blocker or recovery. Record the OS controls and the recovery steps. |
| 4. Location and allowance | Exercise Home, Current and Dating choices, a manual refresh and a normal cold launch. Use an entitled fixture for remote controls and an approved test case for travel. | Choices remain independent. The Development Free manual and automatic refreshes share a one-minute allowance. Travel and remote features follow capabilities. Record observed controls and timing with places redacted. |
| 5. Discover and Search | Scroll both surfaces, use filters, open a profile, move through photos, and use available drag and accessible reaction alternatives. Return from the viewer. | Gestures align with the card, navigation preserves context, and filters respect current entitlements. Record the viewer/back result and any layout or gesture defect. |
| 6. Photo source, preview, crop and upload | Use the physical Photo Picker, Files and available cloud provider. Test system camera capture and cancel. Preview and crop a large synthetic photo and upload it. Test video if a prescribed fixture is available. | Preview responds, the crop matches the upload, cancellation clears the pending stage, and authorized processing reaches the expected state. Record provider and upload outcomes. |
| 7. Protected photo expiry | Open an authorized synthetic photo in Discover, profile detail, or full-screen viewer. Disconnect and wait beyond the 60-second lease. Reconnect and request it again. Repeat across available surfaces. | The photo hides by expiry even offline and returns after fresh authorized delivery. Record approximate elapsed time, the offline state, and recovery per surface. |
| 8. Light, dark and TalkBack | Traverse login, the permission blocker, settings, filters, photo views and sign-out in both themes. Scroll the bundled Terms on the compact device. Increase font/display scale and use actual TalkBack. | Layout remains usable and accessible labels, focus order and alternatives allow completion. Record the affected control or missing action. Keep professional linguistic review separate. |
| 9. Sign-out and account isolation | Start an authorized photo read and sign out. Reopen. If another authorized fixture is available, sign in to that account. | Protected UI clears promptly. The old session cannot reopen it, and old account imagery and preferences are absent from the other account. Record each transition. |

## Owner-reported results

On 2026-12-05 the owner reported completing all nine scenarios and passing each one against the accepted R2.4 candidate. The report supplies the scenario outcomes and one specific observation. Device models, OS versions, elapsed timings, screenshots and other measurements were not supplied.

| Checklist scenario | Owner-reported outcome |
| --- | --- |
| 1. Exact Build 17 and fresh sign-in | Passed |
| 2. Cold launch, warm return and session restoration | Passed |
| 3. Native permission recovery | Passed |
| 4. Location and allowance | Passed |
| 5. Discover and Search | Passed |
| 6. Photo source, preview, crop and upload | Passed |
| 7. Protected photo expiry | Passed. The protected photograph disappeared after lease expiration while offline and returned after reconnecting and requesting it again. |
| 8. Light, dark and TalkBack | Passed |
| 9. Sign-out and account isolation | Passed |

The results apply to the owner’s reported Development verification. Qualified translation review, compatibility outside the reported device scope and physical battery measurements remain separate. [D344 acceptance](../../Tasks/Completed/P8.2-R2.4.md#d344-final-d092-acceptance-and-d106-closure)
