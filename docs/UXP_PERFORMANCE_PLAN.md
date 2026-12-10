# UXP — User Experience and Performance

D360 establishes UXP as planned work after accepted RT.5 and R3 and before P8.3. It improves all existing implemented Android functionality, including startup, sign-in, onboarding, Discover and Search, profile and media, settings, privacy, location, session recovery and implemented portions of every app destination. The inventory distinguishes functioning surfaces from placeholders. D363 records owner acceptance of this roadmap and its measurement standards as the permanent quality direction. Each phase requires separate authorization and independent review.

D364 prioritizes the [startup and responsiveness audit](audits/UXP_STARTUP_AUDIT.md) now and pauses repeated hosted RT.4 timing. Use the audit to prioritize startup and interaction bottlenecks in the subsequent UXP work. UXP.1 still covers the complete Android application and startup improvements under UXP.3 require separate authorization. D365 accepts that audit as diagnostic evidence and authorizes the [bounded startup corrections and benchmarks](audits/UXP_STARTUP_OPTIMIZATION.md). Every existing gate below stays in effect.

D366 sets launch to first complete authorized Discovery profile with visible photograph as the startup measure and 1–2 seconds as the healthy returning-member objective. The context-first and full metadata options, evidence boundaries, and phased implementation and benchmark plan await independent review. This does not start any later UXP phase. [Startup architecture proposal](audits/UXP_STARTUP_ARCHITECTURE.md)

D367 records architecture acceptance and authorizes the bounded [Build 20 context-first candidate](audits/UXP_STARTUP_BUILD20.md). The first-photo objective awaits matched physical testing. Full metadata bootstrap, release deployment and later UXP phases retain separate gates.

## Sequential improvement phases

| Phase | Scope | Required exit evidence |
| --- | --- | --- |
| UXP.1 | Complete existing-feature performance and design audit | Feature inventory, baseline results, design and accessibility audit, findings ranked by evidence and impact |
| UXP.2 | Premium design system and visual consistency | Original iBeseech tokens, typography, spacing, icons and reusable components verified across supported states |
| UXP.3 | Startup, navigation, lifecycle and release optimization | Release-like startup and resume deltas, activity and process restoration, cancellation and repeatable traces |
| UXP.4 | Secure image delivery, caching and predictive loading | Bounded work and media memory, authorization, expiry, revocation, foreground cancellation and measured cache behavior |
| UXP.5 | Gestures, animations, haptics and microinteractions | Frame and input-to-draw metrics, accessibility equivalents, and reduced-motion and disabled-haptics checks |
| UXP.6 | Networking, loading states and graceful error recovery | Healthy, slow, offline and intermittent-network runs with state continuity, bounded retry, cancellation and safe mutation replay |
| UXP.7 | Physical-device benchmarking and integrated acceptance | Before/after release-like measurements on physical hardware, complete feature regression and independent and owner evidence |

## Proposed targets and baseline protocol

These targets are hypotheses for UXP.1 to validate and UXP.7 to judge using the reviewed baseline. The existing 1–3 second healthy connected Discovery target remains in force. Compare matched device, build mode, fixture, content, network, refresh rate, compilation and cache state. Report cold starts, resume, fresh photo grants, authorized cache reuse, reconnect, retries and hosting cold starts in separate cohorts.

| Metric | Definition | Proposed starting target |
| --- | --- | --- |
| Cold start | Start to first frame (TTID) and first usable route (TTFD), gated by actual session and authorization state | Reference-device p95 TTID ≤ 1.5 s and TTFD ≤ 2.5 s for a valid returning session on healthy network |
| Warm return and local feedback | Foreground signal or touch to first frame showing the preserved route or feedback | p95 warm return ≤ 500 ms and local feedback ≤ 100 ms |
| Gestures and scrolling | Percentage meeting the device frame deadline and p95 frame overrun | At least 95% of frames on time on the reference device. Report low-resource cohorts separately |
| Protected photos | First visible request to first authorized drawn thumbnail, separated by reuse, fresh grant and renewal | p95 ≤ 150 ms for valid cache and ≤ 1.5 s for warm hosted fresh delivery on the reference network |
| Healthy Discovery propagation | Authoritative commit to first correct frame, with wire, REST, apply and draw recorded separately when observable | Aim for p95 ≤ 3 s under the existing healthy connected target. Report recovery separately |
| Resource and correctness | PSS and retained heap, GC, CPU, network bytes and calls, battery where measurable, query wall time and pool queue | Bound caches, predictive work and retries. Set budgets after baseline. Require privacy, integrity and navigation parity |

Use a profileable release-equivalent variant with normal R8 settings. Compare Baseline Profile compilation modes where applicable. Use Macrobenchmark and Perfetto for startup modes, frame timing, navigation, gestures, media, memory and CPU. Record baseline and candidate SHA, device and Android version, refresh rate, thermal state, network, fixture, clock uncertainty, errors, sample count, p50, p95, p99 and max where meaningful. Aim for at least 30 independent runs per scenario. Treat p99 as exploratory below 100 valid samples. Keep raw traces private and publish sanitized distributions and outliers. Include modern and lower-resource physical devices. Emulator results support deterministic regression, and physical release-build evidence governs acceptance. [Macrobenchmark metrics](https://developer.android.com/topic/performance/benchmarking/macrobenchmark-metrics) · [Baseline Profile measurement](https://developer.android.com/topic/performance/baselineprofiles/measure-baselineprofile)

Public engineering references include Tinder's measured Android startup and R8 work and Bumble's Compose component API guidance. Use independently designed iBeseech visuals and implementation. Competitor measurements do not define iBeseech budgets. [Tinder Android startup case study](https://developer.android.com/blog/posts/tinder-cuts-app-cold-starts-by-47-with-new-r8-configuration-analyzer) · [Bumble Tech on Compose design systems](https://medium.com/bumble-tech/refining-compose-api-for-design-systems-d652e2c2eac3)

UXP covers existing features and preserves D323 and D342. Propose infrastructure scaling only when representative measurements show a capacity constraint after justified app and query improvements. Retain separate approval and P25 capacity gates.
