# Security Architecture

D156 requires provider portability with existing enforcement intact. Keep application authorization and revocation state independent of provider sessions. Review grants, RLS, verified TLS, role separation, fail-closed behavior and protected administration on any separately authorized replacement or restoration. [Provider independence architecture](PROVIDER_INDEPENDENCE_ARCHITECTURE.md).

D087–D091 establish current [technical security controls](SECURITY_IMPLEMENTATION_SPECIFICATION.md), [private gateway](PRIVATE_ADMINISTRATION_GATEWAY.md) and [configuration precedence](ENVIRONMENT_CONFIGURATION_SPECIFICATION.md). AUD-001/002/003 remain open.

Three primary ordinary member sign-in methods use email OTP, Google or phone SMS OTP. Keep passkeys and MFA in the approved account-security layer. Require server-side OTP validation, replay and enumeration defenses, rate limits, verified linking, secure sessions and backend registration gates. Staff authentication stays separate under D042. Isolate environment credentials and data. [Authentication Specification](AUTHENTICATION_SPECIFICATION.md) · [Development Environments](DEVELOPMENT_ENVIRONMENTS.md).

Enforce deny-by-default server authorization with six independent inputs. D042 requires staff MFA without SMS-only authentication, five-minute recent authentication for sensitive operations, 15-minute inactivity timeout, eight-hour maximum session, immediate revocation and separate staff identities. Emergency access is preauthorized, scoped, audited and initially capped at 60 minutes. [Staff Security Specification](STAFF_SECURITY_SPECIFICATION.md).

Enforce market eligibility and approval on the server. Validate and version configuration and preserve tamper-resistant audit records. A market change cannot bypass safety, membership, legal or event restrictions. Retain protected account and safety actions under restricted states with appropriate authorization. Detailed enforcement and access assignments remain open. [Market Activation Specification](MARKET_ACTIVATION_SPECIFICATION.md).

Use server-authoritative deadlines and cross-device participation state. Protect limits against region, VPN and clock manipulation. Safely suspend or terminate when essential safety, reporting, blocking, eligibility or authorization fails. Sensitive event interventions require recent authentication, justification, confirmation and tamper-resistant audit. [Event Center](ADMINISTRATION_SPECIFICATION.md).

## Approved staff authorization

Enforce [D025](DECISION_REGISTER.md) on the server. Treat primary role, access packages, individual permissions, membership entitlements, verification status and account status as separate inputs. Check protected role boundaries and applicable grants, scope, expiry, account status and conflicts before privileged actions. Deny privileged access to Member accounts. Enforce Founder-only permanent bans, the Administrator 90-day limit and the explicitly delegated Moderator seven-day limit regardless of package contents.

Use separate privileged and personal dating identities. Require staff MFA, recent authentication for sensitive actions, least privilege, automatic expiry of temporary delegation and immediate revocation of effective access. Require independent appeals and separation of duties. Private conversations require evidence-scoped authorization. Record privileged actions and grant changes in tamper-resistant audit records. Exact controls for conflicts, emergency access, retention and operational response remain for detailed design.

## Baseline security design

Status: Planning baseline v1.0 — proposals require owner approval.

Threat model: account takeover, scraping, stalking, impersonation, underage access, payment fraud, staff abuse, message leakage and event races. TLS, secure session rotation/revocation, MFA for staff, secrets management, input validation, rate limits, upload scanning, least privilege, dependency checks, audit trails and encrypted storage. No sensitive logs. Test cross-account access, revoked sessions, replay, webhook signatures and backup restoration. Incident response and security release gate required.

D140 restricts the Founder Center foundation to local loopback. Its browser header policy and Development-only live reload exceptions are recorded in the [Founder Center foundation](FOUNDER_CENTER_FOUNDATION.md#security-boundaries). Existing D087 protection and hosted security review gates remain in force.
