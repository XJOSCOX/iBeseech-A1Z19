# P4 Legal Discovery and Eligibility Routing

[D177 and D178](DECISION_REGISTER.md) add [P4-T004A](Tasks/Completed/P4-T004A.md) before hosted migration review. These contracts are mounted only in the existing isolated authentication composition. Hosted deployment and activation remain separately gated.

## Legal discovery and registration

`GET /auth/legal-requirements` takes one supported interface language in `Accept-Language`. The response is `{language, policies}`. Each required policy exposes only `policyId`, `referenceId`, `version`, `language`, `digest`, `kind` and `required`. The environment, registration configuration and current approved pointers govern discovery. It returns a complete exact-language set or a standardized error with request correlation and no-store. T004A authorizes no fallback policy. English remains the interface fallback for an unsupported device language and remains available in the informational viewer, independent of the binding requirement for exact-language receipt evidence.

The database treats a current pointer written by the authorized migration or policy operator as the publication boundary. An immutable reference that lacks a current pointer has no publication authority. No policy pointer, reference, receipt, document content or activation value was seeded by the migration. The existing English drafts are informational. Android additionally requires an approved document source and exact policy ID, language, version and SHA-256 before showing the document for acceptance. A missing document or difference leaves submission disabled and retains access to informational legal material. A synthetic approved fixture exercises this boundary. Production-quality delivery of updated approved document bytes should use separately designed authenticated provenance and content addressing, and verify integrity against public metadata before presenting a receipt control. No hosting, publication or remote download system is added here.

Android reuses the existing reader and requires distinct controls for applicable Terms acceptance, Privacy acknowledgment and Cookie acknowledgment. Acknowledgment gives no optional consent. Welcome remains an installation preference. The password form validates the accepted Unicode and byte rules and submits the same in-memory operation ID when retrying an unchanged intent. No password is persisted. The existing backend reserves capacity and revalidates exact references, digest and kind again in the final admission transaction. It creates immutable receipts with database timestamps after verified admission. If a pointer changes mid-flight, final admission fails and reconciliation is recorded. HTTP 202 stays neutral and Android never creates a session from the receipt.

## Routing and restricted authority

`GET /auth/session` and `POST /auth/session/restore` return only the authenticated session's existing identifiers, expiration, and routing value. A valid opaque bearer is required and account selectors are rejected. The authoritative lookup checks the immutable issuer and subject, configured environment, current restrictions, lifecycle, exact current receipts and onboarding. The client routes to placeholders and retains sign-out. The registration receipt, dashboard preview and UI buttons confer no member access.

| Routing value | Backend condition | Android behavior |
|---|---|---|
| `legal_required` | Linked active account lacks a receipt for a current required policy. | Show the legal requirement placeholder. Existing-account receipt renewal needs a separate authorized flow. |
| `onboarding_required` | Linked active account has current receipts and onboarding remains incomplete. | Show the onboarding placeholder. |
| `ineligible` | Linked active account has completed onboarding but its eligibility flag remains false. | Show a generic restricted destination. |
| `member_eligible` | Linked active account meets the existing receipt, onboarding, eligibility and restriction checks. | Show the member-eligible placeholder. No member features are implemented here. |
| Neutral authentication denial | Invalid session, unlinked identity, authorization configuration unavailable, or admitted account with a disabled lifecycle or active restriction. | Return to Login. No other account status or enforcement reason is exposed. |

The durable session lifecycle still enforces D166 and requires provider proof. Linked active accounts can receive or restore a routing-only session. Member-only backend checks still independently require current member eligibility. A token never makes an account eligible by itself. Admission is still required to bind a session to an application account. An unadmitted provider identity receives no token. The schema has no approved verification-specific state, so the API cannot distinguish verification required from other insufficient eligibility. Dedicated pre-admission custody or verification-specific authorization would require separately approved lifecycle and data rules. Active enforcement restrictions continue to deny sign-in, status and refresh. Current and account-wide revocation remain available to the extent authorized by the original session lifecycle, with protected rights left to their applicable future workflows.

[Android integration](P4_ANDROID_AUTHENTICATION.md) · [Migration handoff](P4_T005_MIGRATION_HANDOFF.md) · [Activation gates](P4_ACTIVATION_GATES.md).

## Android Lint disposition

The accepted P3 baseline recorded 16 warnings. T004 recorded 22 warnings and two hints. The final T004A report contains 22 warnings, zero hints and zero errors. The 16 baseline warnings still cover target/SDK and dependency version advisories and the accepted 288 dp API 31+ splash vector. No dependency baseline, splash asset or lint suppression changed.

| Identifier | Source location | Severity and cause | Implication and disposition |
|---|---|---|---|
| UnusedResources | `app/src/development/res/values/entry.xml:19` | Warning. Facebook label has no active caller since T004 removed preview-only buttons. | No functional or authorization defect. Retain for the separately approved provider flow. |
| UnusedResources | `app/src/development/res/values/entry.xml:20` | Warning. Google label has no active caller for the same reason. | Retain for separately approved Google integration. |
| UnusedResources | `app/src/development/res/values/entry.xml:21` | Warning. Phone label has no active caller for the same reason. | Retain for future authorized phone work. |
| UnusedResources | `app/src/development/res/drawable-nodpi/entry_facebook.png` | Warning. Facebook artwork has no active caller. | Retain the asset and current hidden method. |
| UnusedResources | `app/src/development/res/drawable-nodpi/entry_google.png` | Warning. Google artwork has no active caller. | Retain the asset and current hidden method. |
| UnusedResources | `app/src/development/res/drawable/entry_phone.xml:1` | Warning. Phone artwork has no active caller. | Retain the asset and current hidden method. |
| AutoboxingStateCreation | `EntryAuthentication.kt`, `restoreAttempt` | Hint in T004. Generic state boxes the retry counter. | Local performance only. Use `mutableIntStateOf` and verify the hint is gone. |
| AutoboxingStateCreation | `EntryAuthentication.kt`, `reload` | Hint in T004. Generic state boxes the availability refresh counter. | Local performance only. Use `mutableIntStateOf` and verify the hint is gone. |
| AutoboxingStateCreation | `EntryAuthentication.kt`, `legalAttempt` | Hint in the initial T004A build. Generic state boxes the legal discovery refresh counter. | Local performance only. Use `mutableIntStateOf` and verify the hint is gone. |

[Accepted P3 splash warning](P3_FINAL_FOUNDATION_ACCEPTANCE.md#additional-android-lint-warning).

D187 prepares configuration-driven Development policy packaging. Explicitly supplying the three owner-approved digests to the Development Gradle build allows it to label exactly matching assets as approved. Default builds remain informational. Android still validates exact policy version, language, digest and the current server reference. [Development legal execution plan](P4_T007_SUPABASE_EXECUTION_PLAN.md#ordered-owner-actions-and-checkpoints)
