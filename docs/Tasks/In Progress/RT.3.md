# RT.3 Android shared real-time connection manager

Status: **Awaiting Review** under D349. D106 closed RT.2 at 7b4be34ce462fc60e52240789801b891929e0dc0. Only RT.3 is authorized.

[Scope, validation and exit criteria](../../RT_1_CAPACITY_AND_RELEASE.md#release-sequence-and-acceptance) · [Architecture](../../RT_1_ARCHITECTURE.md) · [Protocol](../../RT_1_PROTOCOL.md)

Independent D092 review and explicit owner acceptance are required for closure. Applicable hosting, infrastructure and physical testing require their own prerequisites and approvals.

The Development Android candidate at d0b378801a109e3f071be218e321a98f8844d5d5 implements one application-scoped v1 connection using the existing verified session, REST authority and lifecycle controls. The integrated localhost fixture uses exact accepted Build 18 and migration 60. Hosted activation and device acceptance remain separately gated. RT-LOC and RT.4 are outside this authorization.

[Implementation, measurements and validation](../../audits/RT_3/REPORT.md) · [Isolated wire evidence](../../audits/RT_3/android-integration.json)

The D092 follow-up covers outage recovery, per-scope work isolation, the healthy reset threshold and transport/session custody. It retains the reported original API 36 Compose teardown failure and subsequent passing reruns. [RT3-01–RT3-04 corrections and evidence](../../audits/RT_3/REVIEW_FOLLOWUP.md)
