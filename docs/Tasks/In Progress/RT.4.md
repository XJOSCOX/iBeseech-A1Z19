# RT.4 Live Discovery Integration

Status: **In Progress for independent release review and hosted acceptance** under D351–D359. RT.3 and RT-LOC are accepted. RT.4 is the sole active task.

[Original implementation evidence](../../audits/RT_4/REPORT.md) · [D092 corrections and evidence](../../audits/RT_4/REVIEW_FOLLOWUP.md) · [Hosted release preflight](../../audits/RT_4/HOSTED_RELEASE.md) · [RT.1 architecture](../../RT_1_ARCHITECTURE.md) · [Release gates](../../RT_1_CAPACITY_AND_RELEASE.md#release-sequence-and-acceptance)

The local Build 18 candidate connects committed eligible changes to generic Discovery scope invalidation. Android rechecks authoritative REST results on the existing connection without requesting location or resetting eligible traversal.

The report separates PostgreSQL, WebSocket/REST and Android rendering evidence. The targeted two-process gateway, concurrent policy, recipient and selected-slot deadline checks passed locally. D352 retires the isolated owner workflow. Continuous commit-to-render measurement moves to the normal Android Development client on the hosted service after authorized deployment and activation. D353 records conditional D092 database-release readiness acceptance and authorizes migrations 60–62 subject to verified drain, restore and integrity checks. D354 records D092 acceptance of the database execution evidence and authorizes the disabled Build 18 deployment. Real-time activation, integrated results and final owner acceptance remain open. D353 applied and verified all 62 migrations, then resumed exact Build 17 on both origins. The owner confirmed Discover and location still worked in the normal app after the Build 17 resume. [Execution evidence](../../audits/RT_4/HOSTED_EXECUTION.json) RT.5, R3 and P8.3 require separate authorization.

Exact Build 18 is live on both origins with real-time disabled. The owner verified Discover, Search, protected media and saved location in the normal Android Development app. Signed Founder Location, Discovery and Market policy reads passed. [Disabled deployment](../../audits/RT_4/HOSTED_BUILD18_DISABLED.json)

D355 activated the flag on exact Build 18 and then rolled back to disabled mode under the approved procedure. The current shared-authentication configuration does not supply the client-address resolver required by the gateway. The hosted real-time stimulus, recipient, session and latency cases remain open pending a reviewed correction and separate retry authority. [Activation and recovery](../../audits/RT_4/HOSTED_ACTIVATION.md)

## RT4-07 Hosted WebSocket Admission Compatibility

D356 records D092 confirmation of the hosted failure and accepts the Build 18 rollback evidence. The Build 19 candidate derives admission mode from the existing protected authentication configuration. An additive protected routine applies shared Development account bounds across workers. The first 62 migration artifacts are preserved. D357 accepts Build 19 source and validation evidence for Development and separately accepts and authorizes only migration 63. Build 19 deployment, later real-time activation and integrated Android acceptance remain separate checkpoints. [Corrective evidence and next release runbook](../../audits/RT_4/HOSTED_ADMISSION.md)

D357 migration 63 execution verified all 63 applied checksums and the protected function boundary on exact Build 18 with real-time disabled. [Hosted migration evidence](../../audits/RT_4/HOSTED_MIGRATION63.md)

D358 accepts the hosted migration 63 evidence and authorizes the exact Build 19 deployment with real-time disabled. Both origins serve the approved revision with all 63 migrations, verified data preservation, Android REST compatibility and signed Founder Location, Discovery and Market reads. Activation was gated separately under D359. [Build 19 deployment evidence](../../audits/RT_4/HOSTED_BUILD19_DISABLED.md)

D359 records D092 acceptance of the completed disabled-mode deployment evidence at `1f30d0db845d207dc9404e0b9dd9ff8fa9b29c52` and authorizes corrected activation. Both origins serve exact Build 19 with real-time enabled and reject unauthorized upgrades. The normal Android Development client established an authorized Discovery subscription on the canonical origin after reopening. The full hosted Android scenarios, latency measurements and independent activation review remain open. [Activation evidence](../../audits/RT_4/HOSTED_BUILD19_ACTIVATION.md)

The owner reported automatic removal and reappearance during the initial two-account hosted run, without manual Refresh. The approximate 5–10-second observation is functional evidence. This follow-up keeps the 1–3 second timing target, the remaining hosted security and Android cases, and independent review open. [Hosted follow-up and measured boundaries](../../audits/RT_4/HOSTED_ACCEPTANCE_FOLLOWUP.md)

D361 records partial D092 acceptance at d32f857e164cb86fd5cd1693aa4623e825913bfb. Hosted functional evidence is retained without converting owner estimates to measured latency. The remaining timing, privacy, security and integration cases stay open. [D361 diagnostics](../../audits/RT_4/HOSTED_TIMING_D361.md)

D363 records D092 partial acceptance of the D361 evidence at e7158b9062d8ed9941fdf444512ffa07ab04dd7e. RT.4 remains In Progress, with open criteria, owner actions and direct hosted measurements consolidated into the final campaign. The existing activation, security, database and Android evidence remains linked from that matrix. [Campaign and matrix](../../audits/RT_4/FINAL_HOSTED_CAMPAIGN.md)

D364 pauses repeated hosted Discovery timing for the startup and responsiveness audit. RT.4 remains In Progress and every open criterion stays in the campaign matrix. [Startup audit](../../audits/UXP_STARTUP_AUDIT.md)

D365 records diagnostic acceptance of D364 and authorizes targeted Android startup work under D360. The timing pause and outstanding RT.4 acceptance criteria remain in place.

D366 submits the [startup architecture proposal](../../audits/UXP_STARTUP_ARCHITECTURE.md) for independent review under D360. RT.4 remains In Progress with its campaign paused. The startup proposal and its separate timing objective do not close or replace hosted RT.4 requirements.

D367 advances the bounded [Build 20 startup candidate](../../audits/UXP_STARTUP_BUILD20.md) for review. RT.4 remains In Progress with its existing campaign pause, correctness gates and hosted Build 19 baseline intact.

D368 records the provisional Build 20 acceptance and targeted readiness evidence. The exact candidate awaits separate hosted deployment authorization. Preserve the active Build 19 settings, all outstanding RT.4 acceptance items and the pause on repetitive timing work. [Runbook](../../audits/RT_4/HOSTED_BUILD20_RUNBOOK.md)

D369 accepts the Build 20 readiness evidence for the exact hosted deployment and records the controlled cutover under the [Build 20 execution evidence](../../audits/RT_4/HOSTED_BUILD20_DEPLOYMENT.md). A physical session startup failure triggered exact Build 19 recovery. The response-lifecycle correction awaits independent review. The Android startup comparison and the open RT.4 campaign remain tracked separately.

D370 accepts the Build 20 failure and recovery evidence and prepares exact Build 21 without a hosted cutover. Retain the separate physical startup, hosted security and authenticated acceptance gates. [Release readiness](../../audits/RT_4/HOSTED_BUILD21_RUNBOOK.md)

D371 records the authorized Build 21 deployment and exact Build 19 recovery. The first Discover profile failed to load during the owner trial. RT.4 and the authenticated Build 21 acceptance gates remain open for independent review. [Deployment and recovery](../../audits/RT_4/HOSTED_BUILD21_DEPLOYMENT.md)

D374 accepts Build 21 recovery evidence and keeps release preparation paused. The [startup dependency investigation](../../audits/RT_4/STARTUP_DEPENDENCY_INVESTIGATION.md) records the controlled failure signatures, limits of hosted attribution and prioritized corrective recommendations for independent review.

### D375 Development-only backend capture

D092 accepts D374 at `76973f5ac3c9bb9a9e6da85f2d9983483b373aa2` and the owner authorizes a reviewed diagnostic candidate under D360. Controlled failure mechanisms remain separate from unattributed hosted incidents. Local Build 22 preserves the context-first and legacy paths. Hosted Build 19 and all 63 migration artifacts are unchanged. Integrated RT.4 acceptance requirements remain open. Build 22 deployment and diagnostic activation are separately gated. [Implementation and findings](../../audits/RT_4/PERFORMANCE_CAPTURE_EVIDENCE.md) · [Capture runbook](../../audits/RT_4/HOSTED_BUILD22_CAPTURE_RUNBOOK.md)

### D376 Build 22 rollout and rollback

D092 accepts D375 at `665a6b85df3032d13c66c249f9e61964d46d6c10`. Deployed exact Build 22 in disabled mode after source and hosted preflight. Authenticated session-restore failure triggered the approved exact Build 19 rollback. Both origins returned ready on Build 19 and all 63 checksums and 47 protected fingerprints matched immediately after rollback. The settled recheck reconciled one ordinary accepted-Current refresh. Signed Founder rollback reads await owner sign-in. Build 22 functional acceptance failed. Diagnostic activation, hosted correctness and outstanding RT.4 acceptance remain gated. [Rollout and recovery](../../audits/RT_4/HOSTED_BUILD22_DEPLOYMENT.md)

### D377 controlled diagnostic redeployment procedure

D092 accepts D376 at `8b25c3af69acc90940ec200ad0d7186d74a22cb4`. D377 replaces the complete functional acceptance prerequisite for a separately authorized bounded diagnostic capture. Preserve exact Build 22, hosted Build 19 and the 63 migrations. Let isolated baseline-pattern 503s provide evidence within the protected window. Persistent failure and any authorization, privacy, data or resource-safety regression require immediate recovery. No runtime work or rollout is authorized here. [Revised runbook](../../audits/RT_4/HOSTED_BUILD22_CAPTURE_RUNBOOK.md) · [Attribution of extra startup requests](../../audits/RT_4/BUILD22_STARTUP_REQUEST_ATTRIBUTION.md)

### D378 one controlled diagnostic window

D092 accepts D377 at `e6a6b6367ba628b7abd1ef96c024a3d270f2b915`. One exact Build 22 diagnostic deployment and exact Build 19 recovery are authorized under the revised runbook. The operator must complete signed Founder rollback reads and verify all start gates before starting the 14-minute clock. Preserve existing security, resources, policies and migration history. [Execution and preflight](../../audits/RT_4/BUILD22_DIAGNOSTIC_EXECUTION.md)

### D379 performance capture and Founder deferral

The owner deferred formal signed Founder rollback acceptance to release acceptance or R3 and directed execution of the single already-authorized Build 22 diagnostic window. Preserve authorization, protected data, resource limits and exact Build 19 recovery. RT.4 remains In Progress. [Sanitized execution evidence](../../audits/RT_4/BUILD22_DIAGNOSTIC_EXECUTION.md)

### D380 targeted lock reliability and startup performance

D092 accepts D378 execution evidence at `568993c6b7718b01ba6893831b2c1b21383cef67`, including two protected `55P03` failures. Local context-first startup omits the redundant intermediate session fence and keeps the initial check and final fence. Real FoundationAdapter and disposable PostgreSQL comparisons verify reduced transaction work, preserved concurrent behavior and unchanged fail-closed lock deadlines. Other historical 503 causes remain unconfirmed. No hosted deployment or SQL implementation was authorized. Formal Founder verification remains deferred. RT.4 remains In Progress and the outstanding hosted acceptance campaign remains open. [Targeted evidence](../../audits/RT_4/SESSION_LOCK_RELIABILITY.md) · [Protected SQL proposal](../../audits/RT_4/SESSION_AUTHORITY_SQL_PROPOSAL.md)

### D381 isolated session authority and Android startup

D092 accepts the D380 runtime correction at `85ef790f5c3c02df0fc6b1379562b380965b0083`. Migration 64 adds read-only WebSocket preflight authority with unchanged atomic gateway and session mutation fences. The Android candidate removes a duplicate credential read. The protected media evaluation retains independent live checks and the current projection until exact parity is proven. The hosted baseline and outstanding campaign remain in place. Founder verification remains deferred. Local candidate and migration await independent review. [Implementation and measurements](../../audits/RT_4/SESSION_OBSERVATION_STARTUP.md)

### D382 startup round trips and Android scheduling

D092 accepts D381 evidence at `99b9524c70be5a9b722ad33cff13ff9cbf82a2ad`, including migration 64 and the custody correction for continued local validation. Isolated full bootstrap retains existing query and media authority and compares four exchanges with two. The Android candidate overlaps the saved preference read with capabilities on cold Discover. The REST observation trial preserved downstream locking. D382 awaits independent review. Hosted Build 19, all 63 applied migrations and outstanding RT.4 acceptance remain in place. Founder verification is deferred. [Implementation and measurements](../../audits/RT_4/FULL_BOOTSTRAP_TRIAL.md)

### D383 durable full metadata startup review checkpoint

D092 accepts the D382 Android scheduling correction and isolated metadata prototype at `33b8a2b9707500ed585f1d5c3c521ecd2c1f91a9`. The disposable actual HTTP adapter reproduced duplicate accounting when retrying a lost committed response. The proposed migration 65 design is required for durable retry and awaits independent review before implementation. The serving route, Android integration and matched release performance and security tests depend on that gate. Preserve the hosted baseline and all open RT.4 acceptance requirements. Founder remains deferred. [Design and loss evidence](../../audits/RT_4/DURABLE_STARTUP_RECEIPT_DESIGN.md)

### D384 durable full startup candidate

D092 accepted the D383 design at `dc4e0ee49c414ea49efee89ca7bc0f1754932ffc`. The local candidate adds migration 65, the bounded full startup endpoint and Android session-owned receipt recovery. Isolated testing verified commit-loss recovery, concurrent and restarted workers, protected receipt integrity, exact Build 19 compatibility and comparable HTTP request counts and times. Synthetic Android first-photo integration passed. Matched optimized Android first-photo results and independent implementation review remain open. Hosted Build 19 and all 63 applied migrations are preserved. Founder remains deferred. [Implementation and measurements](../../audits/RT_4/DURABLE_STARTUP_RELEASE_CANDIDATE.md)
