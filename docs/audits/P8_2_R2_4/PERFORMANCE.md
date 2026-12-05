# R2.4 paired Android performance

The original R2.1 Android source at 18728dc9c7e3b59ba956469ca60a63fa6e25d353 and the integrated candidate at 86fec691c38310a32da86ef6445a0cba02066fa2 were built locally. Both launched against the same isolated emulator instance within each pair. The R2.1 measurement script retained its seven launch/resume cycles with the first pair discarded, four language-menu interactions and six bundled-policy swipes. The runner configuration only adapted the existing AVD names and command timeout. The compact API 30 instance used 720 × 1280 and the API 36.1 Pixel Pro used 1280 × 2856. The historical R2.1 API 36 image had different geometry. Each new baseline is the original source run on the same image as its candidate. [Historical methodology](../P8_2_R2_1/PERFORMANCE.md)

## Welcome startup, menu and policy scrolling

Durations are median milliseconds with the minimum–maximum range in parentheses. Jank counts show janky/total rendered frames. PSS shows before and after interaction in KiB.

| Image | Cold launch | Same-process resume | Menu jank | Policy scroll jank | Welcome PSS |
| --- | --- | --- | --- | --- | --- |
| API 30 | 842.5 → 818.5 (805–896 → 791–840) | 58.5 → 46.5 (46–64 → 40–82) | 12/99 → 9/98 | 0/276 → 41/291 | 83,732 / 93,996 → 83,943 / 94,483 |
| API 36.1 | 1142.5 → 1111.5 (1095–1196 → 1070–1181) | 510.5 → 474.0 (416–587 → 221–660) | 12/214 → 14/207 | 9/239 → 10/243 | 86,916 / 95,298 → 87,142 / 95,521 |

API 30 cold median changed by -24.0 ms and same-process resume by -12.0 ms. Menu jank changed by -2.9 percentage points and policy scroll jank by +14.1 points. End PSS changed by +487 KiB.
API 36.1 cold median changed by -31.0 ms and same-process resume by -36.5 ms. Menu jank changed by +1.2 percentage points and policy scroll jank by +0.3 points. End PSS changed by +223 KiB.

Menu observations include UIAutomator idle and hierarchy collection. Startup time is Android's am start -W observation, not authenticated dashboard latency. PSS points are process samples rather than retention measurements. Small differences, frame rates and startup ordering are sensitive to the host and emulator. Raw logs preserve variability. [API 30 baseline](performance-baseline-api30.json) · [API 30 candidate](performance-candidate-api30.json) · [API 36.1 baseline](performance-baseline-api36.json) · [API 36.1 candidate](performance-candidate-api36.json)


### API 30 reverse-order follow-up

The reversed-order API 30 repeat measured 69/310 baseline and 46/299 candidate janky policy-scroll frames (-6.9 percentage points). Cold launch medians were 846.5 and 846.0 ms, and warm resume medians were 58.0 and 59.0 ms. The initial policy-scroll jank increase did not reproduce at a comparable magnitude in reverse order. The app did not change the policy renderer or its bundled text. The runs do not establish a consistent source regression. [Reversed candidate](performance-reversed-candidate-api30.json) · [Reversed baseline](performance-reversed-baseline-api30.json)

A focused replay without the preceding language-menu workload measured 72/311 janky frames on the original source and 67/330 on the candidate. Android attributed 71 and 66 frames respectively to its high input latency counter and reported zero slow UI-thread or bitmap-upload events in either pass. These counters narrow the observation to the test workload and do not establish a cause for the first run. Compact physical policy scrolling was part of the reported checklist pass. Physical frame measurements remain separate. [Focused frame diagnostics](policy-scroll-diagnostics.json)

## Photo preview and crop

| Probe | Baseline | Candidate |
| --- | --- | --- |
| Crop preview appearance (ms) | 634.48 (625.15–644.93) | 630.55 (617.40–659.65) |
| Crop gestures and settled UI (ms) | 163.06 (161.49–175.42) | 162.27 (161.12–163.66) |
| Crop accept to output callback (ms) | 41.99 (41.51–45.28) | 45.66 (37.19–46.65) |
| Large preview decode wall time (ms) | 70.39 (67.78–76.60) | 66.91 (65.86–74.87) |
| Main-thread decode (ms) | 69.73 (67.31–73.25) | 0.00 (0.00–0.00) |
| Next frame wait (ms) | 70.07 (67.55–73.70) | 12.51 (3.53–17.49) |
| Decoded preview pixel buffer (MiB) | 48.83 (48.83–48.83) | 7.20 (7.20–7.20) |

Crop times come from three alternating app pairs on the same API 30 fixture. The measurement starts before composition, around instrumented gestures through idle, and at Accept before waiting for output. The test asserts exact crop mapping and source preservation. Its gesture number includes input injection and test synchronizers. Large preview is a separate seven-pair rerun on API 36.1 of the accepted 4,000 × 3,200 JPEG probe. The fixture reconstructs the old full main-thread decode and invokes the actual bounded preview engine for the other case. Pixel allocation does not include native decoder scratch memory, GPU textures or process PSS. [Crop and preview samples](performance-media.json)

## Sign-out, scheduling and request counts

In matched local JVM copies, a canceled synthetic protected photo read was released after 250 ms. Across seven timed samples after warm-up, local credential clear took a median 262.063 ms (261.492–262.594) on the original source and 0.279 ms (0.184–0.598) on the candidate. The test measures custody clearance under an injected stall. Loopback regressions separately verify actual HTTP cancellation; hosted revocation and network round-trip time are outside the measurement.

The matched idle-location fixture measured six → zero foreground permission checks over 6.25 seconds, with zero checks during each 2.10-second stopped interval. Each case made one initial location state request and zero device acquisition calls. These are real calls into the diagnostic fixture, with no physical GPS radio measurement. Both CPU samples read zero at host counter resolution. In the integrated synthetic Discover journey the same-session warm return keeps the initial feed count at one and successful portrait reads at three. The D342 fixture made zero additional deliveries for valid cached reuse or passive expiry, two bounded requests on explicit offline retry and one fresh delivery on explicit online retry. These observations preserve authorized cache efficiency within the tested flows and provide no hosted traffic or physical-device battery estimate. [Controlled samples](performance-controlled.json) · [Integrated runtime cases](regression-results.json)

D344 preserves these paired measurements and caveats. The owner reported the nine physical checklist scenarios passed. No additional performance, battery or device measurements were supplied. [Owner-reported acceptance](DEVICE_CHECKLIST.md#owner-reported-results)
