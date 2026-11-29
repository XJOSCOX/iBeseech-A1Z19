# Client Platform Strategy

D055 and D058 sequence native Android from P3 through P28. P3 delivers an installable shell and P4 delivers functional Android authentication. P20 integrates prior work, and P28 launches after readiness and approval. P21 iOS follows P28, and P22 member web follows mobile development. Public site preparation may run alongside authorized development. [Phase Dependency Matrix](PHASE_DEPENDENCY_MATRIX.md) · [Development Milestones](DEVELOPMENT_MILESTONES.md).

D043 sets development priority and one shared backend. Technologies below are proposals for P2. Independent Android launch means iOS and member web completion are outside its dependency chain. The public website and separate Founder Center are in launch scope.

## P0.7.1 — Application ecosystem

Establish one shared backend supporting independent client applications.

Development priority:

1. Native Android application.
2. Founder Center and staff administration alongside backend development.
3. Public website alongside development.
4. Native iOS application after Android.
5. Member web dating application later.

Android must be capable of launching independently without waiting for iOS or member web dating.

Proposed technologies, subject to P2 architecture approval:

- Android: Kotlin and Jetpack Compose.
- iOS: Swift and SwiftUI.
- Public website: Next.js and TypeScript.
- Founder Center: Next.js and TypeScript.
- Member web: Next.js and TypeScript.

Maintain shared backend services, authentication, authorization, membership entitlements, verification and business rules.
