# RT.2 Backend WebSocket gateway and event foundation

Status: **Awaiting Review** under D346. RT.1 closed under D106 at 075de1694aa238cfd2e3c8448fcc6a6a6f42e5ad. Only RT.2 is authorized.

[Scope, validation and exit criteria](../../RT_1_CAPACITY_AND_RELEASE.md#release-sequence-and-acceptance) · [Architecture](../../RT_1_ARCHITECTURE.md) · [Protocol](../../RT_1_PROTOCOL.md)

Independent D092 review and explicit owner acceptance are required for closure. Applicable hosting, infrastructure and physical testing require their own prerequisites and approvals.

## Source-review evidence

- [Implementation, configuration, security and limitations](../../audits/RT_2/REPORT.md)
- [Final wire contract and RT.3 handoff](../../audits/RT_2/PROTOCOL.md)
- [Local regression results, upgrade, multi-process and pool measurements](../../audits/RT_2/results.json)
- Migration 60 SHA-256 (Git LF bytes) — 2b5b960032413fd5c40633cd2ef1fe3b576ce7f4eb3c15e500f56f0e33bcb325

The local candidate is Version 1 Build 18. The exact source is the Git commit containing this record. D347 [P10 storage planning](../Backlog/P10-STORAGE.md) and D348 [location persistence](../Backlog/RT-LOC.md) are separate planned tasks. Hosted activation and RT.3 remain separately gated.
