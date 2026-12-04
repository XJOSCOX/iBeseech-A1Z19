# Engineering Standards

D186 requires secure functionality and its enforcement to be completed together within the authorized task. Test enabled and disabled configurations locally. Use centralized typed environment configuration to control completed behavior after its security prerequisites are met. Avoid intermediate deployments and temporary hardcoded activation conditions that require source edits solely to enable complete functionality. Preserve D156 provider independence, D170 production-quality engineering, protected authorization, fail-closed behavior and separate activation approval. Resolve ordinary related implementation dependencies in the same authorized task.

D189 requires same-task synchronization when an environment variable is added, removed or changed. Reconcile the centralized schema and each applicable private profile, tracked template and operating guide. Keep Local and Render settings distinct and verify the supported names, defaults, purpose-specific exclusions and disabled capability gates. Preserve existing credentials and record only redacted validation results and unresolved values. Hosted changes retain their separate authorization gates. [Render profile procedure](RENDER_DEVELOPMENT_SETUP.md#dedicated-render-environment-profile)

D170 requires building shared production-quality logic once, configuring each environment with typed validated inputs, and activating only when ready and authorized. Keep provider and infrastructure details behind their integration boundaries. D171 prohibits fixed tester identities and hardcoded membership ceilings in ordinary admission. [Current architecture](P4_CONFIGURABLE_REGISTRATION_AND_DURABLE_SESSIONS.md).

D097 established one primary hosted Development environment for the initial owner and testing partner accounts. D293 and D326 govern its current capped registration. Supabase is the primary Development database, Render hosts the backend, and authorized implementation and required automated tests run locally. Routine work requires neither a continuously running local PostgreSQL database nor a duplicate hosted database. Docker and isolated temporary databases are used only when technically necessary. Preserve one authoritative migration history, reviewed-commit deployment and variant-specific endpoint validation. No remote verification substitutes for required local evidence. [Development workflow](DEVELOPMENT_WORKFLOW.md#reviewed-development-deployment-and-phone-testing).

D221 applies across P6 and subsequent development phases. Prioritize functional implementation and local validation with adequate available resources. Optimize for temporary Development hosting only when its limits prevent a necessary functional test. Continue to enforce security, integrity, input and resource bounds, timeouts and recovery in each authorized task. Keep production performance tuning, capacity sizing, scaling and representative load tests in the applicable pre-launch phases. Separate owner authorization is required before paid infrastructure or an upgrade. [Decision Register](DECISION_REGISTER.md)

D225 applies alongside D186 and D221 in every phase. Build the intended functional behavior and its enforcement together. Share architecture across Development and Production wherever practical. Use centralized configuration for lasting security, privacy, legal, abuse prevention, infrastructure and operational policies. Keep synthetic fixtures available for tests while supporting actual application data. Avoid temporary restrictions that require unnecessary rework, tests or repeated approvals.

D092 makes P2.19 mandatory for future implementation tasks. P2.19 is Complete and Owner-Accepted under D093. P3 was authorized under D099 and is Completed under D152. P3-T001 is Completed under D102. P3-T002 is Completed under D104. P3-T003 is Completed under D107. P3-T004 is Completed with conditional acceptance under D109. P3-T005 is Completed under D111. P3-T005A is Completed under D113. P3-T006 is Completed under D115. P3-T007 is Completed under D117. P3-T008 and P3-T009 are Completed under D120. P3-T010 is Completed under D122. P3-T011 and P3-T012 are Completed under D126. P3-T013 and P3-T014 are Completed under D128. P3-T015, P3-T016 and P3-T017 are Completed under D131. P3-T018 and P3-T019 are Completed under D134. P3-T020 and P3-T021 are Completed under D136. P3-T021A is Completed under D139. P4 is Completed under D196 within the revised restricted Development scope. P5–P33 remain Planned. See the [local toolchain inspection](LOCAL_DEVELOPMENT_TOOLCHAIN.md). Proposed tool versions and physical placement need compatibility proof during separately authorized work.

## Design and code quality

D156 requires application-owned contracts at provider boundaries. Keep SDKs, external data shapes and runtime configuration in the relevant integration. Prefer portable PostgreSQL structures in Prisma and document required provider or extension dependencies. Implement only the provider authorized for the current task and avoid speculative alternatives. Plan separately approved integrity, restore and reconciliation tests where applicable. [Provider independence architecture](PROVIDER_INDEPENDENCE_ARCHITECTURE.md).

Use TypeScript strict mode, Kotlin null safety and runtime validation at process boundaries. Treat external inputs as untrusted. Keep names explicit, responsibilities small, dependencies visible and interfaces purposeful. Use dependency injection where it clarifies lifetime, substitutes an external dependency or makes testing practical. Reuse cohesive code with a real shared responsibility. Prefer consistent formatting, actionable documentation, safe defaults and testable behavior. Remove dead code and commented-out implementations. Avoid god classes, monolithic files, high function complexity, needless dependencies and abstractions, premature optimization and unexplained literals. Placeholders must be identified and remain outside completed acceptance criteria. Treat approximately 300–500 lines in handwritten files as a review prompt. Cohesive code and generated files may exceed it. Split by responsibility when that improves review or testing.

## Authoritative rules and configuration

Use typed, validated configuration at startup and on operational publication. D088 governs precedence: protected application rules, environment availability, then Founder Center operational configuration. Every required gate must permit the operation, including owner, market, provider, member eligibility and authorization where applicable. Missing, invalid or unverifiable security configuration fails closed. Readiness reports expose only safe status. Public clients see derived capability or presentation data. Server authorities enforce policy on every applicable write, read, job and event dispatch.

| Domain | Authority and permitted variation |
|---|---|
| Membership entitlements and usage | Membership owns the effective entitlement and quota counters. Enforce approved tier prices, windows and protected allowances server-side. Only approved operational limits may vary. |
| Authentication and session limits | Authentication owns member methods, confirmations and issuance rules. Administrative Access owns D087 staff lifetimes and revocation. Environment availability can restrict and cannot relax protected requirements. |
| Verification and moderation | Verification and Moderation own eligibility and authority ceilings independently of functional packages. Case policy versions and staff scope are checked server-side. |
| Discovery and matching | Discovery owns reciprocal eligibility and P7 ranking. Matching owns pair consistency and future P16 scoring interfaces. Operational weights require a reviewed policy range. |
| Events | Dating Programs and Hot Match own authoritative event rules and transitions. Scoped settings may adjust approved operational values such as capacity. |
| Market and feature activation | Markets and Configuration own effective state, readiness evidence and versioned publication. Environment disable wins. Protected rights routes remain separately accessible as approved. |

## Tooling evaluation and local checks

Source review 2026-11-29. The version lines below are candidate references. Select exact stable supported versions, licenses and lock strategy only after demonstrated compatibility in separately authorized work. Prerelease dependencies require explicit approval. No installation or execution of application tooling occurred in P2.19.

| Tool | Candidate and validation |
|---|---|
| ESLint | Current 10.x line and flat configuration. Use the ESLint CLI for Next.js 16. Verify Node 24 LTS, TypeScript parser/plugins and Next.js config together. Keep an alternative supported major subject to the same proof. [Version support](https://eslint.org/version-support/) · [Next.js ESLint](https://nextjs.org/docs/app/api-reference/config/eslint) |
| Prettier | Stable 3.x line. Verify TypeScript, JSON, Markdown and agreed generated-file exclusions. Use a single checked-in format policy for the applicable workspace. [Upstream releases](https://prettier.io/blog/) |
| TypeScript | Strict compilation against the selected supported compiler and pinned Node version. Check the API, public site, staff app, and shared packages independently. Validate project references and server/browser exports. [Compiler options](https://www.typescriptlang.org/tsconfig/#strict) |
| ktlint | Stable 1.x candidate, with 1.8.0 in release history. Verify Kotlin syntax support, rules and reproducible integration with the selected Gradle wrapper. [Releases](https://github.com/ktlint/ktlint/releases) |
| Android Lint and ktlint; Detekt deferred | D101 approves Android Lint and ktlint as the temporary alternative subject to successful integration validation. Detekt remains deferred until a stable compatibility intersection is demonstrated. Keep exact pins and prerelease selections gated. [Local Development Toolchain](LOCAL_DEVELOPMENT_TOOLCHAIN.md) · [Detekt compatibility matrix](https://detekt.dev/docs/introduction/compatibility/) |
| Gradle version catalog and locking | Use the selected wrapper and an Android-owned catalog for declared inputs. Validate Gradle dependency locking and reproducibility across variant configurations. Use resolved Gradle lockfiles in addition to the version catalog. [Catalogs](https://docs.gradle.org/current/userguide/version_catalogs.html) · [Locking](https://docs.gradle.org/current/userguide/dependency_locking.html) |
| Node workspaces and lockfile | P3-T002 establishes npm workspaces for apps/api, apps/founder, apps/website and packages/* with one root lockfile. Reproducible npm ci and private-manifest checks were validated for the current root tooling. Android uses its own Gradle tooling. [npm workspaces](https://docs.npmjs.com/cli/using-npm/workspaces/) |
| Prisma validation | Use the same Prisma major, config and schema for generation, validation and migration checks. Prove project path resolution on supported local operating systems and spatial SQL against the selected database. [Prisma config](https://docs.prisma.io/docs/orm/reference/prisma-config-reference) |
| OpenAPI validation | Redocly CLI 2.x is a candidate. Its Node floor is 22.12. Verify lint, bundling and generated-client compatibility under Node 24 with the chosen OpenAPI version, initially proposed 3.1. [Redocly CLI](https://redocly.com/docs/cli) |
| Dependency and secret scanning | Evaluate OSV-Scanner v2 for supported resolved artifacts, including npm/Gradle evidence where supported. Track dependency coverage gaps separately. Evaluate current Gitleaks 8.x on the staged diff and tracked paths, with restricted output and reviewed exceptions. [OSV coverage](https://google.github.io/osv-scanner/supported-languages-and-lockfiles/) · [Gitleaks releases](https://github.com/gitleaks/gitleaks/releases) |
| Automated testing | Preserve Jest/Fastify injection and PostgreSQL integration, JUnit/Compose UI tests, Vitest/Playwright and conditional k6 in the [technical acceptance specification](TECHNICAL_ACCEPTANCE_SPECIFICATION.md). Prove compatibility using authorized synthetic tests. |

| Surface | Required local quality evidence when applicable |
|---|---|
| Android | Reproducible build, formatting/static checks, Kotlin compilation, unit tests, relevant emulator/physical verification, locales, accessibility and theme states. |
| API and shared packages | Format/lint, strict types, architecture-boundary checks, unit and API tests, reviewed OpenAPI changes, jobs/realtime error tests. |
| Database | Prisma validation, migration clean/upgrade/recovery dry runs, synthetic integration, permission and contention tests, no drift. |
| Public website | Format/lint, types/build, safe public routes, locale/accessibility, server/client bundle separation and manual browser verification. |
| Founder Center | Independent lint/types/build, negative authorization and private-route checks, session expiry/revocation and browser-origin acceptance where applicable. |
| All affected paths | Relevant regression/manual tests, dependency/security and secret scans, changed documentation and [independent review](CODE_REVIEW_CHECKLIST.md). Record commands, versions, results and test scope. |

GitHub remains the source control and documentation repository. Required checks run locally. Automated remote checks may supplement local evidence under separately approved workflow changes.

D097 requires production-quality functionality in each authorized task. Use actual authorized integrations in manual acceptance with non-sensitive content. Use mocks for applicable isolated unit tests, failure cases, unavailable providers or gated operations. Do not replace working required interfaces with simulated success. D098 adds authoritative environment and staff-managed capacity validation to account creation. [Registration capacity specification](REGISTRATION_CAPACITY_SPECIFICATION.md).

P3-T002 selected `@eslint/js` 10.0.1, `eslint` 10.16.0, `prettier` 3.10.1, `typescript` 6.0.3 and `typescript-eslint` 8.74.0 for local workspace tooling. Shared compiler rules require strict typing without prescribing an application runtime or module resolver. Root formatting excludes Markdown history, generated output and the lockfile. P3-T003 adds real configuration-package typecheck and test commands. App test/build/type-check evidence remains deferred. [P3-T002](Tasks/Completed/P3-T002.md).

P3-T003 pins Zod 4.6.7 as the configuration workspace’s sole runtime dependency. Explicit client-safe projection, redacted errors, conditional server credentials and validated bounds implement D088 boundaries without implementing consumers or provider activation. [environment configuration specification](ENVIRONMENT_CONFIGURATION_SPECIFICATION.md#p3-t003-implemented-contract). D106 and D118 allow closing accepted work and starting the next explicitly authorized task or group in one prompt. Record, validate, commit and push closure, then verify zero active tasks before registration. Stop if closure or a prerequisite fails. Acceptance never authorizes later work.

## Permanent credential handling

D109 applies to all phases. The owner performs external provider authentication manually. Codex must never inspect, retrieve, capture, print or expose credential-bearing browser authentication redirects, authentication URL fragments, OAuth access or refresh tokens, browser session cookies, credential-bearing browser storage, passwords, database credentials or provider secret keys. Authorized integrations may read application credentials programmatically from approved environment configuration. Never display or record the values. Use redacted validation and non-sensitive provider evidence.

The P3-T006 API uses the root compiler and quality tools, a private workspace, and the Node test runner with NestJS testing utilities. Test fixtures stay out of the production module graph. [Backend foundation evidence](BACKEND_FOUNDATION_SETUP.md).

## Risk-based implementation groups

D118 permits one owner-authorized group of closely related low-risk tasks. Identify the changes and verification for each task. Start dependent work only after the prerequisite passes its applicable validation. Preserve individual reviews and owner acceptances. Apply the separate high-risk and deployment gates in the [task workflow](Tasks/TASK_WORKFLOW.md#risk-based-grouping).

P3-T008 and P3-T009 verify centralized safe HTTP errors, response/log correlation and level-filtered structured lifecycle events through the existing Nest and Fastify stack. [Error handling](BACKEND_ERROR_HANDLING.md) · [Logging](BACKEND_STRUCTURED_LOGGING.md).

P3-T013 establishes command-line Android Lint and pinned ktlint checks in the single Gradle project. Local validation uses the existing JBR 21 and SDK 36. [Android foundation commands](ANDROID_FOUNDATION_SETUP.md).

Use the [Android design system](ANDROID_DESIGN_SYSTEM.md) for new Compose surfaces. Keep shared components semantic, preserve system font scaling and verify at least 48dp interactive targets.

Use isolated fixtures for Android networking regressions and treat host-side hosted smoke results as separate from device evidence. Don’t display server messages. See the [Android error contract](ANDROID_ERROR_HANDLING.md).
