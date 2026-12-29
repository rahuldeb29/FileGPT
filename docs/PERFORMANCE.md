# Local processing profile, 27 December 2026

The later [Phase 4 comparison](RUST_BENCHMARKS.md) uses ef819f3 as the
starting runtime. [Memory and retention](RUST_MEMORY.md) separates WASM
linear capacity, bridge copies and sampled browser working sets.

The starting point was the installed production build G2hbl88ttTqSsVtfvPsX2
and the uncommitted attachment changes on top of 1e24e2c. No production
documents or external inference were used. Runs shared a Windows laptop
with other verification work. CPU contention varied, including between
repetitions. These are observed times, not estimates of causal speedup.
There were too few repetitions to estimate a tail percentile for exports.

## Chromium workspace

Start the local production build on 127.0.0.1 port 3120 and run
`node --import tsx scripts/bench-workspace.ts http://127.0.0.1:3120`.
Chromium 159.0.8154.6, Ryzen 7 3700U, eight logical CPUs, 13.95 GiB RAM.
Three new contexts at 1440 × 900, Instant mode, the same generated PDF and
JPEGs, a repeat after undo in each context. Timers include UI and polling.
Warm means a repeated operation in the same workspace. Initial script
transfer uses CDP encoded lengths. Neither build requested model or WASM
assets on the empty home screen.

| Median | Before | After |
|---|---:|---:|
| Navigation to drop-ready, ms | 1174 | 823 |
| Initial scripts, KiB | 417 | 418 |
| Three files identified, ms | 2285 | 2064 |
| Insert two images then target 700 KiB, ms | 6365 | 4893 |
| Repeat after undo, ms | 2148 | 1870 |
| Longest main-thread task, ms | 183 | 155 |
| Page JS heap after run, MiB | 27 | 24 |
| Cold / repeat CDP task duration, ms | 3115 / 1796 | 2542 / 1474 |
| Cold / repeat sampled page heap peak, MiB | 36 / 36 | 38 / 34 |

The JS heap measurements exclude worker and GPU memory. CDP task duration
measures busy time on the page, not total CPU across processes. See the
[document benchmark](PROFILE_DOCUMENTS.md) for RSS and rendered DOCX results.

The original trace sampled canvas pixel reads and drawing. The editor
previously scanned every JPEG for transparency, and re-encoded the first
layer when committing the second. JPEG inputs are opaque. For other formats
the alpha check stays in place. A command now shares encoded layer bytes
by source ID, requested dimensions and quality, with FIFO eviction at 16 MiB.
The snapshot still rebuilds from pristine input and reopens for validation
at every commit. This preserves undo and avoids leaving old artwork behind.
The target-size PDF engine already shares an analysis session by input
identity and uses a learned size estimate. No new full-document raster path
or quality reduction was added.

## Browser exports

Run `node --import tsx scripts/profile-media.ts` as described in
[the fixture and validation notes](PROFILE_MEDIA.md). Three runs each.
Values are milliseconds. The resize baseline is the verified rerun.

| Workload | Before median | After first | After repeat 1 | After repeat 2 | After median | CPU before / after | Output bytes |
|---|---:|---:|---:|---:|---:|---:|---:|
| PNG to WebP | 1499 | 1592 | 947 | 468 | 947 | 1818 / 966 | 239240 |
| 9.23 MB synthetic JPEG | 29386 | 24552 | 28498 | 29212 | 28498 | 34686 / 36511 | 5179486 |
| 20 JPEGs to WebP | 3520 | 3175 | 2045 | 2072 | 2072 | 6606 / 4455 | 2298170 |
| Resize 50 | 6255 | 10576 | 7377 | 4602 | 7377 | 13834 / 13932 | 2248492 |
| Background removal | 7837 | 6638 | 3981 | 3466 | 3981 | 9717 / 5081 | 23961 |
| WAV to MP3 | 531 | 3560 | 287 | 285 | 287 | 1010 / 690 | 33062 |

All 18 post-change requests exported and verified, including the 150 resized
files. Aggregate byte counts match the earlier outputs. This checks format,
dimensions and the subset-specific assertions, not perceptual equality.
The resize median regressed and JPEG CPU time increased. Background and
audio already reused their engines, so large differences there also indicate
substantial environmental variance. A natural 10 MB photograph and physical
mobile hardware remain unmeasured.

The assistant admits at most two image jobs across workflows. Missing device
hints and mobile user agents select one. Compressed size and estimated pixel
storage constrain concurrent work. Files above 4 MiB and non-image tasks
take exclusive admission. Single requests have bounded priority over batches.
The budget is an estimate, not a cap on browser memory. Small image workers
expire after 30 seconds. Neither repeat created any workers for PNG, batch
conversion or resize. The large JPEG still used a fresh worker. Cancelled
requests cannot cancel a later lease. Document stages share immutable file
reads within the stage. Validation now sniffs output bytes directly.

## Codec comparison

`node scripts/profile-png.mjs` compares identical 768 × 512 opaque pixels.
The script decodes every PNG and verifies dimensions and every RGBA byte.
Chromium exposed WASM SIMD, no WebGPU adapter and no cross-origin isolation.
There was no thread-pool or GPU run. The JavaScript candidates use unfiltered
PNG rows with fflate. OxiPNG is the installed single-threaded Rust/WASM
implementation at level 1. The canvas upload took 2.8 ms.

| Encoder | Init ms | First ms | Repeats ms | Bytes |
|---|---:|---:|---:|---:|
| Canvas | 0 | 80.5 | 76.5, 78.8 | 1045707 |
| JavaScript level 6 | 28.1 | 416.9 | 393.3, 370.2 | 1169855 |
| JavaScript level 1, module cached | 0.5 | 306.4 | 293.4, 230.3 | 1172146 |
| OxiPNG | 38.4 | 572.5 | 334.7, 323.4 | 807395 |

The WASM binary was 164172 bytes. The bundled JS module was 13251 bytes.
Native encoding was fastest here. The existing optional OxiPNG path earned
its cost in size. This one fixture cannot determine defaults for transparency,
photos, OCR, other browser engines or slower devices.

## Language and planning

`node --import tsx scripts/profile-language.ts` measures interpretation
including plan validation. The compiler timing is a separate call on the
accepted plan. Each row has one first observation followed by 100 repeats,
in one Node process with a previous compression request prepared first.
These are not process startup measurements. All times are milliseconds.

| Request | Before first | After first | Before median / p95 | After median / p95 | Compile median before / after |
|---|---:|---:|---:|---:|---:|
| Simple | 16.58 | 7.63 | 1.84 / 11.53 | 1.93 / 4.50 | 0.10 / 0.11 |
| Complex | 25.02 | 31.49 | 3.83 / 31.18 | 4.26 / 10.13 | 0.29 / 0.35 |
| Mention | 52.05 | 27.75 | 1.87 / 17.29 | 1.99 / 3.54 | 0.07 / 0.08 |
| Revision | 24.44 | 24.51 | 0.61 / 3.39 | 0.69 / 1.90 | 0.09 / 0.10 |

All four warm medians increased slightly. They still meet the latency
goals. Timing does not measure correctness. See [the held-out results](HOLDOUT.md).

## Visible response and engine stages

Run `node --import tsx scripts/profile-response.ts http://127.0.0.1:3119/`
against the production server. This additional post-change probe ran while
other browser tests were active. The original composer-clear probe did not
produce a reliable baseline. Here the clock starts on Enter and records
the first animation frame with a laid-out job status. It is a proxy for
visible feedback, not a compositor measurement. The alpha PNG fixture
took 416 ms from file selection to visible dimensions.

| Event in ms after Enter | First | Repeat 1 | Repeat 2 |
|---|---:|---:|---:|
| Status frame | 63 | 42 | 37 |
| Worker created | 151 | reused | reused |
| Decode begins | 523 | 70 | 59 |
| Resize begins | 551 | 83 | 67 |
| Encode begins | 609 | 90 | 70 |
| Validate begins | 1429 | 230 | 189 |
| Worker result | 1446 | 242 | 216 |
| Download button observed | 1667 | 365 | 353 |

Worker construction to the first progress message took 372 ms on the
first run. Encoding including any lazy codec initialization took 820, 140
and 119 ms. Click through reading the downloaded bytes took 3609, 1114
and 1017 ms. That last interval includes Playwright and disk I/O. All
three exports decoded with the source dimensions. These numbers do not
isolate browser download preparation, WASM initialization or serialization.

## Verification record

- `node node_modules/vitest/vitest.mjs run --maxWorkers=1` passed 903 tests
  across 27 files with native process access. The restricted run had hit a
  five-second timeout on the nested Form XObject fixture. The unchanged
  three-test PDF file passed in isolation as well. The final focused rerun
  passed 330 tests across six files.
- Chromium via Playwright with one worker passed all 28 checks in
  `assistant.spec.ts`, `live.spec.ts` and `attachment-mentions.spec.ts`.
  The final build rerun of `attachment-mentions.spec.ts` and
  `pdf-pipelines.spec.ts` passed 20, with one skip for the unavailable
  FILEFORGE_TEST_ADVERTISEMENT input. The two runs overlap. They do not
  constitute a run of every browser spec.
- [Attachment exports](REGISTRY_EXPORTS.md) verified downloads for 71/71
  command-capable operations. Direct PDF text editing and sheet organization
  directed the user to manual tools. The quoted PNG regression checks RIFF
  length, WEBP signature, full decoding, dimensions and byte-exact undo.
- `node --import tsx scripts/test-mcp.ts` passed stdio and HTTP.
  `node --import tsx scripts/test-security.ts` verified PDF encryption,
  permissions, wrong-password rejection and authorized unlock.
- ESLint, TypeScript without emit, the installed Next.js production build
  and the staged diff whitespace check passed. The build used the existing
  local assets. No deployment or external service was involved.
