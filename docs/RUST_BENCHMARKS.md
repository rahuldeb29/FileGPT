# Phase 4 measurements, 27–28 December 2026

## 29 December continuation

Node 22.18.0, Chromium 159.0.8154.6, Windows. Local results with competing
jobs and variable scheduling. Timings are observations on these fixtures.
No production default changed.

### Checked exports

| Workload | Evidence |
| --- | --- |
| 1600 × 1100 RGBA quarter-turn, initial Rust → direct | Warm median 20.04 → 10.07 ms, linear 22,347,776 → 15,269,888 B |
| 1200 × 850 crop and rotate from the same photo | Warm median 15.83 → 6.77 ms, linear 16,449,536 → 12,320,768 B |
| 20 copies of a photo in 13,215,327 B PPTX | 1 encode per pass, 19 duplicate parts removed, 185,575 B output, 748 / 425 / 468 ms |
| Six stored CSVs in a 12,979,750 B ZIP | Verified 12,979,152 B per pass. Scratch copies went from six to zero, linear 16,384,000 → 14,155,776 B |
| Forward/reverse text and photo DOCX plus report | Five packages opened independently, 11 Word pages rasterized and checked |
| Shared PDF masks | 3 fixtures × 3 pages × 2 levels with identical PDF.js RGBA after compression |

The geometry harness includes both boundary copies for both versions and
checks every pixel against Sharp. The actual browser encoder can borrow the
output. Reproduce with `node scripts/profile-geometry.mjs <initial-image.wasm>`
using the image from 0664cc3. For ZIP run `node scripts/profile-zip.mjs rust --stored`
and optionally set ZIP_MODULE to the previous binary. Initial stored-entry
timings overlapped heavier work, so the two runs cannot isolate a speedup.
Neither archive extraction nor the Office reader transfers the source file.
The duplicate deck has one visible placement. Other tests vary cropping,
rotation, placement, links and coding levels in an editable three-slide deck.

### Large PDFs

Run `node --expose-gc --import tsx scripts/profile-pdf-resources.ts 1 250 split`
with 10, 50, 100 and 250. Each fresh process builds a seeded 200-page PDF
with distinct grayscale charts and a common logo. The timer covers splitting
into eight 25-page documents. Verification reopens every page and checks
the rotation, chart and logo digests, ordering and unchanged input. RSS
includes the runtime and remaining fixture allocations. No P95 from one run.

| Input B | Wall ms | Process CPU ms | Start RSS B | Sampled peak RSS B | Total output B |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 9,976,535 | 622 | 1343 | 140,062,720 | 153,698,304 | 11,012,952 |
| 50,008,929 | 741 | 1344 | 200,404,992 | 268,980,224 | 51,045,312 |
| 99,895,928 | 1289 | 1953 | 309,858,304 | 442,585,088 | 100,932,328 |
| 249,747,160 | 3951 | 3828 | 605,577,216 | 894,746,624 | 250,783,544 |

All four yielded 208 image streams, one copy of the logo per output.
This is a Node split test. Browser limits, scan recompression and mobile
peak memory require separate measurements.

### Distributed assets

| Independent release module | Raw B | Gzip B | Brotli B |
| --- | ---: | ---: | ---: |
| Image | 71,357 | 26,982 | 22,476 |
| Compression | 128,968 | 60,189 | 52,521 |
| Mask | 18,650 | 7,899 | 6,797 |

The image and compression binaries grew compared with 0664cc3. The new
mask binary is loaded only by the opted-in segmentation worker. See
[memory observations](RUST_MEMORY.md) for measurement boundaries.

## Resumed measurements

Local 0664cc3 plus recovered changes, Node 22.18.0 and Chromium 159.0.8154.6.
Other jobs overlapped. Historical tables below are unchanged.
Run `node scripts/mask-assets.mjs` then `node scripts/profile-mask.mjs`.
100 alternating kernel comparisons checked all planar floats and matte bytes.
JS first / warm median / warm P95 were 94.6 / 38 / 47.8 ms and Rust
12.6 / 4 / 5.5 ms. Rust setup took 57.7 ms. Linear length stayed at
2,818,048 bytes. This excludes ONNX, compositing and export.

`node scripts/profile-zip.mjs` extracted 8 CSV files (5,567,302 bytes
compressed, 17,305,536 expanded) six times per process with full byte checks.
fflate first / warm median 503.4 / 224.8 ms, Rust 302.6 / 233.7 ms
plus 3.84 ms setup. Process CPU 1969 / 1484 ms, peak RSS 185,495,552 /
187,047,936 bytes respectively. Rust linear length held at 8,912,896.
This decoder-only comparison does not support changing the default.

**Decision.** Keep the existing engines as defaults. Chromium resampled
faster on isolated fixtures. The 50-image export stayed slower, produced
larger JPEGs and added copy traffic. Firefox also favored Canvas. GZIP
was close to native once warm and paid an extra startup cost.

Measurements below used Windows, Ryzen 7 3700U, eight logical threads,
14,974,476,288 bytes RAM, Chromium 159.0.8154.6 and Sharp 0.35.6 unless
specified. Same-machine runs were sequential, with varying background
load and no thermal controls. Small samples do not justify P95 or strong
speedup claims. [Existing profiles](PERFORMANCE.md) use other builds and
in some cases other counters. See [architecture and reproduction](RUST.md).

## Production assistant

Instant mode, 480 × 360 generated JPEGs, 320 × 240 output, quality 85,
progressive MozJPEG. The 50 source files total 5,771,493 bytes, SHA-256
`360212d47d2581ce362fbf6715cede169b93436e8d73c9a712312a07ccd28ad6`.
The 100 total 11,543,277 bytes, SHA-256
`52fb96d5c0ded5a481fa73e23945ad0fc41c7657c92434d2bc16fe41186b9524`.
Each timed run was followed by independent download and Sharp checks.
The first run in a group starts with a fresh page. Workers can expire
between runs while checking downloads. First-run time is not module
startup alone.

| Path | Elapsed ms in order | Median ms | Total output bytes per run |
| --- | --- | ---: | ---: |
| Original runtime, 50 | 4115, 3593, 4068 | 4068 | unrecorded here |
| Instrumented Canvas, 50 | 4129, 4129, 5766 | 4129 | 2,248,492 |
| Reusable Canvas, 50 | 4239, 6401, 5231 | 5231 | 2,248,492 |
| Initial Rust, 50 | 5269, 4218, 5743 | 5269 | 2,325,510 |
| Optimized Rust, 50 | 5282, 3597, 4210 | 4210 | 2,325,510 |
| Optimized Rust, 100 | 8324, 7782, 9577 | 8324 | 4,649,657 |

Original build `7hAJ7asJQRCNnNJYPGkCY` at ef819f3 did not reproduce the
earlier 6–7 second slowdown. Canvas and reuse produced identical digests.
The optimized and initial Rust digests also matched each other. The three-way and optimized groups each
validated 450 downloads without a failure. These profiles preceded the
GZIP worker wiring and the final upscale queue estimate.

In the last optimized 50 run the workers spent 5,455.5 ms encoding,
347 ms rendering including 167 ms in Rust. Worker sums overlap in wall
time. In the first run two module loads summed to 99.9 ms. The second
run had zero cold instances. On a transparent PNG to 160 × 100 WebP the
two-stage job used two decodes and encodes, the fused job one of each,
plus normal export validation. A single Chromium pair took 1,559 and
1,492 ms respectively. Both exported transparent files. This proves
fewer passes on that route, with insufficient evidence of a latency win.

### Matched 100-image repeat on 28 December

Build `hM7y4q0HUgx1SqBty-cVb` used the worker code at 0664cc3, before
the direct crop/turn optimization. One earlier attempt finished the
baseline but timed out waiting for the next page to become drop-ready.
It is excluded from this separate comparison. Each row used a new Chromium
process with the same production server, hardware, inputs, settings and
validation. Set IMAGE_TRIALS to one value per invocation of
`npx tsx scripts/profile-media.ts resize100` in the order below.

| Engine | Elapsed ms in order | Median ms | JPEG bytes per batch |
| --- | --- | ---: | ---: |
| baseline | 16682, 9873, 7755 | 9873 | 4,497,751 |
| reuse | 7847, 11796, 10497 | 10497 | 4,497,751 |
| rust | 14176, 17751, 7897 | 14176 | 4,649,657 |

All 900 downloads were checked. Every run had 100 distinct files. The
two Canvas variants had identical aggregate output digests, and all Rust
runs matched the earlier Rust digest. Resource Timing showed 319,230
script bytes at readiness and zero WASM requests for each path. Each
Rust run copied 69,120,000 input and 30,720,000 output bytes at the
boundary. The last run spent 10,222 ms in JPEG encoding across workers
and 252 ms in Rust computation. Other local work, including compilation,
overlapped parts of the comparison. The large run-to-run spread limits
causal interpretation. The measured result does not support switching
the default. A repeat with randomized order and idle host is warranted.

## Resampling in a browser page

Five repetitions per path, actual worker functions bundled in a page,
in-memory responses and no final codec. Times include the bridge and
readback. PSNR in dB uses premultiplied RGBA against Sharp Lanczos3.
A closer filter match is expected from Lanczos3. This does not establish
perceptual quality, OCR accuracy or general file fidelity.

| Source → target | Canvas median ms | Reuse ms | Rust ms | Canvas / Rust PSNR |
| --- | ---: | ---: | ---: | ---: |
| Photo enlarged to 3000 × 2000 → 900 × 600 | 168.2 | 167.0 | 103.4 | 36.39 / 55.01 |
| Text 1000 × 650 → 600 × 390 | 19.9 | 21.9 | 14.7 | 31.46 / 62.54 |
| Alpha 720 × 480 → 360 × 240 | 10.6 | 10.0 | 8.2 | 49.28 / 50.30 |

First photo calls were 191.7 ms Canvas and 152.5 ms Rust. Edge
159.0.4402.78 ran all three fixtures, Rust photo median 117.1 ms.
Firefox 159.0 ran them too, with photo medians of 43 ms Canvas and
256 ms Rust. Windows Playwright WebKit lacked OffscreenCanvas on this
path. No physical Safari, iOS or Android result is inferred. Browser
microbenchmarks do not substitute for worker and app compatibility tests.

## GZIP extraction

Chromium page, 120,000 generated CSV rows, 712,194 compressed bytes,
2,163,192 expanded bytes. Every decoded byte matched on every pass.
Module loading is timed separately over local intercepted requests.
These are decoder calls, excluding assistant and worker creation.

| Decoder | Setup ms | First ms | Median next five ms |
| --- | ---: | ---: | ---: |
| fflate | 14.7 | 81.6 | 34.1 |
| DecompressionStream | 0 | 23.4 | 23.9 |
| Rust flate2 | 16.0 | 39.8 | 22.7 |

Rust linear memory was 10,551,296 bytes. A single-use document worker
cannot amortize repeated calls across jobs. No cross-browser or
end-to-end compression speedup is established.

## Exact pixel transforms in Node

The [memory comparison](RUST_MEMORY.md#equal-scale-crop-and-rotation-28-december)
uses two WASM modules in Node 22.18.0. The timer includes one input copy,
the transformation and one output copy. It excludes startup, the codec and
Sharp verification. These are separate from Chromium worker timings.

| Operation | Previous first / warm median ms | Direct region first / warm median ms |
| --- | ---: | ---: |
| 1600 × 1100 quarter-turn | 126.6 / 42.2 | 65.9 / 36.0 |
| 1200 × 850 crop then quarter-turn | 58.1 / 18.3 | 22.1 / 14.5 |

Each warm median uses five calls. To reproduce, export the image module
from 0664cc3 to a temporary path and supply that path as the argument to
`node scripts/profile-geometry.mjs`. Without an argument the script tests
the current manifest alone.

## Payload and initial load

| Release module | Raw bytes | gzip | Brotli |
| --- | ---: | ---: | ---: |
| Image at 0664cc3 | 69,339 | 26,275 | 21,966 |
| Image with direct crop and turn | 69,803 | 26,520 | 22,291 |
| Compression | 126,415 | 58,580 | 50,974 |

These are Node compression estimates, not CDN transfer measurements.
At drop readiness the instrumented three-way build transferred 319,195
script bytes and the optimized image build 319,225 via Resource Timing.
No WASM was requested at that point. An older CDP figure of 418 KiB is
not directly comparable. No matched pre-migration homepage performance
claim is supported.

## Reproduce

Run a production build on 127.0.0.1 port 3120. Set IMAGE_TRIALS to
`baseline,reuse,rust` in the shell running the media script. PROFILE_URL
can point at a different local port. Install the indicated Playwright
browsers before the page probes.

```sh
npx tsx scripts/profile-media.ts resize50 resize100
node scripts/profile-resample.mjs chromium
node scripts/profile-resample.mjs msedge
node scripts/profile-resample.mjs firefox
node scripts/profile-inflate.mjs
node scripts/profile-geometry.mjs
```

[Memory measurements](RUST_MEMORY.md) include the sampling limitations.
[Open work](../TASKS.md) includes the rest of the benchmark matrix. The
[existing document profile](PROFILE_DOCUMENTS.md) remains a baseline.
There is no new Rust PDF fusion or PDF-to-Word fidelity result.
