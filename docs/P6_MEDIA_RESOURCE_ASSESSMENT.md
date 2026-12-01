# P6-T004 local media processing resource assessment

**The existing Render Free instance cannot reliably process the approved video input envelope using the current 45-second worker deadline.** The near-limit video timed out twice under the documented CPU quota, with no out-of-memory events. Both photo samples completed under the same quota, but this benchmark does not qualify photos for activation inside the full API process. Keep hosted media disabled pending an integrated resource gate. Render lists 0.1 CPU and 512 MB RAM for Free web services, with ephemeral local files. [Render compute plans](https://render.com/docs/compute-plans) · [Render Free limitations](https://render.com/docs/free)

## Method

Measured on 2026-11-30 using the compiled T004 processor from `0227a10dd065c9378ab1478a3026a7697f57f94b`. The local Linux benchmark used Node 22.23.5 and Debian FFmpeg 5.1.9 with H.264 encoding, one job per container, network disabled, 512 MiB RAM and zero additional swap. Each case ran once at 1.0 CPU as a reference and twice at 0.1 CPU. The processor used its current 45-second I/O and processing deadline and staged the source in the same temporary directory as the derivative.

Inputs were generated with FFmpeg test patterns and contain no user media. The JPEG used an 8000×6000 test pattern with noise. The 8000×6000 RGBA PNG included an inert private PNG chunk to approach the upload cap while still decoding 48 megapixels. The H.264 MP4 used a 3840×2160, 60 fps test pattern for 9.9 seconds with test-tone AAC audio and near-constant bitrate. The measure excludes the cost of generating fixtures.

CPU-seconds are the change in the Linux cgroup CPU counter, which includes Node startup, FFprobe and FFmpeg. Peak memory is the cgroup high-water mark, including cache and child processes. Temporary bytes count the staged source plus the output, sampled every 100 ms and checked after exit. Wall duration measures local staging, validation, transcode and output inspection. It excludes remote object transfer, PostgreSQL updates, ordinary API traffic and cold start in Render. The actual Render base image and processor version have not been measured.

The local harness built its image with `docker build --pull=false -t ibeseech-p6-media-local:assessment .tmp/p6-media-profile`. Each `docker run --rm --network none --cpus 0.1 --memory 512m --memory-swap 512m` mounted only the synthetic fixture directory read-only and invoked the compiled `processMedia` with the matching MIME type. Reference runs changed `--cpus` to `1.0`. The harness sampled the current cgroup and retrieved the processor outcome after each run.

| Synthetic fixture | SHA-256 |
| --- | --- |
| 48 MP JPEG | `0bd0f3bccc9e2a494cf8d35f349e15ea7928f0f0ebf9ec9a5719ab6bd4b1d671` |
| 48 MP RGBA PNG | `d15914a9bf60b756af9d755a227b8b1eafc89dea5c6f256071b4ff03b8a07119` |
| 4K60 MP4 | `ca5e9af30643b827610db2e9203c03b612c718c8bca1b65b27284d4a7bc3ae22` |

## Results

| Input | CPU quota | Result | Wall time | CPU-seconds | Peak memory | Peak temporary data |
| --- | --- | --- | --- | --- | --- | --- |
| 48 MP JPEG, 14.17 MB | 1.0 | Passed | 0.59 s | 0.55 | 247.84 MiB | 14.24 MB |
| 48 MP JPEG, 14.17 MB | 0.1 | Passed twice | 4.40–4.70 s | 0.48–0.51 | 136.24–136.28 MiB | 14.24 MB |
| 48 MP RGBA PNG, 15.00 MB | 1.0 | Passed | 2.13 s | 2.07 | 256.11 MiB | 15.14 MB |
| 48 MP RGBA PNG, 15.00 MB | 0.1 | Passed twice | 21.21–21.98 s | 2.16–2.23 | 254.44–255.07 MiB | 15.14 MB |
| 4K60 H.264 video, 24.84 MB | 1.0 | Passed | 7.13 s | 7.01 | 165.98 MiB | 27.39 MB |
| 4K60 H.264 video, 24.84 MB | 0.1 | Timed out twice | 45.00 s | 4.57 each | 165.89–166.18 MiB | 26.47 MB including the final partial output |

At 1.0 CPU, the video produced a 1280×720, 2.55 MB derivative with duration 9.92 seconds. The roughly seven CPU-seconds observed in that run imply about 70 seconds at 0.1 CPU if comparable work is required, before network and database overhead. The constrained counters confirmed throttling in 458–459 of 459 periods. Across all runs, Linux reported zero OOM events. The photo derivatives were 69.6 KB and 143.5 KB. Both were within the size ceiling and below the compressed target range for these synthetic images.

## Rollout disposition

- **Video.** The current implementation fails the Free CPU and deadline gate for an accepted maximum-size case. A larger timeout alone would leave contention with the API and would need a lease and retry review. Before recommending enablement, validate a revised processor or independently approved processing strategy against the same admitted input envelope and the same local resource limit. Preserve the approved 25 MB input and 5–10 second requirements unless separately changed.
- **Photos.** The near-limit RGBA sample consumed about half the container memory ceiling and up to 22 seconds on the Free CPU proxy before any live API or storage overhead. Photos are plausible at one concurrent job. Require a full-stack constrained run with the actual API artifact, disposable database and private object adapter while checking health latency, memory headroom, retries and cleanup before activating them.
- **Temporary storage.** The current byte ceilings give a nominal 28 MB of input plus accepted video output for one successful job, plus filesystem overhead. Measure intermediate and failed transcodes separately. Retain ephemeral cleanup and lease recovery checks. No durable files belong on Render's local filesystem.
- **Scope.** No hosted requests, storage provisioning, deployment, paid service or hosting upgrade took place. Group B remains Awaiting Review. [T004 record](Tasks/In%20Progress/P6-T004.md) · [Post-Group-C deployment proposal](P6_DEVELOPMENT_DEPLOYMENT_PROPOSAL.md)
