# Android Application Specification

The [Android architecture](ANDROID_ARCHITECTURE.md) records D085 native implementation direction and outstanding device, library and store validation. Android-first independent release is unchanged.

Build an installable Android shell with authorized development connectivity in P3 and functional legal-first authentication in P4, sequenced under D157 from two-account Development email/password to separately authorized Google, with verified email OTP and password retirement required at a later pre-Production milestone. Deliver applicable Android screens in every vertical feature phase. P20 integrates and optimizes them and P28 is the independently gated launch. [Development Milestones](DEVELOPMENT_MILESTONES.md).

D125 sets `https://api-dev.ibeseech.com` as the future `developmentDebug` API base URL. Centralize it in validated variant configuration. The Render hostname is for operator troubleshooting and `api.ibeseech.com` is reserved for future Production. [Environment variants](ANDROID_ARCHITECTURE.md#environment-build-variants).

Android is the first member application. The scope below defines the D047 screen inventory. See the [client strategy](CLIENT_PLATFORM_STRATEGY.md), [navigation](APPLICATION_NAVIGATION.md) and [launch scope](LAUNCH_FEATURE_SCOPE.md) for sequencing and dependencies.

## P0.7.5 — Application screen inventory

Document screens covering:

### Startup and authentication

- Splash.
- Session restoration.
- Maintenance.
- Required application update.
- Terms of Service.
- Privacy Policy.
- Cookie Policy.
- Legal acknowledgment.
- Authentication method selection.
- Email entry.
- Email OTP.
- Google authentication.
- Future phone entry.
- Future phone OTP.
- Mandatory phone confirmation when enabled.
- Account recovery.
- Security challenges.
- Restricted account access.

### Onboarding

- All approved onboarding steps.
- Location permission.
- Distance preferences.
- Profile setup.
- Verification submission.
- Verification pending.
- Verification rejection.
- Verification appeals.
- Profile review.
- Eligibility confirmation.

### Dating

- Swipe discovery.
- Browse discovery.
- Profile details.
- Filters.
- Recommendations.
- Incoming and outgoing likes.
- Super Likes.
- First impressions.
- Match celebration.
- Match list.
- Connection details.
- Conversation list.
- Private chat.
- Message search.
- Archived conversations.

### Events

- Event directory.
- Event details.
- Reservations.
- Reminders.
- Waiting lobby.
- Partner introduction.
- Temporary conversation.
- Reconnection.
- Successful match.
- Session summary.
- Event history.

### Account management

- My profile.
- Edit profile.
- Photographs.
- Profile prompts.
- Profile preview.
- Verification Center.
- Level 1 verification.
- Level 2 verification.
- Verification status.
- Membership comparison.
- Subscription management.
- Usage limits.
- Dating preferences.
- Mandatory and flexible filters.
- Visibility modes.
- Blocked members.
- Communication permissions.
- Authentication methods.
- MFA.
- Devices and sessions.
- Notification history.
- Notification preferences.
- Language.
- Appearance.
- Accessibility.
- Location settings.
- Help Center.
- Support tickets.
- Safety Center.
- Reports.
- Restrictions.
- Appeals.
- Data export.
- Account deactivation.
- Account deletion.

Preserve approved membership, safety and privacy boundaries on every screen.

## Accepted Development runtime baseline

D344 closes R2 Android Audit and Stabilization and establishes 86fec691c38310a32da86ef6445a0cba02066fa2 as the accepted Android runtime revision against hosted Backend Version 1 Build 17 and 59 applied migrations. This acceptance is limited to the Development scope. R3 and P8.3 retain separate authorization. [R2 closure](Tasks/Completed/P8.2-R2.4.md#d344-final-d092-acceptance-and-d106-closure)
