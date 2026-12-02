# Codex instructions

Read README.md and the authoritative project documentation in docs before work. The Decision Register, Rules Register, Development Roadmap, Phase Dependency Matrix and Progress Register describe current approvals, constraints and status. Preserve confirmed decisions and escalate unresolved policy contradictions to the owner.

Apply the [documentation authority hierarchy](docs/DOCUMENTATION_AUTHORITY_POLICY.md): protected commitments, latest explicitly approved owner decisions, authoritative detailed specifications, approved roadmap, technical proposals, then historical and superseded material. Read the [master specification](docs/MASTER_PRODUCT_SPECIFICATION.md) and use the [documentation index](docs/DOCUMENTATION_INDEX.md) to find source authority. When active approved requirements conflict, preserve both references, add or identify the [outstanding decision](docs/OUTSTANDING_DECISION_REGISTER.md), and request owner resolution before relying on either interpretation.

Require Codex to:

- Read authoritative project documentation before work.
- Work only within the currently approved phase.
- Treat implementation as production-quality from the beginning.
- Preserve approved business rules.
- Never silently resolve policy contradictions.
- Never introduce unapproved functionality.
- Use synthetic data and authorized test accounts.
- Implement corresponding Android and administrative functionality where applicable.
- Perform relevant tests locally.
- Document actual test results.
- Never commit credentials, secrets or private personal information.
- Commit only intended changes.
- Commit directly to main.
- Push after successful local validation.
- Report the full commit SHA.
- Report changed files, test results, blockers and risks.
- Stop at the approved phase boundary.

Do not begin subsequent phases without owner approval.

D248 keeps the Founder Center and its required local services running across development tasks after the owner starts them with `npm run dev:founder` from VS Code. Preserve localhost binding and the existing staff security controls. Leave the owner's terminal and services running after task work and keep disposable test fixtures separate. [Local service operation](docs/FOUNDER_CENTER_FOUNDATION.md#standing-local-service-operation)

Do not use GitHub Actions as a substitute for local testing.

Apply local testing, migration recovery evidence and independent review as appropriate. Report review or acceptance that is still pending. Production activation, infrastructure provisioning, real-user data, verification and payments require their separate approvals. Use the [workflow](docs/DEVELOPMENT_WORKFLOW.md), [acceptance framework](docs/PHASE_ACCEPTANCE_FRAMEWORK.md) and [release gates](docs/RELEASE_GATE_SPECIFICATION.md).

## P0.10.9 — Permanent Codex operating instructions

Update AGENTS.md to establish the following mandatory rules:

- Read authoritative documentation before beginning work.
- Follow the documentation authority hierarchy.
- Work only within the currently approved task.
- Keep one owner-authorized active task or one explicitly authorized active group under D118. Execute grouped tasks in dependency order and stop dependent work if a prerequisite fails.
- Never automatically begin the next task.
- Never silently expand task scope.
- Never introduce unrelated changes.
- Never silently change approved business rules.
- Never bypass protected platform commitments.
- Treat implementation as production-quality from the beginning.
- Use authorized test accounts and synthetic data.
- Perform relevant testing locally.
- Do not use GitHub Actions as a substitute for local testing.
- Record actual test commands and results.
- Never claim unexecuted tests passed.
- Never commit credentials, secrets or private personal information.
- Commit only intended changes.
- Commit directly to main.
- Push after successful local validation.
- Report the full commit SHA.
- Report changed files, test results, blockers and risks.
- Keep task documents in In Progress until explicit owner acceptance.
- Move accepted tasks to Completed only after all required evidence is recorded.
- Stop at the approved task boundary.

Preserve all previously approved phase-level operating instructions.

The task-driven methodology supplements and strengthens the existing vertical development methodology.

Use the [task register](docs/Tasks/TASK_REGISTER.md), [task template](docs/Tasks/TASK_TEMPLATE.md) and [task workflow](docs/Tasks/TASK_WORKFLOW.md). Final P0 approval does not authorize P1, an implementation task, paid infrastructure or real-user activation.

## P2 architecture boundaries

Follow the [P2 architecture approval record](docs/P2_ARCHITECTURE_APPROVAL_RECORD.md) and [readiness assessment](docs/P2_READINESS_ASSESSMENT.md). Preserve four isolated environments and separate iBeseech identity, database and storage. Protected rules take precedence over environment availability and Founder Center operational settings. Keep sensitive activations fail closed. Keep the private administration path and all credential values out of Git, logs and client configuration. The private gateway requires staff identity, MFA, server-side authority and independently reviewed origin isolation. Do not expose privileged mutation routes before P5 controls are enforceable and tested. P2 is owner-accepted under D093. P3 and each implementation task require separate authorization.

## Mandatory engineering standards

Apply D092 and the [engineering standards](docs/ENGINEERING_STANDARDS.md), [repository structure](docs/REPOSITORY_STRUCTURE.md), platform coding standards and [code review checklist](docs/CODE_REVIEW_CHECKLIST.md) to every future implementation task. Preserve one authoritative migration history, server-owned protected rules, centralized theme and localization resources, safe error contracts and redacted diagnostics. Require applicable local automated and manual evidence, independent review and explicit owner acceptance beyond compilation. Record tooling compatibility and unresolved conflicts before dependent work. Do not start P3 or create an implementation task before separate authorization.

## P2 final acceptance and development responsibilities

Follow the [final P2 approval](docs/P2_FINAL_APPROVAL_RECORD.md). Local development and local automated testing come first. Use PostgreSQL and PostGIS through the D097 Development boundary and optional support infrastructure only when required and authorized. Use non-sensitive test content and a restricted local Founder Center shell with no privileged administrative mutations or live authentication integration in P3. Public registration, real-user operations, real biometric processing, real targeted safety screening and live payments remain disabled. Hosted infrastructure requires separate authorization. Paid services require separate financial approval. A hosted Supabase development project requires an individually authorized task. Preserve one authoritative migration history. Demonstrate compatibility in separately authorized foundation tasks before selecting exact stable supported versions. Validate Node.js and npm, TypeScript, NestJS and Fastify, PostgreSQL and PostGIS, Prisma and the physical schema and migration paths, Android SDK, Kotlin, Android Gradle Plugin, Gradle, JDK, Jetpack Compose, ktlint, Detekt, ESLint, Prettier and applicable testing and security tools. Prerelease dependencies require explicit approval. D101 approves Android Lint and ktlint as the temporary alternative subject to successful integration validation. Detekt is deferred until stable compatibility is demonstrated. Keep compatibility decisions open until evidence exists.

ChatGPT owns task planning, acceptance criteria and independent repository-level review. Codex owns authorized implementation, local testing, documentation, commits and pushes. The owner individually authorizes tasks, performs applicable manual testing and grants final acceptance. Repository-level review does not substitute for required qualified independent security, legal or compliance audits. Keep one active task or group and record all applicable evidence, independent review and explicit owner acceptance before completion.

## Restricted hosted Development and device testing

D096 permits a restricted hosted Development backend for physical Android testing under a separately authorized task. Development and required automated, integration and regression tests remain local. Use non-sensitive test content and only the two D097 authorized test accounts for initial hosted access. Staging and Production infrastructure remain deferred. D096 revises only the local-only boundary under D094. Provision, configure or deploy `ibeseech-api-dev`, `ibeseech-dev` and supporting services only under separately authorized tasks. Require explicit financial approval before paid services. Do not deploy unreviewed commits. Run applicable local tests, record independent repository-level review and deployed SHA, verify hosting and applicable `developmentDebug` APK version, record owner phone evidence and await explicit acceptance. Preserve one authoritative migration history. Production and privileged hosted administrative access remain separately gated. Public registration, real-user operations, live payments, real biometrics, real targeted safety screening, phone authentication and privileged hosted Founder Center access remain disabled. Before authentication is implemented, expose only explicitly approved minimal development endpoints with no sensitive data or privileged capabilities. No remote development authentication bypass. [Deployment amendment](docs/P2_FINAL_APPROVAL_RECORD.md#d096-development-deployment-amendment).

## Restricted Development and registration capacity

D097 establishes one primary hosted Development environment for exactly two explicitly authorized test accounts, the owner and the testing partner. Supabase is the primary Development database, Render hosts the backend, and authorized implementation and required automated tests run locally. Routine work requires neither a continuously running local PostgreSQL database nor a duplicate hosted database. Docker and isolated temporary databases are used only when technically necessary. Use VS Code, Android Studio, Node.js/npm, Prisma and GitHub as applicable. Provide functional integrations in their respective authorized tasks. Use approved mocks only for appropriate isolated tests, failure cases, unavailable providers or protected operations. Require individually authorized services, explicit financial approval for paid resources, reviewed migrations and explicit authority for destructive changes, resets or data deletion.

Under D098, enforce PostgreSQL atomic new-registration admission at the lower configured capacity. Missing or invalid config fails closed for new registrations, with otherwise authorized existing account routes retained. P4 owns admission and P5 owns privileged management after AUD-001 controls are enforceable. No P3 implementation of those features except configuration contracts explicitly needed by a separately approved foundation task. The implementation register remains empty until separate authorization. See the [capacity specification](docs/REGISTRATION_CAPACITY_SPECIFICATION.md).

## Explicit combined task transitions

D106 and D118 allow closing accepted work and starting the next explicitly authorized task or group in one prompt. Record, validate, commit and push closure, then verify zero active tasks before registration. Stop if closure or a prerequisite fails. Acceptance never authorizes later work. Commit and push the new task evidence separately, then stop for independent review and explicit acceptance. [Combined-task workflow](docs/Tasks/TASK_WORKFLOW.md#explicitly-authorized-combined-transitions).

## Risk-based task grouping

D118 permits grouping closely related, bounded, low-risk tasks. Keep separate task IDs, documents, scopes, exclusions, acceptance criteria, evidence, reviews and owner acceptances. High-risk operations remain individually gated. No unrelated work or expansion of the group without explicit owner authorization. [Risk classification and gates](docs/Tasks/TASK_WORKFLOW.md#risk-based-grouping).

D199 directs us to consolidate technically related, bounded work when the owner authorizes a D118 group. Execute dependencies in order, resolve ordinary dependencies within scope, and complete implementation, enforcement, local testing, documentation, commit and push in the same execution. Retain separate task evidence and the applicable high-risk and hosted activation gates.

## Permanent credential handling

D109 establishes this rule. The owner performs external provider authentication manually. Codex must never inspect, retrieve, capture, print or expose credential-bearing browser authentication redirects, authentication URL fragments, OAuth access or refresh tokens, browser session cookies, credential-bearing browser storage, passwords, database credentials or provider secret keys. Authorized integrations may read application credentials programmatically from approved environment configuration. Never display or record the values. Use redacted validation and non-sensitive provider evidence.

## Database runtime and migration boundary

Use the dedicated application schema and distinct runtime and migration roles for hosted database access. Reserve the bootstrap account for authorized maintenance. Do not put the bootstrap credential into runtime configuration or deployment. Keep the Data API disabled until separately authorized. Require reviewed migration artifacts and explicit role privileges, with forced RLS where required by the approved policy. See the [database security setup](docs/DATABASE_SECURITY_SETUP.md).

## Android environment boundary

D132 limits the Android application to Development and future Production. The backend environment definitions and isolated release testing requirements remain in force. Exercise Android network regressions with isolated fixtures. Production requires separate authorization.

## Shared application and configurable registration

D170 requires production-quality application logic shared across environments, typed server configuration, isolated provider settings and separate activation authority. D171 supersedes historical fixed Development testers, preprovisioning and two-slot logic for separately authorized registration. The initial intended Development ceiling is two through configuration, with D098 and D167 still controlling. D172 makes effective backend availability the source of functional button visibility. Keep hosted registration and authentication disabled until independently accepted and separately authorized. [Current architecture](docs/P4_CONFIGURABLE_REGISTRATION_AND_DURABLE_SESSIONS.md).

D186 requires complete secure functionality through centralized configuration. Implement related security and behavior within the same authorized task, test enabled and disabled configurations locally, and avoid intermediate deploys or source edits solely to activate complete functionality. Preserve provider independence, genuine security dependencies, fail-closed behavior and separate activation authority. [Engineering standards](docs/ENGINEERING_STANDARDS.md).

D189 requires each task that adds, removes or changes an environment variable to synchronize the centralized schema, all applicable private environment profiles and tracked templates, and the affected configuration documentation within that task. Keep Local and Render profiles distinct. Preserve private values and activation boundaries, validate applicable profiles without printing values, and report any unresolved settings. Synchronizing a local deployment profile grants no hosted change authority. [Engineering standards](docs/ENGINEERING_STANDARDS.md)

D225 applies alongside D186 and D221 in all phases. Build intended functionality and permanent enforcement together. Keep synthetic fixtures available for automated tests while supporting actual application data. Share architecture across isolated environments wherever practical. Use centralized, configurable policies for lasting protections and functional dependencies. [Engineering standards](docs/ENGINEERING_STANDARDS.md)

D261 reaffirms D186, D199, D221 and D225 for P7 and all later phases. Reuse existing environment, capacity, authorization and security controls. Support practical testing with the two existing Development members without temporary hardcoded bypasses, artificial later-phase gates or avoidable feature restrictions. Preserve permanent authentication, adult eligibility, privacy, data security and durable verification, entitlement and safety contracts. Make supported business policy dynamically configurable through the Administration Center. Do not expand activation authority or sacrifice concrete security, privacy, legal or data-integrity requirements. [Standing decision](docs/DECISION_REGISTER.md)
