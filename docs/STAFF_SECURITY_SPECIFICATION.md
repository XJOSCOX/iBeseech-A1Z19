# Staff Security and Emergency Access Specification

D087 confirms the [private gateway](PRIVATE_ADMINISTRATION_GATEWAY.md) flow, approved token/session defaults and scoped revocation authority. Emergency access, precise scopes and hosted isolation evidence remain gated.

D042 approves these requirements. Independent approval design, production recovery procedures and succession still need legal and security review.

D203 approves initial local staff email/password followed by mandatory TOTP, invitation-only staff enrollment, protected Founder bootstrap and single-use hashed recovery codes. Non-Founder recovery requires a new TOTP proof before staff session issuance. Emergency access, hosted isolation, Founder continuity and qualified review retain their separate approval requirements. [T002 local validation](Tasks/Completed/P5-T002.md)

## P0.6.7 — Staff security and emergency access

Require:

- Mandatory staff MFA.
- Preferred passkeys and hardware security keys.
- Supported TOTP.
- No SMS-only staff MFA.
- Recent authentication within five minutes for sensitive actions.
- Lock the Administration Center after five minutes without staff activity. Active staff may continue routine work with their current scoped authority. Reopen a locked workspace through the existing private sign-in and MFA flow.
- Staff inactivity timeout of 15 minutes.
- Maximum staff session duration of eight hours.
- Immediate session revocation.
- Login notifications.
- Secure recovery codes.
- Privileged action logging.
- Separate staff and ordinary dating identities.
- No shared administrative accounts.

Require recent authentication for:

- Role changes.
- Permission assignments.
- Permanent bans.
- Sensitive evidence access.
- Refunds.
- Financial exports.
- Market activation.
- Event cancellation.
- Policy publication.
- Emergency access.

The workspace lock and the recent-MFA requirement are separate. Foreground
interaction and deliberate navigation can extend the workspace activity
window. Status checks and prefetch do not extend it. Activity does not renew
the MFA timestamp or the hard session lifetime. The signed backend dispatcher
checks the lock before allowing authenticated workspace commands.

Staff with an active, unlocked session can renew recent authentication by
entering a fresh authenticator code in the Administration Center. The server
uses the existing staff factor rate limit and single-use TOTP step check,
audits successful renewal, and updates only the current session's MFA time.
Renewal preserves the original sign-in time and absolute session limit.

Design independent approval requirements for designated high-impact operations.

### Emergency access

Support controlled emergency access for essential operational or security recovery.

Requirements:

- Preauthorized personnel only.
- Maximum initial duration of 60 minutes.
- Mandatory justification.
- Strong authentication.
- Minimum necessary scope.
- Immediate security notifications.
- Tamper-resistant audit logging.
- Automatic expiration.
- Mandatory post-incident review.

Emergency access cannot bypass protected privacy, consent, authorization or audit requirements.

No hidden universal administrator accounts or undocumented backdoors.

### Founder protection and succession

Document:

- Multiple hardware security keys.
- Secure offline recovery credentials.
- Founder account recovery.
- Controlled ownership transfer.
- Founder succession.
- Protection against unauthorized ownership changes.
- Emergency continuity.

Exact corporate succession, ownership transfer and emergency approval procedures remain pending legal and security review.
