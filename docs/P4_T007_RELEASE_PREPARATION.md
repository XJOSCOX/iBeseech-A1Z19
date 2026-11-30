# P4-T007 — Release Prerequisites and Verification Plan

D186 and D187 govern the functional Development candidate. The [execution plan](P4_T007_SUPABASE_EXECUTION_PLAN.md) records the separate provider and application boundaries and the remaining managed evidence.

## Runtime and abuse controls

The proposed runtime keeps the shared typed configuration and provider-independent password adapter, PostgreSQL admission and reconciliation, restricted eligibility routing, opaque application sessions and encrypted provider custody. Production rejects password access. Development must establish the approved provider trust and authoritative app state, valid custody and binding keys, and verified attribution and abuse controls before opening the appropriate route. Registration additionally requires approved current policy evidence, enabled admission and valid capacity. Existing eligible sign-in is independent of registration capacity. Invalid or unavailable dependencies close the affected capability, and D172 derives button visibility from that effective state.

Render documents Cloudflare and its load balancers in public ingress. Confirm with Render which route overwrites the proposed client header and which peer or ingress boundary can vouch for it across the custom hostname, fallback hostname and any authorized direct or private path. A later approved diagnostic on a controlled deployment should compare the effective attribution from known Wi-Fi and cellular clients, verify hostile caller-provided or ambiguous forwarding fields cannot change the attribution, and record redacted outcomes without retaining raw IP addresses or logging headers. Reject untrusted, ambiguous or unparseable attribution before a hosted auth operation. Local fixtures use loopback transport and synthetic forwarding data. Verify the single-instance assumption and protect against replica or restart resets before activation. [Render ingress guidance](https://render.com/articles/host-pocketbase-on-render)

The table records candidate application budgets for owner review. The final column preserves the T006 process route bounds per ten seconds, shown as requests/concurrent operations. Existing HTTP and database protections remain. Identifier budgets use purpose-bound keyed digests of normalized email before authentication and resolved account IDs afterward. Never disclose account existence via throttling. Bound limiter state and use atomic reservations so rejected attempts do not allocate capacity. Process limits alone cannot enforce persistent per-account or replica-wide budgets. Restrict this deployment to one process and verify edge controls and restart behavior before activation. Distributed rate enforcement is required before scaling. No new external limiter is approved.

| Operation | Proposed requests per minute per trusted client | Proposed per email or resolved account per minute | Existing process maximum per 10 s |
|---|---:|---:|---:|
| Email entry | 12 | 6 | 20/4 |
| Password grant | 5 | 5 | 8/2 |
| Registration submission and resulting reservation | 2 | 2 | 10/2 |
| Legal discovery | 12 | Not authenticated | 30/4 |
| Session restore | 12 | 8 | 30/4 |
| Session status | 30 | 20 | 30/4 |
| Refresh | 12 | 8 | 20/4 |
| Current-session sign-out | 12 | 10 | 15/4 |
| Account-wide revocation | 6 | 3 | 6/2 |

Before approval, verify legitimate restore/retry behavior and preserve access to security-sensitive sign-out and revocation. Document policy under shared IPs and constrained replica budgets. Establish provider-edge limits separately.

## Private configuration and key custody

| Inputs | Authority and validation |
|---|---|
| `AUTH_TRUSTED_PROXY_CIDRS` | Comma-separated verified dedicated immediate Render peer CIDRs. Confirm header overwrite and no reachable path that permits caller-controlled attribution. |
| `AUTH_TRUSTED_INGRESS` | Optional `render-free-edge` alternative for the verified public-only Development service. Do not combine with proxy CIDRs. [Managed ingress verification](P4_T007_FINAL_HOSTED_VERIFICATION.md#render-trusted-ingress-verification) |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` | Existing dedicated Development project API origin and matching project keys. Grant the provisioning secret only to the authorized server. Keep all values out of evidence. |
| `AUTH_SUPABASE_ISSUER`, `AUTH_SUPABASE_AUDIENCE`, `AUTH_SUPABASE_SIGNING_ALGORITHMS`, `AUTH_SUPABASE_ENVIRONMENT_CLAIM` | Exact matching Auth issuer and audience, current approved asymmetric algorithm allowlist, and reviewed signed top-level claim. Match the trusted environment to `development`. Verify the actual contract separately before applying. |
| `AUTH_SESSION_KEY_VERSION`, `AUTH_SESSION_DIGEST_KEY`, `AUTH_SESSION_CUSTODY_KEY`, `AUTH_REGISTRATION_BINDING_KEY` | Unique active version and three independent 32-byte keys per environment. Digest, encrypted provider custody and registration binding have distinct purposes. |
| `AUTH_SESSION_PREVIOUS_KEYS` | Optional private versioned keyring for approved session rotation only. Use up to three prior records with the exact fields `version`, `digestKey` and `custodyKey`. |

After key provisioning is explicitly approved, generate each key independently using Windows' OS-backed CSPRNG through .NET `RandomNumberGenerator.GetBytes` with a 32-byte buffer. In an approved private secret-management session, convert with `[Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+','-').Replace('/','_')` and send the resulting 43 characters directly to the vault's secure input or write API without output. Use three separate CSPRNG calls and separate vault entries for Development. Validate length and uniqueness privately, then clear transient buffers and end the generation session. Use a unique non-secret version label. An approved operator transfers the three values directly from approved private custody to the designated Render secret fields after authorization. The three Development v1 values have since been generated locally. Reuse them for the approved Development transfer. [Exact parser and rotation inventory](P4_T006_DISABLED_RELEASE_CANDIDATE.md#runtime-inputs-and-key-custody)

The disabled deployment retains all current settings. Only the future separately authorized Development activation uses `LIMIT_USER=2`, `PUBLIC_REGISTRATION_ALLOWED=true`, `AUTH_EMAIL_AVAILABLE=true` and `AUTH_PASSWORD_SIGNIN_AVAILABLE=true`. OTP, Google, Facebook, phone authentication and phone confirmation remain false. There are no separate button display settings. Preserve the exact-SHA guard, current service and domain, Auto-Deploy Off, runtime database role, verified application-to-pooler TLS and existing schema.

## Legal inventory requiring owner approval

D188 supplies the scoped owner approval for the exact English Development documents listed below. Non-English registration and Production publication remain outside this approval. [Scoped approval and execution evidence](P4_T007_DEVELOPMENT_LEGAL_AND_ADMISSION_EVIDENCE.md)

The three authoritative files are English drafts at version `0.1`. Hashes below are exact file-byte SHA-256 values verified locally. Owner and applicable qualified legal and linguistic review must approve content, scope and presentation before any restricted Development use. Production readiness remains separate.

| Exact document ID and language | Draft version | SHA-256 | Required receipt and proposed database pointer key |
|---|---|---|---|
| `terms-of-service`, `en` | `0.1` | `b496321c5e28640c3e46d8a3b90289c0a7fae395b5996ce1d4032db2020df547` | `ACCEPTANCE`, `terms-of-service/en` |
| `privacy-policy`, `en` | `0.1` | `fc32bb2a4f162a51e9b317982268f6e69724df20b254bebc9c0e660ab36517d7` | `ACKNOWLEDGMENT`, `privacy-policy/en` |
| `cookie-policy`, `en` | `0.1` | `ce76ae6911041c5a0e3e5b03ce4c504717e44e233ce7d60d9e69f6ae0f4ad194` | `ACKNOWLEDGMENT`, `cookie-policy/en` |

Each approved immutable record needs a `legal_policy_references.id` UUID and matching `policy_key`, approved version, language, digest and receipt kind. The operator must explicitly publish the exact language's `required_legal_policies.reference_id` pointer under separate authority. Do not reuse a draft status or fabricate a reference ID. Android can display the bundled drafts informationally. Registration requires an approved content source with bytes matching the discovered release metadata and exact selected language. Non-English registration remains blocked until approved matching content exists or a different policy is expressly approved. The explicit Development Gradle digest property packages approved bytes only after separate approval. The existing DB reference and APK checks still apply. [Draft sources and hashes](LEGAL_DOCUMENT_INTEGRATION.md) · [Discovery and receipt binding](P4_LEGAL_DISCOVERY_AND_ELIGIBILITY.md#legal-discovery-and-registration)

## Proposed separately authorized bootstrap

1. Pin the verified Development target, three existing migration revisions, approved legal inputs and rollback procedure. Using the dedicated migration operator and verified session pooler TLS, run read-only preflight for expected ownership, forced RLS, grants and effective role. Record a schema-scoped recoverable backup, check that no admission row or unexpected accounts, provider associations, policy records, pointers, reservations, receipts or sessions exist, and stop on unexpected state. Runtime role remains unable to initialize the policy.
2. After approval of the exact legal references and scope of the bootstrap write, use one transaction and lock the policy and related state against concurrent writes. Recheck the preconditions. Insert the one `ibeseech.admission_policy` row with `id=true`, `environment='development'`, `enabled=false`, `password_enabled=false`, `operational_maximum=10000`, and `required_policy_keys` equal to the verified approved policy keys. Confirm matching immutable references and language pointers through individually authorized policy publication. Recount affected rows and verify the expected invariants before committing. Roll back on deviation. Rerun only as a read-only exact-state comparison if the row already exists.
3. Independently verify the one disabled policy row and its environment, ceiling and keys, zero unexpected accounts or related rows, and lack of changes outside the authorized schema. With `LIMIT_USER=2`, effective future capacity is two and a zero value pauses admission. Capacity alone does not prevent sign-in for existing eligible accounts. Preserve atomic admission and reservations, conservative counting, idempotency and reconciliation. Retain a separately reviewed recovery procedure if a later approved write fails. No bootstrap or legal references were executed.

## Checkpoints and local evidence required

| Checkpoint | Evidence or action |
|---|---|
| A. Provider trust and enforcement | Owner inspection complete. Direct provider password issuance is allowed under D187. Require managed provider behavior, protected-data isolation, ingress and risk acceptance. |
| B. Runtime implementation and local validation | Review the locally validated hook and complete the candidate after resolving the provider and ingress architecture. Use mocked transport and disposable PostgreSQL to prove disabled startup, fail-closed configuration, Production prohibition, token and wrong-environment denial, rate and attribution logic, atomic admission with simultaneous requests, exact legal receipts, uncertain provisioning and reconciliation, encrypted custody, restore, refresh, revocation and eligibility. Run backend and Android compatibility regressions locally. Use controlled clocks for 15-minute access, 30-day inactivity and 90-day maximum. |
| C. Legal approval | Owner approves exact policy bytes and receipt types, authorizes publication separately and resolves Android content delivery if needed. |
| D. Secrets and admission | Provision the reviewed private inputs and execute the separately authorized disabled bootstrap with legal references. Owner handles provider and Render dashboard inputs under their own approval. |
| E. Exact disabled deployment | Approve and manually deploy reviewed SHA with auth and registration disabled. Verify startup, public disabled availability and rollback readiness. The rollback is `db83d02835e4fc000638c6266355962ab177e7d1`. Earlier P3 SHA `bcaa8caad1a2a4de5d8a200d3cac737b25bc1ed2` is historical. Any rollback requires scoped authority. Preserve database state. |
| F. Provider configuration and activation | Separately authorize each provider setting change and bounded provider verification. Prove enforcement before enabling the application. Use distinct exact activation approval, window and evidence. Stop on unintended token, mail or identity effects. |
| G. Physical-phone lifecycle | After activation approval, verify Continue with email appears automatically, common email entry, password creation and confirmation, exact receipts and neutral registration with no session. Verify independent application account and provider association, sign-in to restricted onboarding, process-death recovery, refresh rotation, current and account-wide sign-out and immediate application revocation. Test capacity full and registration closed with existing eligible sign-in still available. Preserve all test and reconciliation limits. |
| H. Review and acceptance | Independent scoped evidence review and explicit owner acceptance. Keep T008 unregistered. |
