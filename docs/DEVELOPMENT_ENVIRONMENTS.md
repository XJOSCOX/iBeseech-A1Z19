# Development Environments

D096 permits a restricted hosted Development backend for physical Android testing under a separately authorized task. Development and required automated, integration and regression tests remain local. Synthetic data and authorized test accounts only. Staging and Production infrastructure remain deferred. [Development infrastructure](INFRASTRUCTURE_ARCHITECTURE.md#restricted-hosted-development). Public registration, real-user operations, live payments, real biometrics, real targeted safety screening, phone authentication and privileged hosted Founder Center access remain disabled. Before authentication is implemented, expose only explicitly approved minimal development endpoints with no sensitive data or privileged capabilities. No remote development authentication bypass.

D094 approves the local-first foundation. Local development and local automated testing come first. Use local PostgreSQL and PostGIS and local Redis-compatible infrastructure when required. Use synthetic data only and a restricted local Founder Center shell with no privileged administrative mutations or live authentication integration in P3. Public registration, real-user operations, real biometric processing, real targeted safety screening and live payments remain disabled. Hosted infrastructure requires separate authorization. Paid services require separate financial approval. A hosted Supabase development project requires an individually authorized task. [P2 final approval record](P2_FINAL_APPROVAL_RECORD.md).

D088 requires the [environment configuration specification](ENVIRONMENT_CONFIGURATION_SPECIFICATION.md) and dual-layer activation. Local first, with separately approved remote need and procurement. Keep independent iBeseech data, credentials and identity projects.

P3 establishes the approved development foundation after P2 design and phase authorization. Earlier dating functionality runs with authorized test accounts and synthetic data only. Treat infrastructure provisioning, real-user data and production activation as separate approved actions. [Release Gates](RELEASE_GATE_SPECIFICATION.md).

D053 approves four planned isolated environments and gated synthetic development defaults. Environment-specific provisioning and technical contracts remain open.

## P0.7.11 — Development environments and feature activation

Establish four planned isolated environments:

1. Local development.
2. Development.
3. Staging.
4. Production.

Require independent credentials and appropriate data isolation.

Development defaults during authorized implementation phases:

Enabled or permitted:

- Email authentication.
- Google authentication.
- Authorized test accounts.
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

Synthetic accounts must never appear as genuine production members.

No production activation is authorized by this documentation phase.
