# Onboarding and Dating Location Specification

D045 approves onboarding and foreground location. D213 revises the opening sequence and profile media limits. Collecting a field does not grant permission to disclose it. Device, ordinary dating, selected discovery and event locations remain separate. Exact location implementation remains pending.

## P0.7.3 — Registration and onboarding

New members automatically enter onboarding after successful authentication and any enabled mandatory contact confirmation.

The opening sequence under D214 is:

1. First name.
2. Sex.
3. Date of birth.
4. Dating preference (men, women or both).
5. Religion.
6. Relationship intentions. D244 allows one or more choices from the existing options.
7. Education and optional school on one page when the level supports it.
8. Occupation.
9. Smoking habits.
10. Drinking habits.
11. Other approved personal information, interests and lifestyle fields. Carry forward relationship structure, dating location and distance, languages, biography and prompts for the remaining sequence.

First name, sex, date of birth, dating preference and relationship intentions are mandatory. D243 requires adult eligibility, valid device-derived dating location, current legal acceptance and at least the configured minimum processed profile photos for initial completion. Enforce the minimum age of 18 with no platform maximum. Collect media in the final information collection stage. Private dashboard access follows completion. Level 1 verification and discovery eligibility are separate.

Religion, relationship structure, education level, school or university, occupation, smoking, drinking, height, children, future family plans, languages spoken, interests and hobbies, biography, profile prompts, preferred age range, preferred distance and profile video are optional and skippable. D214 resolves their required status. OD-017 still governs how sex and gender identity are represented and disclosed. D228 makes Man and Woman the two choices for the required private sex response. Gender identity taxonomy, representation, and public disclosure remain separate under OD-017.

D230 uses one-tap choices for smoking, children and future family plans. Languages and interests and hobbies offer scrollable lists with multiple selections and an Other choice. Height accepts numeric feet and inches or centimeters. US device locales start with feet and inches and other locales start with centimeters. Members can switch units while editing. Both displays use the same saved whole-centimeter value. These fields retain Skip and their existing disclosure controls.

D231 adds one-tap drinking choices for Never, Sometimes and Regularly. Religion, languages and interests use two columns when the available width and font size allow, with a compact scrolling column in tighter layouts. Selected answers use a checkmark and an outline in the existing theme accent. All choices and optional skips remain available. Questions that need explicit advancement show a labeled Next button below the answer controls.

D232 labels the Android sections beside questionnaire progress. About ends at Interests and hobbies. Preferences uses the existing dating preference policy for age range, distance and dating location. The optional age range uses a two-thumb control. Biography and prompts follow Preferences, and Photos remains the final information collection stage under D214. Previously saved text answers for age and distance remain in legacy drafts. New edits use the authoritative dating preferences.

D233 presents preferred age range and preferred distance as separate steps in that order. Dating location has its own screen before media when a usable location is needed. Earlier answers and advanced matching controls stay out of these two preference steps, and existing saved settings and server validation continue to apply.

D235 permits opt-in precise foreground acquisition for internal resolution and distance. D243 preserves approximate permission and retires manual city search, override and stored manual selections. The member’s device-derived city or supported geographic region and saved radius appear before Photos. The radius preview shows coverage only. Member recommendations retain separate discovery eligibility and privacy gates.

D236 revises the Android onboarding presentation. Biography follows Preferences and is the last question. Prompts are deferred and saved prompt answers are retained. D244 keeps them out of Android Profile Privacy and its private preview while preserving existing visibility choices. Privacy settings use shorter cards. The compact private preview starts with name, height and languages and has a top-right Done action that returns to the profile-details confirmation when opened during onboarding. The profile details confirmation leads to the device location step and then Photos. These steps have Back and omit questionnaire progress. The onboarding location step requests foreground permission and resolves the device city automatically. D243 retires the manual city contract and previously stored manual selections. Photos uses centered frames that grow with the selection and keeps per-photo preview, crop and upload. The final review and discovery requirements still apply.

D243 replaces the earlier D237 manual override transition. Android distinguishes cooldown, permission denial and failure to obtain a usable fix. Members can retry and open permission settings. Foreground return refreshes stale device location when permitted.

D297 plans the replacement of the single-location screen with shared Location Management before Photos. Acquire Current in the foreground, let the member confirm device-derived Home or defer while traveling, and offer the Dating mode with **Ask me when I travel** as the default. Preserve the configurable radius and the distinction between an untouched default and a saved setting. Onboarding Management owns supported presentation and defaults through the existing catalog and publication workflow. Review includes all choices with edit actions. Completed members manage the same account settings. Valid saved evidence can satisfy D243, and Home deferral introduces no completion gate. [P8.2 Location Management plan](P8_2_LOCATION_MANAGEMENT_PLAN.md). The shared editor, fresh versus saved evidence, review revision and legacy behavior are specified in the [P8.2-T002 Location Management contract](P8_2_T002_LOCATION_MANAGEMENT_CONTRACT.md).

D239 starts Photos at the first item, advances with a leftward swipe and shows locally selected items before upload. An empty Select frame follows the items while capacity remains. Show the two-photo minimum if the selection is insufficient. The frames serve as the preview after upload. Tapping a frame opens an actions sheet. For photos, the carousel provides the preview. Tap outside or swipe the sheet down to dismiss it. Crop opens with labeled Cancel and Accept icons centered above the preview. Accept applies a draft crop in the carousel or starts the existing replacement upload for a saved photo. Four corner marks identify the fixed portrait crop, and shading distinguishes the part of the photo outside the saved area. Drag and pinch adjust the photo behind the guide. The server retains a saved photo until its replacement succeeds. D240 skips the onboarding location screen when permission covers the current unexpired device fix. A successful location step continues directly to Photos. The existing authorization and final review requirements continue to apply.

D241 saves an answer when the member presses Next or Done, commits a single choice, or explicitly skips an optional question. Text and unconfirmed multiple selections stay in memory. While a confirmed intermediate answer saves, the next question can accept text. The next submission waits for the previous revision, and a recoverable failure offers retry without discarding text entered on the following question. Age checks, education-dependent branching and completion wait for the server. The profile-details confirmation uses separate guidance for proceeding to Photos. Android groups privacy mode, profile controls, optional fields and private preview while preserving the existing policy.

Level 2 verification remains optional by default, subject to approved safety, fraud, age-assurance and legal exceptions.

Require at least two profile photos. D238 caps profile media at ten total items, including at most one optional video. Android presents one swipeable frame, a position indicator and a direct gallery action for both types. The five-prompt maximum still applies when prompts are offered. The optional profile video is separate from Level 1 live verification evidence. [Profile media policy](MEDIA_STORAGE_ARCHITECTURE.md#p6-profile-media)

Support:

- Automatic onboarding progress saving.
- Resume incomplete onboarding. D245 keeps the welcome-back handoff, then Continue opens the first page of the last section reached on that device. The checkpoint is scoped to the verified account. It covers About, Preferences, Biography, profile-details confirmation, Privacy, Dating location, Photos and Review. A missing checkpoint falls back to the server draft.
- Back navigation.
- Skipping optional steps.
- Clear explanations of requested information.
- Profile field privacy controls.
- Pending verification states.
- Verification corrections and appeals.
- Accessible verification alternatives subject to approval.

Do not publish incomplete or ineligible profiles.

Prevent underage participation.

D275 plans automatic Level 0 Discovery eligibility once both members meet the approved onboarding, adult, photo, location, preference, privacy and account gates. Keep security, legal acceptance and other capabilities' verification requirements in scope. P12 handles actual verification processing.


Under D242 and D243, **Review profile** follows Photos and identifies missing requirements with links back to the relevant screens. **Complete profile** checks mandatory answers, adult eligibility, a current device-derived location, the minimum number of processed photos and current legal acceptance against protected server data. A stale review must be refreshed before submitting. Completion persists across sessions and routes the member to the private dashboard. Location expiry does not revoke dashboard access. The dashboard provides profile, photo, dating preference, location, privacy and account settings access. Level 1 and discovery authorization remain separate. D244 organizes review into photos, dating location, biography and About. Members can tap any available field to edit it directly from review, including unanswered optional fields, and return to finish.

## Location-based dating

Use the member's phone location services as the primary source of physical dating location.

Request appropriate location permission during onboarding and explain the purpose.

Use geographic proximity alongside compatibility and mandatory preferences to recommend nearby members.

Support:

- Foreground location acquisition.
- Location updates while using the application.
- Approximate location permissions.
- Manual location fallback when permission is denied or location is unavailable.
- Preferred dating distance.
- Miles and kilometers.
- Regional eligibility validation.
- Privacy-controlled approximate distance display.

Do not require background location tracking.

Do not continuously track members.

Never publicly disclose exact coordinates, home addresses or workplace addresses.

Implement privacy-preserving distance calculations and anti-triangulation protections.

Separate:

- Physical device location.
- Normal dating location.
- Selected discovery location.
- Hot Match event region.

Preserve approved membership entitlements:

- Free: local discovery.
- Gold: change discovery location and worldwide discovery.
- Platinum: change discovery location, worldwide discovery and multiple discovery locations.

Changing discovery location must not falsify physical location or bypass regional eligibility and event participation restrictions.

Manual fallback must not become an unauthorized premium location-changing mechanism.

Exact location accuracy, update frequency, retention, distance rounding, geographic precedence and anti-spoofing mechanisms remain pending P2.

### D217 dating preference implementation

Group B uses a 25-mile default, a 200-mile maximum, a five-mile minimum and five-mile adjustment increments. The server stores whole miles. Kilometers are a display unit, so switching units preserves the underlying distance. Required preferences are explicit and remain required until the member changes the mode. The opening questionnaire remains the source for whom the member is interested in and their relationship intentions.

The local fixture accepts foreground approximate simulated fixes and manual synthetic cities. It resolves only a city, discards device coordinates and keeps discovery ineligible. There is no selected discovery location or event-region mutation. A simulated location cannot activate a market, predict travel eligibility or grant a member a paid privilege.

OD-015 and OD-016 still govern real location. Propose one foreground refresh per 15 minutes for routine updates, with reconsideration after approximately one mile of significant movement. Propose matching from coarse server-owned areas, discarding raw fixes, publishing only broad distance bands, and refreshing displays on fixed windows to limit repeated-query triangulation. The owner still needs to decide minimum display precision, stale location expiry and retention, and geographic precedence and anti-spoofing. These proposals do not authorize collecting live locations.

D218 approves the privacy direction for the real path and preserves the exact D217 radius limits and unit choices. D235 and D243 revise acquisition to use only foreground device evidence with optional precise permission and support for approximate permission. Keep no movement history and disclose only approximate distance bands where permitted to eligible authenticated members. Review the concrete settings and additive change set before replacing the synthetic path in restricted Development. [Location policy and implementation change set](P6_LOCATION_PRIVACY_PLAN.md)

D229 uses an optional scrolling religion picker with an Other option. Education level is selectable, and the same page offers an optional school or university field for associate, bachelor, master and doctorate degrees. High school, GED or equivalent and other levels skip that field. Prior answers stay stored until replaced. Existing profile visibility policies continue to apply.
