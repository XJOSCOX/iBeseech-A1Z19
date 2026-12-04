# Development Environments

D171 replaces the historical fixed Development tester identities and preprovisioning requirement for separately authorized application registration. D293 and D326 supersede the initial two-member ceiling with ordinary capped hosted Development registration at 20. The owner distributes the Development app privately to intended adults. The API uses the approved registration and eligibility controls and does not require an invitation code. Other hosted environments retain independent activation gates. [Current architecture](P4_CONFIGURABLE_REGISTRATION_AND_DURABLE_SESSIONS.md).

D097 supersedes routine local database requirements under D094 and preserves D096 deployment review. Supabase is the primary Development database and Render is the primary Development backend. One restricted Development environment initially supported the owner and testing partner accounts. D293 and D326 expand ordinary Development admission to 20 total members. Local development, emulator use and applicable automated tests remain required. A temporary database or Docker is used only for technically necessary work. P3 remains without live authentication integration or privileged administrative mutations. No hosted service may be provisioned before individual task authorization. Staging and Production remain deferred. [P2 final approval](P2_FINAL_APPROVAL_RECORD.md).

D088 requires the [environment configuration specification](ENVIRONMENT_CONFIGURATION_SPECIFICATION.md) and dual-layer activation. Local first, with separately approved remote need and procurement. Keep independent iBeseech data, credentials and identity projects.

P3 established the approved development foundation after P2 design and phase authorization. Today authorized Development tasks use approved testing accounts and non-sensitive test content within D293 and D326. Local synthetic fixtures support applicable automation. Treat infrastructure provisioning, real-user data and production activation as separate approved actions. [Release Gates](RELEASE_GATE_SPECIFICATION.md).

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
- Public Production registration. Ordinary capped Development registration is authorized under D293 and D326.
- Real-user dating.
- Real biometric processing.
- Live criminal-record screening.
- Real payment collection.
- Public Hot Match participation.

Development accounts and fixtures must never appear as genuine production members.

No production activation is authorized by this documentation phase.
