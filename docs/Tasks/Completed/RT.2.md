# RT.2 Backend WebSocket gateway and event foundation

Status: **Completed** under D349. RT.1 closed under D106 at 075de1694aa238cfd2e3c8448fcc6a6a6f42e5ad. Only RT.2 is authorized.

[Scope, validation and exit criteria](../../RT_1_CAPACITY_AND_RELEASE.md#release-sequence-and-acceptance) · [Architecture](../../RT_1_ARCHITECTURE.md) · [Protocol](../../RT_1_PROTOCOL.md)

Independent D092 review and explicit owner acceptance are required for closure. Applicable hosting, infrastructure and physical testing require their own prerequisites and approvals.

## Source-review evidence

- [Implementation, configuration, security and limitations](../../audits/RT_2/REPORT.md)
- [Final wire contract and RT.3 handoff](../../audits/RT_2/PROTOCOL.md)
- [Local regression results, upgrade, multi-process and pool measurements](../../audits/RT_2/results.json)
- Migration 60 SHA-256 (Git LF bytes) — 2b5b960032413fd5c40633cd2ef1fe3b576ce7f4eb3c15e500f56f0e33bcb325

The local candidate is Version 1 Build 18. The exact source is the Git commit containing this record. D347 [P10 storage planning](../Backlog/P10-STORAGE.md) and D348 [location persistence](../Backlog/RT-LOC.md) are separate planned tasks. Hosted activation and RT.3 remain separately gated.

## D092 RT2-01 through RT2-05 follow-up

The five targeted findings were investigated and corrected. RT.2 subsequently passed independent review. [Review disposition and regression evidence](../../audits/RT_2/REVIEW_FOLLOWUP.md) records the revised migration 60 checksum 10b8e33f02e6d6673499a6671f384b8ef37023d5ddc9dc7d9eed4a85803f5c4d, exact upgrade, Build 17 compatibility, and measured SQL and shutdown behavior. The exact Build 18 source is the commit containing this entry.

## D349 targeted independent acceptance and D106 closure

The owner accepted the independent D092 targeted source review of Build 18 candidate 0d09e1aba412ff17be0f28b12fe3ed4cce316297 for the Development real-time foundation. Acceptance covers RT2-01 through RT2-05 and the recorded isolated regressions: a 5.01-second queue deadline, 181 SQL calls per idle scheduler-hour without sockets and 3,781 at each of 1, 10 and 20 sockets, one RT borrower, 761 ms forced socket termination, and 1.01-second bounded drain. The clean install and 59-to-60 upgrade retained all 59 prior artifacts and passed exact Build 17 compatibility. The revised migration 60 SHA-256 is 10b8e33f02e6d6673499a6671f384b8ef37023d5ddc9dc7d9eed4a85803f5c4d.

Measurements are isolated scheduler, PostgreSQL and local socket evidence. They do not establish hosted readiness, production contention, or end-to-end Android Discovery latency. Hosted Build 17 and the 59 applied migrations remain the accepted baseline. RT.2 is closed under D106. RT.3 is separately authorized after the closure checkpoint. [Full measured evidence](../../audits/RT_2/REVIEW_FOLLOWUP.md)
