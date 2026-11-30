# Development Environments

D171 replaces the historical fixed Development tester identities and preprovisioning requirement for separately authorized application registration. The initial intended environment ceiling is two through configuration. Registration and authentication remain disabled in hosted environments until their explicit gates. [Current architecture](P4_CONFIGURABLE_REGISTRATION_AND_DURABLE_SESSIONS.md).

D097 supersedes routine local database requirements under D094 and preserves D096 deployment review. Supabase is the primary Development database and Render is the primary Development backend. One restricted Development environment supports the owner test account and the testing partner account. Local development, emulator use and applicable automated tests remain required. A temporary database or Docker is used only for technically necessary work. P3 remains without live authentication integration or privileged administrative mutations. No hosted service may be provisioned before individual task authorization. Staging and Production remain deferred. [P2 final approval](P2_FINAL_APPROVAL_RECORD.md).

D088 requires the [environment configuration specification](ENVIRONMENT_CONFIGURATION_SPECIFICATION.md) and dual-layer activation. Local first, with separately approved remote need and procurement. Keep independent iBeseech data, credentials and identity projects.

P3 establishes the approved development foundation after P2 design and phase authorization. Authorized Development tasks use actual application interactions with the two approved accounts and non-sensitive test content. Local synthetic fixtures support applicable automation. Treat infrastructure provisioning, real-user data and production activation as separate approved actions. [Release Gates](RELEASE_GATE_SPECIFICATION.md).

D125 sets `https://api-dev.ibeseech.com` as the canonical Development API. Keep `https://ibeseech-api-dev.onrender.com` for manual troubleshooting. Reserve `api.ibeseech.com` for future Production. Future Android builds use a centralized validated endpoint for each variant. [Android environment variants](ANDROID_ARCHITECTURE.md#environment-build-variants).

D053 approves four isolated environment boundaries. D097 defines the restricted Development account and functionality rules. Environment-specific provisioning and technical contracts remain open.

## P0.7.11 — Development environments and feature activation

Establish four planned isolated environments:

1. Local development.
2. Development.
3. Staging.
4. Production.

Require independent credentials and appropriate data isolation.

Development defaults during authorized implementation phases:

Enabled or permitted:

- Under D157, authorize restricted Development email/password first. Google may coexist for the same two testers after successful password and session lifecycle validation and its own authorization. Verified email OTP is deferred and unapproved OTP and recovery paths remain disabled.
- The two initially authorized Development member test accounts, the owner and testing partner.
- Synthetic dating profiles.
- Sandbox payment testing.
- Synthetic Hot Match testing.

Disabled:

- Phone authentication.
- Mandatory phone confirmation for authorized test accounts.
- Public registration.
- Real-user dating.
- Real biometric processing.
- Live criminal-record screening.
- Real payment collection.
- Public Hot Match participation.

Development accounts and fixtures must never appear as genuine production members.

No production activation is authorized by this documentation phase.
