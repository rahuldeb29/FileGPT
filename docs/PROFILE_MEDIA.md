# Image and audio baseline

The local production build predates the current optimization pass. Start it on loopback port 3120 and run `node --import tsx scripts/profile-media.ts`. Append one or more workload names from the table to resume a subset. Use Playwright Chromium, local mask and FFmpeg assets, the existing `tests/fixtures/docs/forge-audio.wav`, and native ffprobe and ffmpeg on PATH for verification.

Each workload uses a new browser context on the homepage in Instant mode. The first request has a cold workspace. Two repeats follow Undo in the same workspace, so caches can survive, but the original source is restored. The interval starts at Playwright Enter and ends when Playwright observes completion. It includes command handling, scheduling, processing, validation, UI updates and polling. It excludes initial file selection, downloads and independent decoding. These figures describe perceived wait times on a busy development laptop. They cannot establish an isolated engine speedup.

Windows, AMD Ryzen 7 3700U, 8 logical processors, 13.95 GiB reported RAM, headless Chromium 159.0.8154.6, Sharp 0.35.6. No CPU throttling. Milliseconds throughout. CPU is the sum of Chromium process CPU time deltas via CDP, which can exceed elapsed time and omit exited processes. Blocking is the observed main-thread long-task time above 50 ms per task. The sample is too small for p95. Peak memory was not measured.

| Workload | First | Repeat 1 | Repeat 2 | Median | Median CPU | Median blocking | New workers per run | Output bytes per run | Verified runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| png | 1499 | 1535 | 1082 | 1499 | 1818 | 0 | 1 | 239240 | 3/3 |
| jpeg | 29386 | 26563 | 30975 | 29386 | 34686 | 0 | 1 | 5179486 | 3/3 |
| convert20 | 4293 | 3249 | 3520 | 3520 | 6606 | 3 | 2 | 2298170 | 3/3 |
| resize50 | 7554 | 8031 | unverified | 7792.5¹ | 15353.5¹ | 131.5¹ | 2 | 2248492 | 2/3 |
| resize50 rerun | 7714 | 5303 | 6255 | 6255 | 13834 | 85 | 2 | 2248492 | 3/3 |
| background | 36400 | 7837 | 7321 | 7837 | 9717 | 0 | 1 then 0 | 23961 | 3/3 |
| audio | 15623 | 531 | 508 | 531 | 1010 | 0 | 1 then 0 | 33062 | 3/3 |

¹ Two verified samples. On the third resize the harness observed a completion or alert with zero download buttons. The cause was unresolved. The script now waits specifically for an export on completion and includes job diagnostics on failure. The isolated rerun used that check and the same input digest, verifying all 150 exports. Keep the rerun separate from the original 17/18 verified requests.

The PNG and JPEG commands launched one new browser worker per attempt. Each batch launched two. Background removal and audio conversion created one each on the first request, then reused the loaded environment. The repeated JPEG compression retained its CPU cost, making it a candidate for profiling encoding passes separately.

## Inputs and checks

The script prints the SHA-256 digest of the ordered input bytes for each workload. Use identical digests when comparing runs. Every image output is downloaded, decoded with Sharp and checked for the expected format and dimensions. Batch checks require the expected number of distinct exports. These checks do not measure perceptual image quality.

- **png** uses a 700 × 480 seeded RGB image of 1,010,350 bytes with the exact quoted PNG-to-WebP regression prompt.
- **jpeg** targets less than 5 MiB at 4000 × 2800. Like the repository's generated photo fixtures, the 9,229,021-byte JPEG uses synthetic texture. The requested 10 MB natural photograph still needs a representative fixture.
- **convert20** changes 20 different 480 × 360 JPEGs (2,308,733 bytes total) to WebP.
- **resize50** scales 50 different 480 × 360 JPEGs (5,771,493 bytes total) to 320 × 240 JPEGs.
- **background** uses the synthetic bottle from the cutout test. Check for a transparent corner and opaque subject at 600 × 500.
- **audio** converts the two-second WAV to MP3, probes the codec and checks decoded PCM duration.
