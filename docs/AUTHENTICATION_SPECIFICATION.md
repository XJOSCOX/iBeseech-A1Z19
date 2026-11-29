# Authentication and Account Lifecycle Specification

D097 limits initial Development to the owner and testing partner accounts. D098 applies PostgreSQL-backed capacity checks only to new member creation, preserves otherwise authorized existing-member access, and leaves public registration disabled. [Registration capacity specification](REGISTRATION_CAPACITY_SPECIFICATION.md).

D086 prefers Supabase Auth conditionally. The [authentication architecture](AUTHENTICATION_ARCHITECTURE.md) records documented support and outstanding OTP, claims, linking and session compatibility evidence. Product requirements below remain controlling.

D044 approves this member flow. The three primary methods are email OTP, Google and phone SMS OTP. Passkeys, MFA and recovery are separate security capabilities. Keep contact confirmations separate from public verification and from method availability. Providers and production configuration await approval.

## P0.7.2 — Authentication and account lifecycle

Support exactly three ordinary member sign-in methods:

- Passwordless email OTP.
- Google sign-in.
- Phone number SMS OTP.

Do not require traditional member passwords.

Preserve separately approved passkey, MFA and account security capabilities without introducing additional primary registration methods.

Development defaults:

- Email OTP sign-in enabled.
- Google sign-in enabled.
- Phone OTP sign-in disabled.
- Phone confirmation disabled or deferred for authorized test accounts.
- Public registration disabled.
- Authorized test accounts permitted during approved implementation phases.

Future production:

- Email OTP supported.
- Google sign-in supported.
- Phone OTP supported.
- Mandatory phone confirmation enabled before onboarding proceeds, subject to approved production activation.
- Email confirmation required.
- Staff MFA mandatory.
- Member MFA optional.

Phone sign-in and phone confirmation must be independently configurable.

### Initial application screens

First unauthenticated page:

- Terms of Service.
- Privacy Policy.
- Cookie Policy.
- Required agreement acknowledgment.
- Continue button.

Legal documents must be accessible before authentication.

Separate mandatory terms acceptance, privacy acknowledgment and optional cookie consent where appropriate.

Record applicable document versions, language, acknowledgment and server timestamp after successful authentication.

Second page:

- Continue with email.
- Continue with Google.
- Continue with phone when enabled.

Hide disabled authentication methods.

Do not create separate Sign Up and Sign In pages.

### Passwordless email authentication

When the member selects email:

1. Display a page containing an email address field.
2. Request a one-time passcode.
3. Send the passcode to the supplied email address.
4. Display the passcode entry page.
5. Validate the passcode server-side.
6. Determine account existence only after successful authentication.
7. Sign in an existing account or automatically register an eligible new account.

Approved initial OTP defaults:

- Six digits.
- Ten-minute validity.
- 60-second resend cooldown.
- Maximum five attempts per code.
- Single-use passcodes.
- Replacement codes invalidate previous codes.
- Manual entry and paste supported.
- Secure autofill where supported.

Require:

- Rate limiting.
- Brute-force protection.
- Replay protection.
- Email flooding prevention.
- Account enumeration protection.
- Secure passcode storage and handling.
- Secure session restoration.
- Device and session management.

Never create an account merely because an email address was entered.

### Google authentication

When a member selects Google:

1. Complete secure Google authentication.
2. Validate the authenticated provider identity server-side.
3. Determine whether the identity belongs to an existing account.
4. If the existing account has completed onboarding and satisfies all current eligibility requirements, enter iBeseech directly.
5. If the existing account has incomplete onboarding, resume the appropriate step.
6. If no account exists, automatically register an eligible new account.
7. If mandatory phone confirmation is enabled and incomplete, verify the phone number before proceeding with onboarding.
8. If mandatory phone confirmation is disabled during development, skip that step.
9. Begin or resume onboarding.

Apply equivalent account routing to email and future phone authentication.

### Account routing

Support:

- Existing eligible account with completed onboarding: enter Discover.
- Existing account with incomplete onboarding: resume onboarding.
- New eligible authenticated identity: automatically register.
- Missing mandatory phone confirmation: complete phone confirmation when enabled.
- Pending verification: display verification status.
- Rejected verification: provide authorized correction and appeal workflows.
- Restricted account: enforce applicable restrictions.
- Suspended or banned account: prevent prohibited participation and preserve appropriate protected access.
- Updated mandatory legal agreements: obtain required acknowledgment.
- Disabled registration: prevent unauthorized new account creation.

Disabling registration must not automatically disable existing-member authentication.

Prevent automatic registration from bypassing invitations, market restrictions, account eligibility or authorized test-account controls.

### Account linking

Support secure linking of email, Google and phone authentication identities to one member account.

Do not create duplicate accounts when identities can be securely associated.

Do not merge accounts solely because unverified email addresses or profile information match.

Require appropriate authentication and ownership confirmation before linking or unlinking identities.

Prevent removal of the final usable authentication method without an approved recovery mechanism.

Authentication remains independent of public Photo Verified and Identity Verified statuses.
