# Android performance evidence

DevelopmentDebug APK on fresh x86_64 Android emulators. Both measured devices used four virtual cores, 3 GB emulator RAM and the software renderer. API 30 had a 720 × 1280 display at 320 dpi and API 36 had 1,080 × 2,400 at 420 dpi. Airplane mode was verified before each measurement. No member session, hosted endpoint, backend request or WAN wait enters these local measurements. R1.4 documents separately measured SQL and HTTP behavior on isolated Build 17 fixtures and should not be folded into Android frame times. [Backend measurements](../P8_2_R1_1/r14/REPORT.md#integrated-performance)

| Metric | Compact API 30 | Larger API 36 |
| --- | ---: | ---: |
| Cold Welcome OS launch median, six samples | 299.5 ms | 1,218.5 ms |
| Cold Welcome launch range | 280–311 ms | 1,044–1,284 ms |
| Same-process Home → app resume median | 58.5 ms | 504.0 ms |
| Same-process resume range | 37–60 ms | 52–606 ms |
| Language menu opening and closing, janky / rendered frames | 8 / 99 | 15 / 208 |
| Bundled policy scrolling, janky / rendered frames | 0 / 275 | 11 / 288 |
| Welcome PSS before → after menu and policy interaction | 66,589 → 78,735 KiB | 89,863 → 104,515 KiB |

`am start -W` supplied `TotalTime` and `WaitTime`. Each cold sample was preceded by force-stop, and each return kept the same process. First pair discarded as warm-up. `dumpsys gfxinfo` was reset for four local language-menu interactions and six swipes of the bundled policy. The language sheet was confirmed through Android hierarchy dumps in about 2.4–3.1 s on API 30 and 2.5–3.0 s on API 36. These are upper-bound observations including UIAutomator idle and dump cost, not tap-to-render latency. The platform graphics counters are primary; raw sampled frame-duration lists are bounded by Android's frame ring and represent only captured draws. [Android dumpsys methodology](https://developer.android.com/tools/dumpsys)

The source review identified synchronous staged-photo decode, a cancellation-lock problem, a per-second foreground location check and selected Discover and media refresh paths. The diagnostic proved ordering of the cancellation issue. It did not measure live duration. The API 30 CPU snapshot had no measurable charge in that sample and API 36 gave no per-app row at the sampled time. The two PSS points do not establish a leak. Comparing emulator versions is confounded by different display sizes, system images, host load and debug rendering. The evidence does not demonstrate signed-build latency, composition frequency, process leak freedom, battery endurance, physical GPS cost, exact screen transition latency or hosted upload/Discovery throughput. Capture those with physical traces, renderer/frame timeline and per-journey request counts during R2.4 and applicable P20/P25 gates. No artificial delays or UI behavior changes were introduced.

[Reproduction script](measure.py) · [API 30 samples](performance-api30.json) · [API 36 samples](performance-api36.json) · [Findings](findings.json)
