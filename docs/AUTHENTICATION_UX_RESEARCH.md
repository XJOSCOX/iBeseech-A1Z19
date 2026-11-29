# Authentication and Onboarding UX Research

Public documentation accessed 2026-11-29. Source IDs expand to evidence and limitations in the [source register](P1_RESEARCH_SOURCE_REGISTER.md). Authentication, contact confirmation, liveness, identity verification and recovery are separate outcomes. No account was created or authenticated during research.

| Platform | Entry, contact and onboarding | Recovery, linking and constraints |
|---|---|---|
| Tinder | App docs show phone validation, prompted email and optional Apple/Google linking. Web path differs. Photos/prompts/interests and US Face Check rollout documented. TI01 TI03 TI04 | Contact validation is not proof of email OTP sign-in. No full account-routing, restoration or minimum-photo specification verified. |
| Bumble | Phone sign-up with six-digit SMS or call, links to profile setup. US photo verification mandatory per operator, optional elsewhere unless required for safety. BU04 BU06 | Help describes adding Facebook/phone/Apple methods and login help. Unlink/recovery threat model and session restoration unknown. BU04 |
| Hinge | Login/access help plus 18+ and regional age-check documentation. Photo or prompt context and optional selfie badge; Face Check and age flows can still be mandatory for a given region. HI03 HI04 HI05 HI06 HI10 HI14 | Some same-number profile details can be restored within 90 days. This is not session restoration. Complete minimum setup/profile photos and primary auth menu not established. HI15 |
| Badoo | App/web methods include phone, email and Google, with Facebook/Apple client caveats. Separate selfie/photo and conditional ID/age checks. BA03 BA08 BA09 | Multi-provider support is not evidence of ownership-proven linking. Full onboarding gate order and accessibility alternatives not established. |
| OkCupid | SMS-capable number required for signup in SMS help, plus SMS code login to linked number. Questions and photo-to-message requirement documented. Privacy policy discloses credentials and third-party options without proving currently offered credentials. OK03 OK04 OK07 OK09 | Recovery can route linked number to an existing account. No evidence of secure merge behavior, complete selfie flow or session policy. OK03 |
| Facebook Dating | Dating operates inside Facebook with separate profile and adult scope. Historical US age test describes ID or video age estimate. FB01 FB02 FB05 | Facebook credential recovery is not Dating-specific. Current test coverage, mandatory photographs and Dating session semantics unknown. |
| Match | SMS verification and separate optional profile photo badge. The Match Standard describes photo/effort labels. MA04 MA05 MA07 | No complete primary sign-in menu, confirmation/creation order or recovery path established. |
| Coffee Meets Bagel | OTP troubleshooting documented with unsupported number markets; selfie/liveness badge and conditional escalation separate from contact confirmation. CM07–CM09 | Frozen/blocked and appeal handling follows published safety policy. Authentication linking, session restoration and profile minimum not established. CM09 |
| happn | Phone, Google and Apple on iPhone. Terms describe personal fields and at least one photo in described phone signup; gesture video certification separate from age/ID checks. HA02 HA04 HA05 | No ownership-proven linking or session restoration verified. Crossed-path permission request placement and precise settings not tested. |
| eharmony | Questionnaire after registration; optional SMS Verification badge. Enhanced messaging requires Premium. EH02–EH04 | Public email/passwordless options, confirmation gating, linking and session restoration not established. Optional SMS badge is not phone sign-in. |

## Cross-product questions and evidence status

| Compared dimension | Evidence retained, remaining gap and iBeseech treatment |
|---|---|
| Email authentication and email OTP | Badoo reports email as a route and Tinder email confirmation when prompted. Neither establishes an equivalent primary passwordless email OTP route. BA03 TI03. iBeseech keeps its D044 email OTP flow. |
| Google, phone and other sign-in | Google examples TI03 BA03 HA04; phone/code examples BU04 OK03 CM07 HA04. Apple or Facebook reference is competitor-only. Apple login can be platform-specific. |
| Contact confirmation | TI03 BU04 OK03 MA04 EH04; distinguish verification and runtime gates. Exact cross-platform confirmation timing untested. |
| Automatic creation and existing routing | OK03 documents linked-number routing. No equivalent end-to-end auto-registration sequence verified. iBeseech provisions after successful authentication and gate checks. |
| Account linking, recovery and session restoration | BU04 supports additional methods, HI15 documents profile restoration and CM07 provides code troubleshooting. None demonstrates secure merging or session lifecycle. |
| Legal acknowledgment before authentication | Terms/help sources do not establish exact first-screen consent or record persistence. Preserve legal-first and versioned acknowledgment. |
| Age and verification | Hinge 18+ and region checks HI03 HI06; Meta historical test FB05; Badoo BA09; Match MA06; CMB CM08 CM09; happn HA02. Treat published policies separately from actual age outcomes. |
| Required fields, minimum photos and completion | HA02 states a photo floor in one signup path, OK07 covers messaging rather than signup, HI05 covers verification rather than signup. OK04 and EH03 describe questionnaire flows. No across-app minimum inferred. |
| Location permissions | HA03 documents proximity approach; TI02 Passport is a paid discovery setting. Compared permissions/default screens were not independently inspected. Preserve foreground, approximate/manual fallback and safe separation of selected location. |
| Accessibility and friction | No hands-on step counts, conversion, error-path or assistive-technology audit. OTP failure, questionnaire length and biometric retry are potential friction, not measured abandonment. Use clear errors, resumable steps, permission explanations and approved accessible verification routes. |

## P2 hypotheses for validation

- Make confirmation, device permissions and Level 1 verification progress individually legible. Validate accessibility, retry and interrupted onboarding against [Authentication](AUTHENTICATION_SPECIFICATION.md) and [Onboarding](ONBOARDING_SPECIFICATION.md).
- Test scope-limited account recovery, calibrated retry feedback, no duplicate account creation and a consent-safe path when phone confirmation is unavailable. Preserve exactly email OTP, Google and phone SMS OTP. Development email and Google remain enabled, phone sign-in disabled, authorized test phone confirmation controls independent, and future approved production phone confirmation mandatory. Keep legal-first, authenticated registration, existing routing and resume. OD-008–OD-014, OD-017–OD-020.
- No competitor finding changes an approved auth method or removes a verification gate. [Adoption register](FEATURE_ADOPTION_REGISTER.md).
