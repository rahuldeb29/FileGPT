# Structure-aware processing in FileGPT

This pass continues `4c7e218` and the local implementation on
`intelligent-workspace`. All processing runs on the user's machine. No
server receives source files. The original files remain available to undo
or retry a job.

## What transfers from MapSynth

[MapSynth](https://github.com/xirtus/Mapsynth) synthesizes material maps.
Its [fitter](https://github.com/xirtus/Mapsynth/blob/main/src/fit.rs)
uses colour clusters, a search over starting presets, low-resolution
coordinate search and a final full-resolution fit. Its
[calibration](https://github.com/xirtus/Mapsynth/blob/main/src/calib.rs)
stores quantile curves and colour gains. Its
[tracer](https://github.com/xirtus/Mapsynth/blob/main/src/trace.rs) separates
outlines and coarse colour meshes from grain. The
[noise functions](https://github.com/xirtus/Mapsynth/blob/main/src/noise.rs)
generate tileable detail. Its [A/B harness](https://github.com/xirtus/Mapsynth/blob/main/src/ab.rs)
compares properties including brightness and slope spectra, colour and
direction. Similar distributions can describe two pages with different
numbers. For documents, the verification step must compare the content.

We used three ideas. Estimate suitability cheaply, try a small representation
with an explicit decoder, and measure the result against a standard encoder
on the same input. For example a repeated tile is useful if every repetition
matches, including the last partial one. A gradient is a prediction. Any
mismatch needs a correction or disqualifies the candidate. We excluded
invented texture, generative reconstruction, OCR-based replacements and
lossy symbol substitution.

No MapSynth code, presets or assets were incorporated. The
[Mozilla MPL 2.0 FAQ, questions 8–11](https://www.mozilla.org/en-US/MPL/2.0/FAQ/)
describes file-level obligations, including retaining notices and making
covered source and modifications available to recipients of distributed
executables. Revisit those obligations before importing any covered files.

[VisionCortex VTracer](https://github.com/visioncortex/vtracer) and its
[Rust API](https://docs.rs/vtracer/latest/vtracer/) offer colour-region
segmentation, curve fitting and palette adjustment. We reviewed the API
without adding a dependency or measuring VTracer throughput. Smoothing or
quantization can remove a one-pixel mark. FileGPT's small exact candidate
generator uses opaque rectangular runs and transparent black, groups paths
by colour and recognizes repeated tiles and axis-aligned ramps. It does
not trace arbitrary curves. An independent rasterization must still match.
The public image registry accepts PNG, WebP and JPEG, so SVG remains a
measured internal candidate. No request for a raster download can return SVG.

## Applied techniques

- [History and reuse](STRUCTURE_HISTORY.md) describes immutable inputs,
  versioned operations, checkpoints and on-demand reads. Exact generated
  files remain available even when rerunning a codec could differ.
  Identical images can share byte arrays for one inspection or restoration.
  [BLAKE3](https://github.com/BLAKE3-team/BLAKE3) is a candidate for
  long-lived indexes. Current short-lived buckets use cheap fingerprints
  followed by exact byte equality. A hash alone never authorizes a merge.
  This avoids another module and full-input hash on every small job. No
  comparative hash throughput measurement was made.
- [Office](STRUCTURE_OFFICE.md) covers unchanged ZIP entries, alias checks,
  reader and native render validation. Trials use `filegpt.zipTrial=rust`.
  Keep this opt-in because preserving the original DEFLATE representation
  can produce a larger package than a fresh encode.
- [PDF](STRUCTURE_PDF.md) covers resource identity and rendered controls.
  [ITU-T T.44](https://www.itu.int/ITU-T/recommendations/rec.aspx?lang=en&rec=7457)
  describes separating continuous colour information from fine detail with
  selectors. The implemented lossless subset packs exact palette selectors
  for eligible RGB streams. It does not segment continuous-tone backgrounds
  into separate photographic layers. Keep these, OCR, stamps and signatures
  intact. A full mixed-raster encoder needs further quality and readability
  testing.
- The fitted PDF viewer shares the open PDF.js document and reads its page
  count directly. It no longer opens another organizer document and visits
  every page to get dimensions. The rail uses one active paint, an observed
  viewport with a 180 CSS pixel margin, and at most 210 pixels per thumbnail
  axis. Leaving the margin releases the canvas and cancels obsolete work,
  except for up to two recent image placements kept current during playback.
  Page changes and zoom also cancel stale paints. Composer image thumbnails
  request a device-scaled side of at most 160 pixels. Browser decoders may
  still decompress the whole source internally. The full-size comparison
  viewer does not implement region decoding or tiled zoom.
- The data worker uses the existing Papa parser in chunks of 262,144 UTF-16
  code units for CSV-to-JSON, delimiter conversion and cleaning. Partial rows
  carry over, and duplicate detection spans the whole input. The input text,
  completed output, exceptionally long records and deduplication keys still
  consume memory. This is bounded row processing, not streaming file I/O.

## CSV measurements

Single paired Node 22.18 runs on the same 100,000 multiline Unicode records.
Use `node --expose-gc --import tsx scripts/profile-data-stream.ts tsv 100000`
and repeat with `clean` and `csv`. The benchmark independently constructs the
expected output digest and verifies the source did not change.

| Operation | Peak process RSS in bytes, prior → current | Wall ms, prior → current | Output bytes |
| --- | ---: | ---: | ---: |
| CSV to TSV | 175,398,912 → 151,756,800 | 727 → 701 | 3,400,016 |
| CSV clean | 171,917,312 → 133,414,912 | 1,052 → 595 | 1,200,011 |
| CSV to JSON | Current 148,070,400 | Current 588 | 8,400,003 |

These peaks include Node and the fixture. Machine load varied. A timing
difference on a single file does not predict the speed of other workloads.

## Image selection and actual measurements

Set `sessionStorage.setItem("filegpt.imageTrial", "rust")` in a local
tab before invoking the assistant. Clear the key to end the trial.
Optimized PNG conversion, resizing and target search compare the standard
OxiPNG result against an exact indexed PNG before evaluating the byte
target. The fast preset skips the trial. So do frames larger than 4,194,304
pixels (524,288 on constrained devices). A palette scan stops at 257 colours.
A smaller candidate must pass browser decoding and an RGBA comparison.
The processing queue accounts for Rust work and only compiled structure
code is cached. Encoder inputs and candidate buffers live for a single job.
Browser rendering can discard hidden RGB before encoding. The exactness
claim starts at the RGBA input to the encoder, not the source file's
bitstream, colour profile or metadata.

The independent profile uses the actual WASM encoders and Sharp for decoding.
Run `node scripts/profile-structure.mjs .model-cache/shots/desk-tools.png`
from the root, or supply another screenshot. The optional screenshot was a
1440 × 900 capture of the application. The logo and photo are local fixtures.
The other graphics and the noise control are generated deterministically.
We added the weave after a palette sweep found a case where indexing wins.
It is a positive regression case, not a random sample of user content.

| Frame | Exact OxiPNG B | Selected PNG B | Lossless WebP B | JPEG 85 B | JPEG SSIM | SVG B and exactness |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Logo | 148,945 | 148,945 | 97,682 | 22,367 | 0.9973 | Rejected |
| Diagram | 276 | 276 | 98 | 4,318 | 0.9994 | 515 exact |
| Illustration | 21,383 | 21,383 | 10,268 | 17,255 | 0.9992 | Rejected |
| Checkerboard | 534 | 534 | 116 | 45,935 | 0.9993 | 316 exact |
| Weave | 314 | 294 | 230 | 4,202 | 0.9885 | 8,843 exact |
| Ramp | 2,399 | 2,399 | 736 | 10,755 | 0.9985 | 303 mismatched |
| Two-axis plane | 2,813 | 2,813 | 292 | 11,293 | 0.9974 | Rejected |
| Photo | 2,187,861 | 2,187,861 | 1,756,010 | 314,782 | 0.8215 | Rejected |
| Noise | 922,223 | 922,223 | 921,680 | 263,104 | 0.9625 | Rejected |
| Screenshot | 74,784 | 74,784 | 43,072 | 127,331 | 0.9963 | Rejected |

All selected PNG and lossless WebP frames matched every RGBA sample.
The former OxiPNG alpha optimization changed RGB in 166,585 fully transparent
logo pixels. Disabling it cost 5,852 bytes for that frame. JPEG compares
against the same frame flattened on white. Scores are mean block SSIM on
8-bit luma using 8 × 8 windows. JPEG, WebP and SVG are comparisons only
for PNG requests. None of the exact SVGs beat both lossless formats.
The PNG trial added 1.22–46.13 ms and 1,572,864–6,356,992 bytes of
structure linear memory on these fixtures, excluding compilation. Peak
process memory was not measured in this image harness. One saving in ten
and a larger working set do not justify enabling the trial by default.

## Model and residual experiment

`filegpt-structure` makes 32 × 32 tile hints for flat colour, line art,
text, scans, gradients, photographic detail, noise, transparency and adjacent
repetition. They describe image statistics and are not OCR. SVG admission
uses these hints, then checks exact geometry and a byte cap. The PNG
encoder instead uses exact palette cardinality directly.

The internal FSR2 experiment fits an exact repeated tile up to 4,096 pixels
or a four-corner bilinear predictor. It records dimensions, parameters,
error policy and a decoded CRC. It compresses the tile once or stores
zlib-compressed wrapping differences from the predictor. An exact model
needs no difference stream. A strict decoder checks bounds, stream lengths
and the CRC. Benchmark mode can explicitly request RGB error 1–4 with
exact alpha. The browser never requests this and no proprietary download
is exposed.

| Frame | Exact packet B | Packet plus WASM B | Encode / decode ms | RGB error ≤2 packet B | Bounded SSIM |
| --- | ---: | ---: | ---: | ---: | ---: |
| Logo | 168,658 | 299,029 | 121 / 56 | 84,524 | 0.998529 |
| Diagram | 5,557 | 135,928 | 61 / 47 | 5,557 | 0.999954 |
| Illustration | 21,717 | 152,088 | 66 / 47 | 19,190 | 0.999907 |
| Checkerboard | 60 | 130,431 | 7 / 31 | 60 | 1 |
| Weave | 37,819 | 168,190 | 4 / 2 | 10,076 | 0.994013 |
| Ramp | 450 | 130,821 | 6 / 27 | 450 | 1 |
| Two-axis plane | 33 | 130,404 | 39 / 37 | 33 | 1 |
| Photo | 2,977,712 | 3,108,083 | 726 / 178 | 1,809,114 | 0.996533 |
| Noise | 1,055,224 | 1,185,595 | 133 / 43 | 860,068 | 0.999816 |
| Screenshot | 91,355 | 221,726 | 423 / 514 | 81,865 | 0.999264 |

The checkerboard previously used 3,445 packet bytes including its redundant
zero residual. All ten exact reconstructions matched every pixel. Each
bounded decode preserved alpha and met the requested RGB limit. The decoder
column charges the complete raw structure module to each independent exact
file. Add the same 130,371 bytes to each bounded packet. These figures
exclude host glue and the already-installed browser. Even this lower bound
did not beat the best conventional lossless format on these tests.

## Distributed WASM payload

| Lazy module | Raw B | Gzip B | Brotli B |
| --- | ---: | ---: | ---: |
| Image | 73,067 | 27,750 | 23,054 |
| Compression and Office ZIP | 139,242 | 63,504 | 55,481 |
| Foreground mask | 18,650 | 7,899 | 6,797 |
| PDF | 85,152 | 36,154 | 30,618 |
| Structure | 130,371 | 64,163 | 56,042 |

These are the manifest-selected binaries measured by `npm run rust:check`.
Transfer compression depends on hosting. The existing jSquash codecs,
qpdf, PDF.js and ONNX are separate assets.
