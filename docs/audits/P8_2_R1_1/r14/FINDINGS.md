# R1 integrated findings disposition

| Finding | R1.4 disposition |
| --- | --- |
| R11-001 | D329 accepted the observable and bounded location cleanup. R1.4 reran failure, backoff, deadline and restart/shutdown ownership tests. |
| R11-002 | D329 accepted tracked media work and shutdown. R1.4 reran provider timeout, safe retry after an unacknowledged delete, dependency disposal and private storage integration. |
| R11-003 | D330 accepted migration 57 with measured detail/media trade-offs. Paired Build 16/17 testing confirmed Discovery/Search improvements. The measured control regressions stay visible in the report, with P25 retained. |
| R11-004 | D332 accepted migration 58 and all six scopes. R1.4 reproduced corrected progress under overlapping readers. Publication/rollback privacy, expiry, cursor, media and lifecycle regressions passed. |
| R11-005 | D333 accepted the reconciled registration documentation. Read-only hosted evidence agrees with D293/D326 and the current specs. |
| R11-006 | D333 accepted migration 59 including bounded idle cleanup and stable identity across key rotation. R1.4 reran two-process, restart, key rollover, retention, pool pressure and protected failure tests. A rollback to Build 16 resumes its local/provider limits and loses Build 17's authoritative credential cap. Treat that operational boundary explicitly in the runbook. |
| R11-007 | D333 accepted compatibility preservation and single-owner staff pool close. Exact Build 16/17 packages, positive member operations, signed staff regressions and controlled rollback passed. No baseline migration or supported path was removed. |
| R11-008 | Existing future disposition remains owner-accepted. P12, P15, P19, P25 and P28 retain provider, privacy/retention, release and Production-scale work. |

The correction groups remain locally accepted under their individual decisions. The integrated result awaits final D092 review. Dependency audit found no npm advisories, and no unresolved Critical or High defect was found within the integrated Build 17 scope. Provider-managed backup retention, broader data-rights obligations, Play declarations and Production approval remain under their existing gates. R2, R3 and P8.3 remain unopened. [Integrated report](REPORT.md) · [Original findings register](../findings.json)
