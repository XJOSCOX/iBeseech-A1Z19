# RT.3 Android shared real-time connection manager

Status: **Awaiting Review** under D349. D106 closed RT.2 at 7b4be34ce462fc60e52240789801b891929e0dc0. Only RT.3 is authorized.

[Scope, validation and exit criteria](../../RT_1_CAPACITY_AND_RELEASE.md#release-sequence-and-acceptance) · [Architecture](../../RT_1_ARCHITECTURE.md) · [Protocol](../../RT_1_PROTOCOL.md)

Independent D092 review and explicit owner acceptance are required for closure. Applicable hosting, infrastructure and physical testing require their own prerequisites and approvals.

The Development Android candidate at ac965ba9cfdc5e3369b7f01f932ec4bc9dfba60b implements one application-scoped v1 connection using the existing verified session, REST authority and lifecycle controls. The integrated localhost fixture uses exact accepted Build 18 and migration 60. Hosted activation and device acceptance remain separately gated. RT-LOC and RT.4 are outside this authorization.

[Implementation, measurements and validation](../../audits/RT_3/REPORT.md) · [Isolated wire evidence](../../audits/RT_3/android-integration.json)
