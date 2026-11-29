# Android Coding Standards

Use Kotlin, Compose, Material 3, MVVM and unidirectional state flow. Organize by feature, with shared core design system, network, database, security, realtime lifecycle, navigation, localization and small genuine utilities. Let cohesive features use packages until independent module ownership or build boundaries justify a Gradle module.

| Responsibility | Standard |
|---|---|
| Screen | Compose renders immutable screen state and dispatches typed user actions. Side effects use lifecycle-safe effects and defined event ownership. No domain decisions, direct API calls or database access. |
| Reusable component | Small stateless component with explicit inputs, callbacks, semantic tokens, accessibility and preview fixtures. Feature-specific UI stays with its owner. |
| ViewModel | Converts input into typed actions, calls use cases or appropriate repository interfaces, and reduces results into read-only StateFlow. Separate durable state from transient navigation or notices. |
| State and events | Typed loading, content, empty, offline and safe error states. Avoid lost or duplicated actions across rotation, recreation and reconnect. Cancellation must propagate correctly. |
| Use case and repository interface | Domain use cases own nontrivial orchestration. Repository interfaces expose domain models and domain failures. A simple read can use an existing interface without a pass-through use-case class. |
| Repository implementation | Coordinates local and remote sources and explicitly controls cache freshness, retry safety and authorization invalidation. DTOs do not escape networking or persistence boundaries unconverted. |
| DTOs, mappers and sources | Keep API DTOs separate from Room entities and domain models. Use small explicit mappers. Sources own transport contracts, queries and provider-specific errors. |

Use scope-aware coroutine dispatch and lifecycle cancellation. Preserve secure credential storage and prevent protected cache from resurfacing after revocation or account changes. Preview all three theme modes and exercise locale, accessibility, offline and sanitized error states. Screen strings use resource keys, including quantity, content description and error text. Keep the five approved tabs. [Android architecture](ANDROID_ARCHITECTURE.md) · [Design tokens](DESIGN_TOKEN_SPECIFICATION.md) · [Errors](ERROR_HANDLING_SPECIFICATION.md).

Use typed routes in the scoped Android graph and keep Development-only screens and resources in the Development source set. [Android navigation](ANDROID_NAVIGATION.md).
