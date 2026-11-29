# Onboarding and Dating Location Specification

D045 approves onboarding and foreground location. Pay particular attention to the distinction between required data and whether a profile field is visible, and to the separation of device, ordinary dating, selected discovery and event locations. The minimum photo count and exact location implementation remain pending.

## P0.7.3 — Registration and onboarding

New members automatically enter onboarding after successful authentication and any enabled mandatory contact confirmation.

Approved onboarding sequence:

1. First name.
2. Date of birth.
3. Gender identity.
4. Who the member wants to meet.
5. Relationship intentions.
6. Relationship structure.
7. Phone location permission.
8. Preferred dating distance.
9. Languages.
10. Interests.
11. Lifestyle preferences.
12. Education and occupation.
13. Biography.
14. Profile prompts.
15. Profile photographs.
16. Mandatory Level 1 photo and video verification.
17. Optional Level 2 government identity verification.
18. Profile review.
19. Final eligibility check and entry into iBeseech.

Required information:

- First name.
- Date of birth.
- Gender identity.
- Dating preferences.
- Relationship intentions.
- Relationship structure.
- Usable dating location.
- Preferred dating distance.
- Languages.
- Required profile photographs.
- Mandatory Level 1 verification.
- Profile review.

Interests, biography and profile prompts are recommended.

Lifestyle, education and occupation information remain optional.

Level 2 verification remains optional by default, subject to approved safety, fraud, age-assurance and legal exceptions.

The minimum required photograph count remains pending. Preserve the approved maximum of nine photographs and five profile prompts.

Support:

- Automatic onboarding progress saving.
- Resume incomplete onboarding.
- Back navigation.
- Skipping optional steps.
- Clear explanations of requested information.
- Profile field privacy controls.
- Pending verification states.
- Verification corrections and appeals.
- Accessible verification alternatives subject to approval.

Do not publish incomplete or ineligible profiles.

Prevent underage participation.

Prevent ordinary dating access before mandatory eligibility and verification requirements are satisfied.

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
