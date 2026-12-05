# RT.3 Android shared real-time connection manager

Status: **Completed** under D350. D106 closed RT.2 at 7b4be34ce462fc60e52240789801b891929e0dc0. D350 separately authorizes RT-LOC after this closure.

[Scope, validation and exit criteria](../../RT_1_CAPACITY_AND_RELEASE.md#release-sequence-and-acceptance) · [Architecture](../../RT_1_ARCHITECTURE.md) · [Protocol](../../RT_1_PROTOCOL.md)

D092 targeted independent source review and explicit owner acceptance close the Development foundation scope. Applicable hosting, infrastructure and physical testing require their own prerequisites and approvals.

The Development Android candidate at d0b378801a109e3f071be218e321a98f8844d5d5 implements one application-scoped v1 connection using the existing verified session, REST authority and lifecycle controls. The integrated localhost fixture uses exact accepted Build 18 and migration 60. Hosted activation and device acceptance remain separately gated. RT.4 requires separate authorization.

[Implementation, measurements and validation](../../audits/RT_3/REPORT.md) · [Isolated wire evidence](../../audits/RT_3/android-integration.json)

The D092 follow-up covers outage recovery, per-scope work isolation, the healthy reset threshold and transport/session custody. It retains the reported original API 36 Compose teardown failure and subsequent passing reruns. [RT3-01–RT3-04 corrections and evidence](../../audits/RT_3/REVIEW_FOLLOWUP.md)


## D350 acceptance under D106

The owner accepts RT3-01 through RT3-04 at d0b378801a109e3f071be218e321a98f8844d5d5 with validation commit 23625bea0f4ba9e9ae72a913007a5b22af0b0cd5. The record includes 175 passed JVM tests, the separately passed isolated wire check, 39 grouped emulator passes across APIs 29, 30 and 36 with six assumption skips, and five supplemental passes. The corrected loopback sample sent sync.complete in 1,152.08 ms. It recorded eight WebSocket bytes and zero application frames or reconnects during 32.62 seconds idle. The initial Compose teardown failure and passing subsequent runs remain part of the evidence. Physical behavior, live TLS timing and long-duration memory remain unverified. [Follow-up evidence](../../audits/RT_3/REVIEW_FOLLOWUP.md)
