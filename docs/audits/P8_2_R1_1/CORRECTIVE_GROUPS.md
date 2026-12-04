# R1.3 corrective groups

D328 accepts the backend audit and scopes the review of its report and all eight findings. D329 accepts R1.3-A locally and retains hosted activation and integrated acceptance under R1.4. D329 authorizes only R1.3-B after the verified checkpoint. The remaining groups are sequenced review items and each requires its own authorization and applicable acceptance.

| Group | Findings | Scope and acceptance boundary |
| --- | --- | --- |
| R1.3-A | R11-001 and R11-002 | Accepted locally in Build 17. Cleanup reliability and shutdown. Verify redacted transition logs, bounded retries, cancellation, dependency ordering and safe retry after an unacknowledged object deletion. [Task](../../Tasks/Completed/P8.2-R1.3-A.md) |
| R1.3-B | R11-003 | Discovery and Search performance. Measure protected inner statements before changing query behavior. Preserve reciprocal eligibility, privacy, ordering, accounting and authorization. [Task](../../Tasks/In%20Progress/P8.2-R1.3-B.md) |
| R1.3-C | R11-004 | Data retention and lifecycle. Confirm the retention policy before authorizing implementation or deletion. Carry restored-data and rights requirements forward. |
| R1.3-D | R11-005 through R11-007 | Documentation, configuration, scaling safeguards and maintainability. Require evidence for shared limits, scope boundaries and compatibility changes. |
| Existing future gates | R11-008 | Preserve the P12, P15, P19, P25 and P28 work and release gates in the accepted audit. |

The owner must approve later groups, R2, R3 and P8.3 separately. Hosted application, migrations, development policy and member data remain on the accepted Build 16 baseline during local candidate validation.
