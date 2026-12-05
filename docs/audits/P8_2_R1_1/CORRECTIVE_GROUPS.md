# R1.3 corrective groups

D328 accepts the backend audit and scopes the review of its report and all eight findings. D329 accepts R1.3-A locally and retains hosted activation and integrated acceptance under R1.4. D330 accepts R1.3-B locally and authorizes the R1.3-C contract. D331 accepts the contract and authorizes its expanded local implementation. The remaining groups are sequenced review items and each requires its own authorization and applicable acceptance.

| Group | Findings | Scope and acceptance boundary |
| --- | --- | --- |
| R1.3-A | R11-001 and R11-002 | Accepted locally in Build 17. Cleanup reliability and shutdown. Verify redacted transition logs, bounded retries, cancellation, dependency ordering and safe retry after an unacknowledged object deletion. [Task](../../Tasks/Completed/P8.2-R1.3-A.md) |
| R1.3-B | R11-003 | Accepted locally under D330 with migration 57. Preserve paired performance, control regressions and authorization evidence. [Task](../../Tasks/Completed/P8.2-R1.3-B.md) |
| R1.3-C | R11-004 | Targeted D092 confirmed six categories, bounded deletion and protected expiry. Isolated follow-up reproduced starvation under the common lock. The revised request pins and category-specific worker coordination received final targeted D092 acceptance under D332. Hosted activation and rights requirements remain separate. [Contract](../../Tasks/Completed/P8.2-R1.3-C.md) |
| R1.3-D | R11-005 through R11-007 | Current Development documents reconciled. Cross-process credential attempt bypass corrected through migration 59. Existing limits and compatibility preserved. Accepted locally under D333 after targeted D092 review. [Audit and validation](../../Tasks/Completed/P8.2-R1.3-D.md) |
| Existing future gates | R11-008 | Preserve the P12, P15, P19, P25 and P28 work and release gates in the accepted audit. |

The owner must approve later groups, R2, R3 and P8.3 separately. Hosted application, migrations, development policy and member data remain on the accepted Build 16 baseline during local candidate validation.

D336 accepts the hosted Build 17 release following R1.4 integration of all four locally accepted correction groups. R11-008 retains the existing future gates. [Final disposition and remaining gates](r14/FINDINGS.md) · [Integrated acceptance and preflight](r14/REPORT.md)
