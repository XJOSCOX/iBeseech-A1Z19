# Security Architecture

Status: Planning baseline v1.0 — proposals require owner approval.

Threat model: account takeover, scraping, stalking, impersonation, underage access, payment fraud, staff abuse, message leakage and event races. TLS, secure session rotation/revocation, MFA for staff, secrets management, input validation, rate limits, upload scanning, least privilege, dependency checks, audit trails and encrypted storage. No sensitive logs. Test cross-account access, revoked sessions, replay, webhook signatures and backup restoration. Incident response and security release gate required.
