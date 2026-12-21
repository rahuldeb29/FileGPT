# Compression measurements

## Workspace acceptance checks

Playwright submitted the four reported English requests on a local production build, using synthetic files and a single Chromium worker. Times include the workflow and UI on a busy Windows machine. A, B and D end when download becomes available. C includes downloading. These times are unsuitable for isolating codec speed.

| Request | Mode | Limit | Download bytes | Elapsed ms |
| --- | --- | ---: | ---: | ---: |
| A, identify pictures by colour | Instant | 700 KiB | 670,164 | 20,008 |
| B, identify pictures by filename | Instant | 700 KiB | 670,164 | 18,736 |
| C, keep the picture looking good | Instant | 300 KiB | 288,447 | 10,513 |
| D, identify pictures by ordinal | Live | 700 KiB | 670,164 | 28,408 |

On the final local build, A, B and D each yielded 670,165 bytes and took 19,838, 17,652 and 21,822 ms respectively. C yielded 288,447 bytes in 8,514 ms. All four download and status checks passed again.

The three PDFs showed the requested 700 KB while processing and completed with the on-screen byte count matching the download. Each reopened with six pages. The content streams retained the four native text markers in order, with a blue image at page 2 and a red image at page 5 confirmed by decoded channel values. The JPEG decoded in full with a 4:3 aspect ratio. These checks do not establish subjective image quality. A separate 2 KiB miss retained a smaller, valid but over-limit PDF and displayed the unmet target with a download option at 390×844.

## Earlier engine benchmarks

Run `node scripts/bench-compression.mjs` and `node scripts/bench-codecs.mjs` from the repository root with the local fixtures and Playwright Chromium installed. An optional filename regex selects cases. The harness bundles the real workers in memory, intercepts every request locally and saves outputs under `test-results/compression-after`. Baseline used 2375f09 with the benchmark harness. Balanced settings and KiB limits were held constant. The two large JPEGs were rerun after tuning the second probe.

One Windows run per configuration. Cold starts a worker and warm repeats the same workload on it, including transfer and final serialization. The batch is three sequential copies in one worker to isolate encoding cost. Rate 4 uses Chromium CPU throttling, a mobile proxy that may not slow all worker code proportionately. Other checks overlapped some runs. Timing is noisy and neither CPU setting predicts a physical phone. Compare attempts and output alongside latency.

| Rate | Fixture | Limit KiB each | Input → output bytes | Saved | Cold ms before → after | Warm ms before → after | Calls before → after cold / warm | Quality |
|---|---|---:|---|---:|---|---|---|---|
| 1 | batch.jpeg | 130 | 1956111 → 386928 | 80.2% | 12366 → 7562 | 9636 → 6971 | 18 → 9 / 9 | 67 |
| 1 | resume.pdf | 20 | 9603 → 9603 | 0.0% | 611 → 1101 | 25 → 12 | 0 → 0 / 0 | — |
| 1 | mixed.pdf | 110 | 665770 → 108226 | 83.7% | 4737 → 4759 | 5175 → 577 | 7 → 5 / 0 | 56 |
| 1 | slides.pptx | 180 | 706034 → 173435 | 75.4% | 3713 → 3668 | 3005 → 524 | 3 → 2 / 0 | 65 |
| 1 | report.docx | 60 | 52036 → 45739 | 12.1% | 1419 → 2330 | 561 → 226 | 1 → 1 / 0 | — |
| 1 | 5.jpeg | 350 | 4762074 → 352956 | 92.6% | 18384 → 13192 | 13998 → 11689 | 6 → 4 / 4 | 34 |
| 1 | 10.jpeg | 600 | 9840997 → 611221 | 93.8% | 57502 → 33921 | 56470 → 36987 | 12 → 5 / 5 | 32 |
| 1 | alpha.png | 1900 | 6682427 → 1784250 | 73.3% | 7069 → 8651 | 6159 → 6830 | 2 → 2 / 2 | — |
| 1 | scan.pdf | 100 | 4780160 → 101088 | 97.9% | 20087 → 5654 | 18343 → 94 | 18 → 10 / 0 | 39 |
| 4 | batch.jpeg | 130 | 1956111 → 386928 | 80.2% | 15496 → 4564 | 14799 → 3945 | 18 → 9 / 9 | 67 |
| 4 | resume.pdf | 20 | 9603 → 9603 | 0.0% | 857 → 662 | 42 → 10 | 0 → 0 / 0 | — |
| 4 | mixed.pdf | 110 | 665770 → 108226 | 83.7% | 7818 → 2949 | 6045 → 236 | 7 → 5 / 0 | 56 |
| 4 | slides.pptx | 180 | 706034 → 173435 | 75.4% | 3762 → 1539 | 2838 → 138 | 3 → 2 / 0 | 65 |
| 4 | report.docx | 60 | 52036 → 45739 | 12.1% | 1625 → 1425 | 691 → 154 | 1 → 1 / 0 | — |
| 4 | 5.jpeg | 350 | 4762074 → 352956 | 92.6% | 16262 → 12207 | 21663 → 10736 | 6 → 4 / 4 | 34 |
| 4 | 10.jpeg | 600 | 9840997 → 611221 | 93.8% | 92864 → 31476 | 82663 → 29891 | 12 → 5 / 5 | 32 |
| 4 | alpha.png | 1900 | 6682427 → 1784250 | 73.3% | 16476 → 17535 | 13556 → 21321 | 2 → 2 / 2 | — |
| 4 | scan.pdf | 100 | 4780160 → 101088 | 97.9% | 30176 → 10751 | 29538 → 271 | 18 → 10 / 0 | 39 |

## Timing details

The JSON lines include bitmap decode, codec, WASM instantiation (inside codec), worker startup and messaging overhead, and maximum interval between 16 ms main-thread ticks. Document serialization and validation are included in total time. The harness excludes browser download UI and does not separately time browser disk writes. Peak observed Chromium process working sets were about 569 MiB before and 624 MiB after. These are process snapshots, not isolated per-job allocations. The worker bounds its decoded media and output cache to 40 MiB between probes and the client expires the idle worker after 30 seconds. No peak memory improvement is claimed.

Rate 1 curve / preview / repeated preview in ms went from 4223 / 2344 / 2792 to 5695 / 2127 / 146. Worst observed tick gap went from 275 to 66 ms.

Rate 4 curve / preview / repeated preview in ms went from 10020 / 4562 / 4886 to 3478 / 1292 / 107. Worst observed tick gap went from 150 to 324 ms.

The JPEGs were calibrated from the local photo fixture. The PNG has uniform fractional alpha, the scan proxy is a two-page photo PDF and the 50-page file reuses a photo resource. All nine outputs met the selected limits. JPEG, PNG and PDF hashes matched baseline. The PNG decoded to alpha 140. All 53 PDF pages retained text operators. The 61 PPTX and 20 DOCX entries matched baseline after decompression, including media. Source XML was unchanged. ZIP container timestamps can differ.

## Codec comparison

768 × 512 RGB fixture at nominal quality 80 where applicable. Each row reports milliseconds, bytes and RGB PSNR in dB. Quality scales are codec-specific. The native JPEG path is opt-in for Fast. Balanced retains the jSquash encoders. OxiPNG was measured in the transparent PNG workload.

| Encoder | ms | bytes | dB |
|---|---:|---:|---:|
| Chromium JPEG | 35 | 80607 | 28.66 |
| Sharp JPEG | 22 | 80115 | 28.66 |
| Sharp MozJPEG | 233 | 60142 | 28.05 |
| Chromium WebP | 184 | 89006 | 29.92 |
| libwebp | 225 | 89032 | 29.93 |
| AVIF via Sharp / AOM | 518 | 131751 | 33.71 |
| libimagequant | 6912 | 215014 | 32.09 |
| Sharp PNG | 108 | 1049331 | lossless |
| Chromium PNG | 48 | 1045707 | lossless |

Standalone libjpeg-turbo and libavif builds were unavailable for an isolated comparison. No extra codecs, external services or Rust port were added. The worker benchmark excludes playback. Live compression progress is event-driven and replay reads history without re-encoding.
