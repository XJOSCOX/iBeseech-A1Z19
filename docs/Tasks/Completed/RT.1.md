# RT.1 Architecture, Investigation and Technical Contracts

| Field | Record |
|---|---|
| Phase | RT Real-Time Communication Foundation |
| Status | Completed |
| Authorization | D345, owner instruction on 2026-12-05 |
| Dependency | D344 R2 closure at c0f55ddab8c2c17bb9f4aaff57ac5d727b9a6cf8, verified zero active tasks at that checkpoint |
| Scope | Accepted backend/db/Android architecture, controlled Discovery investigation, versioned protocol, security, lifecycle, capacity, failure recovery and implementation plans |
| Exclusions | Runtime feature changes, hosted actions, purchase, RT.2 and later tasks, R3 and P8.3 |
| Acceptance | Targeted D092 architectural review and explicit owner acceptance. RT.2 requires separate authorization after RT.1 closes under D106. |

## Evidence and limitations

- [Architecture and diagrams](../../RT_1_ARCHITECTURE.md)
- [Protocol, authorization and threat model](../../RT_1_PROTOCOL.md)
- [Capacity, build/migration plan and deployment strategy](../../RT_1_CAPACITY_AND_RELEASE.md)
- [Discovery source trace and controlled reproduction](../../audits/RT_1/DISCOVERY.md)

The isolated PostgreSQL investigation passed 12 directional assertions using all 59 Build 17 migration artifacts. It isolates two classes of eligibility blocker and distinguishes them from the inspected Android feed freshness behavior. The exact historical state of the owner’s original two accounts cannot be reconstructed from the reported outcome. The run exercised no hosted account or Android device. Capacity figures are modeled, with isolated and physical measurements scheduled in RT.4 and RT.5. The historical cause remains unresolved.

### Local validation

- The documented isolated Node/Docker fixture passed twice after calibrating the unavailable outcome to the actual protected contract. Final run verified all 12 assertions on PostgreSQL 17.12 and PostGIS 3.3. All 59 migration checksums match the accepted R1.4 manifest, and the retained fixture JSON matches the final run.
- node scripts/check-workspaces.mjs, scoped ESLint with Node globals and the existing cleanup catch allowed, scoped Prettier --check, and git diff --check passed. A link and register check resolved 58 local links/section anchors and reconciled the 99 task rows with their directories. Android and backend build suites are outside this planning-only change.

## D346 architectural acceptance and D106 closure

The owner accepted the D092 targeted independent architectural review of commit 1ac20aef3e3fb463eabf0d8e54bd4ee627c35aec on December 5, 2026. Acceptance covers the architecture, protocol and protection contracts, proposed operational limits and sequencing, and the controlled Discovery investigation with its stated limitations. The recorded review does not establish original account state, a hosted reproduction, runtime implementation, or physical device or Production-scale validation. RT.1 is closed under D106. The owner separately authorized RT.2 after the closure checkpoint.
