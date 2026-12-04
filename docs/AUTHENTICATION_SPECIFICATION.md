# Authentication and Account Lifecycle Specification

D170–D172 supersede fixed tester identities, mandatory preprovisioned ordinary identities and independent three-state functional presentation. D171 permits separately authorized configurable Development self-registration with initial capacity two. D172 derives visibility solely from verified effective backend availability. D157 still controls sequencing and passwordless Production. The [current contract](P4_CONFIGURABLE_REGISTRATION_AND_DURABLE_SESSIONS.md) distinguishes existing authentication, provider provisioning, legal admission and eligibility.

D156 requires a provider-independent NestJS authentication contract with only the authorized Supabase adapter planned. The application owns account IDs, session security state, authorization, eligibility, restrictions, legal acceptance and admission. Provider token, hook, SDK and session behavior remains within the integration boundary. Supabase Free is a conditional candidate pending provider enforcement proof. [Provider independence architecture](PROVIDER_INDEPENDENCE_ARCHITECTURE.md).

D097 limited initial Development to the owner and testing partner accounts. D293 and D326 now authorize ordinary capped registration at 20 via the Development email/password flow, with private APK distribution to intended adults, tester acknowledgements, and independently gated Production auth. D098 applies PostgreSQL-backed capacity checks only to new member creation, preserves otherwise authorized existing-member access, and does not grant activation by itself. Production admission is separately gated. [Registration capacity specification](REGISTRATION_CAPACITY_SPECIFICATION.md).

D086 prefers Supabase Auth conditionally. The [authentication architecture](AUTHENTICATION_ARCHITECTURE.md) records documented support and outstanding OTP, claims, linking and session compatibility evidence. Product requirements below remain controlling.

D044 approves this member flow. The three primary methods are email OTP, Google and phone SMS OTP. Passkeys, MFA and recovery are separate security capabilities. Keep contact confirmations separate from public verification and from method availability. Providers and production configuration await approval.

D161 establishes the admission order: display legal documents, authenticate the provider identity, validate authorization and capacity, capture applicable explicit acceptance and acknowledgment, atomically create account, identity and legal records, begin onboarding and grant access only after eligibility. Welcome completion and independently verified inbox ownership remain distinct. [Local foundation](P4_ACCOUNT_IDENTITY_ADMISSION_FOUNDATION.md).

D166 approves the member session policy. D168 authorizes [P4-T003 isolated password and session contracts](P4_RESTRICTED_PASSWORD_AND_SESSIONS.md). Credential custody and provider behavior remain separately gated before live use.

## P0.7.2 — Authentication and account lifecycle

Support exactly three ordinary member sign-in methods:

- Passwordless email OTP.
- Google sign-in.
- Phone number SMS OTP.

Production remains passwordless. D129 approves a temporary exception for the two authorized Development test identities only.

Preserve separately approved passkey, MFA and account security capabilities without introducing additional primary registration methods.

D157 establishes the current Development sequence and retains D129's separate provider enforcement and Production protections.

Future production:

- Email OTP supported.
- Google sign-in supported.
- Phone OTP supported.
- Mandatory phone confirmation enabled before onboarding proceeds, subject to approved production activation.
- Email confirmation required.
- Staff MFA mandatory.
- Member MFA optional.

Phone sign-in and phone confirmation must be independently configurable.

## D129 — Restricted Development authentication sequence

D129 established the two-tester password exception, direct-provider enforcement and passwordless Production. Its original ordering was restricted password, verified email OTP, then Google. D157 supersedes that order and retains the exception and enforcement requirements.

## D157 — Current authentication sequence

Future authorized P4 work starts with Supabase Auth email and password for the owner and one authorized testing partner. Public registration, anonymous sign-in, Google sign-in, email OTP, unapproved recovery, phone sign-in and phone confirmation remain disabled during the initial password stage. Initially use no custom SMTP. Email ownership confirmation may be deferred for these two identities only. Supabase Auth manages passwords. The application must not store passwords.

These are intended initial Development values following separate activation approval. The centrally validated password and OTP availability controls are independent. P4-T003 only exposes a Local fixture-injected contract. The [configuration specification](ENVIRONMENT_CONFIGURATION_SPECIFICATION.md#d157--intended-development-authentication-states) records the subsequent Google stage.

```dotenv
AUTH_EMAIL_AVAILABLE=true
AUTH_PASSWORD_SIGNIN_AVAILABLE=true
AUTH_OTP_SIGNIN_AVAILABLE=false
AUTH_GOOGLE_AVAILABLE=false
AUTH_PHONE_AVAILABLE=false
PHONE_CONFIRMATION_AVAILABLE=false
PUBLIC_REGISTRATION_ALLOWED=false
```

D194 defers Google until the core dating application is substantially developed. The original sequence requires successful restricted password authentication and session lifecycle validation, including restoration, refresh, sign-out and revocation. Future Google coexistence requires separate authorization and is outside P4 acceptance. Temporary password accounts may lack independent inbox verification. Administrative email confirmation cannot establish inbox ownership. Require separately approved ownership verification and immutable identity reconciliation before linking Google to an existing account. Block Google activation unless safe provider-side linking is established and duplicate account creation is prevented. Keep OTP and unapproved recovery paths unavailable at both provider and backend boundaries throughout P4.

### Deferred verified email OTP milestone

Verified OTP, email delivery configuration and password retirement are outside P4 completion and require a separately authorized future milestone before Production launch. No phase number is assigned and SMTP selection, purchase and configuration require separate approval. Retain the verified inbox-ownership requirement, six-digit codes, ten-minute expiry, a 60-second resend cooldown, at most five verification attempts, single use, replacement invalidation, replay protection, neutral responses and enumeration protection. Enforce the policy across every permitted provider path. Preserve application account IDs, retire password credentials and grants, prevent recovery-driven password recreation and revoke affected password sessions. The provider capability gaps remain open. [Provider feasibility](P4_AUTH_PROVIDER_FEASIBILITY.md).

Production remains passwordless regardless of configuration values. Validate Supabase's actual enforcement capabilities under OD-008 before selecting a mechanism. Both the backend and provider must enforce the authorized identities, authentication-method restrictions and D098 admission. Validate that direct Supabase requests cannot bypass these controls. Hiding a control or removing an application endpoint is insufficient to disable the provider grant. Stop before activation if provider-level enforcement cannot be established. Founder Center settings cannot override these boundaries.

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

Support secure linking of verified email, Google and phone authentication identities to one member account when separately authorized.

Do not create duplicate accounts when identities can be securely associated.

Bind verified identities by immutable issuer and subject within the application. Email addresses cannot be permanent identity keys, and matching email addresses cannot trigger automatic account merges, including when both addresses are verified. Matching profile information also cannot establish ownership.

Require appropriate authentication and ownership confirmation before linking or unlinking identities.

Prevent removal of the final usable authentication method without an approved recovery mechanism.

Authentication remains independent of public Photo Verified and Identity Verified statuses.
