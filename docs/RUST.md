# Rust workers in FileGPT

Five modules run locally in browser workers. PDF compression automatically
tries a [lossless indexed scan](STRUCTURE_PDF.md) on eligible streams and
keeps the source if the candidate is unavailable or loses the comparison.
The image, archive, Office and mask trials remain off by default. See the
[representation comparison and binary sizes](STRUCTURE.md),
[Office reader checks](STRUCTURE_OFFICE.md) and
[history storage](STRUCTURE_HISTORY.md).

The image trial compares eligible optimized PNGs with a Rust indexed
candidate. Browser decoding must reproduce the encoder input and the result
must be strictly smaller. SVG and model-plus-residual experiments are
benchmark-only. No new export format is registered.

For ZIP32 (including Office compression) and U²-Net pixels use the session keys
`filegpt.zipTrial` and `filegpt.maskTrial` with value `rust`. Removing
the keys restores normal selection. Check exported contents with the
assistant and `scripts/profile-media.ts background` before promotion.
The 320 × 320 mask module owns one RGBA buffer and three float planes.
ONNX borrows those planes through inference, then scores reuse the first
plane. The worker writes alpha into the RGBA buffer and paints before
the next preparation. The standalone matte survives the next preparation.
The [inventory](ENGINE_INVENTORY.md) maps existing registry entries to engines.
See [measurements](RUST_BENCHMARKS.md) and [open gates](../TASKS.md).

## Try a path

In the same browser tab as the assistant, set either key before submitting
a command. Clear it after the experiment. No file data is stored in the keys.

```js
sessionStorage.setItem("filegpt.imageTrial", "rust")
sessionStorage.setItem("filegpt.gzipTrial", "rust")
// After testing
sessionStorage.removeItem("filegpt.imageTrial")
sessionStorage.removeItem("filegpt.gzipTrial")
```

The image key also accepts `baseline` for instrumented Canvas and `reuse`
for small reusable Canvas surfaces. Unknown values and unavailable storage
keep the established path. This is a developer experiment, with no new
assistant grammar, preference screen, upload service or MCP command.

## Ownership and contracts

- `filegpt-core` defines bounds, typed errors and checkpoints. Native
  callers can cancel at checkpoints. Browser cancellation terminates the
  worker, including synchronous codec work. No shared memory is required.
- `filegpt-image` owns the pixel algorithm. It accepts RGBA8, crops,
  resamples with fast_image_resize, transforms orientation and composites
  on a matte when requested. The image worker requests full-frame Lanczos3
  resize. The document worker can run crop, quarter-turns and both flip
  directions through the same module. The crop tool selects a region on
  a rotated preview. The adapter maps that region back into source pixels
  before Rust reads it. A vertical flip is a horizontal mirror followed
  by two quarter-turns. Equal-scale operations bypass convolution and
  write directly into one destination buffer. An opaque source can skip
  the alpha convolution workspace when resampling.
- `filegpt-wasm` exposes the image ABI. A worker calls `prepare` with
  dimensions, crop, destination, filter, flags and matte. No addresses
  arrive from JavaScript. The worker copies pixels into the returned input
  region, calls `execute`, then obtains a fresh memory view. The asynchronous
  encoder borrows it under an exclusive lease. A second request cannot
  prepare that instance while the lease is live. Release in a finally block.
  Never keep a view across another call that may grow memory. The bitmap
  stays usable for Canvas if the module cannot run. Bound each axis to
  16,384 and the trial's product of maximum axes to eight million pixels.
  The regular input, output and validation limits also apply.
- `filegpt-mask` runs fixed 320 × 320 planar normalization and edge-adjusted
  matte production. `matte_rgba` replaces only alpha after all scores pass
  validation. The worker reuses the small surface across the batch and
  releases the full canvas before checking the PNG. ONNX and Canvas still
  handle model execution and resampling. The trial adds no second model.
- ZIP32 session calls are prepare, input copy, directory preflight and
  one extraction per part. Stored members point inside the checked input.
  Deflated members use the largest necessary scratch allocation. Every
  exposed result is invalidated on the next call that can replace it.
  The Office trial maps stored offsets back into the immutable source
  and copies deflated results. Ordinary archive downloads remain owned.
  Package preparation is shared across levels by input identity, kind and
  opener. A rejected promise cannot poison the next retry.
- In addition to ZIP32, `filegpt-compression` accepts raw Deflate, zlib or
  GZIP, with an encode flag and level. Of these three stream wrappers,
  only GZIP extraction is connected to the assistant.
  flate2's Rust backend reads 32 KiB blocks into bounded output, including
  every GZIP member. The input cap is 16 MiB. Output stops at 32 MiB or
  250 times input above 10 MiB, whichever limit applies first. A rejected
  stream exposes no partial output. Only module unavailability can select
  the existing decoder. The archive engine still handles naming, TAR
  processing and archive checks. Input and output are buffered, so this
  does not provide end-to-end streaming.
- Each instance owns its allocations. The image queue estimates 32 bytes
  per pixel across maximum axes plus three times file size. Unknown dimensions
  use eight million pixels. This limits simultaneous work, without enforcing
  a process RSS limit. Linear memory above 16 MiB gets two seconds of reuse
  after the last successful resize. Above 64 MiB the worker drops its
  reference immediately. Smaller instances follow worker lifetime. Document
  workers release the module with the job. Collection timing belongs to the VM.

## Workflow and codec boundaries

The normal planner resolves file identities, dependencies and output
formats first. In the Rust trial, one PNG resize followed by a lossy JPEG
or WebP save may use one job. Both stages must separately validate. Keep
the intermediate alias, preserve the original for undo and independently
decode the final export. On codec or validation failure replay the separate
stages so a usable intermediate can survive. Cancellation never triggers
replay. Lossy intermediates, lossless WebP, multi-file and longer sequences
use the regular planner.

Keep browser bitmap decoding, Canvas fallback and the specialized
MozJPEG, libwebp and OxiPNG encoders. The measured JPEG encoder dominates
the batch. The existing bounded target-size search samples candidate
qualities and checks actual export size. It stays in TypeScript until
another search or codec demonstrates a quality-preserving gain. PDF,
Office, data, segmentation, media and language engines remain as listed
in the inventory.

## Dependency and runtime choices

The locked [fast_image_resize 5.1.4](https://docs.rs/crate/fast_image_resize/5.1.4)
build enables only RGBA8. Its wasm32 implementation selects Simd128 for
convolution. If the browser cannot compile the module the loader returns
to Canvas. There is no scalar Rust asset or extra feature-detection
download. SIMD versus scalar timing remains open. No threads, shared
memory, cross-origin isolation or GPU are required. The
[upstream release history](https://github.com/Cykooz/fast_image_resize/releases)
includes later versions. This is the tested pin, with no assumption
that another version will have the same toolchain, size or quality.

[flate2 1.1.11](https://docs.rs/flate2/1.1.11/flate2/) uses the Rust
miniz_oxide backend. That keeps this build independent of a C toolchain
for wasm32. Both direct external dependencies are MIT or Apache-2.0.
The distributed [notices](../public/rust/NOTICES.txt) include transitive
and build dependencies. Keep the project's existing encoders for now.
There is no measured advantage here for adding a second decoder stack
or replacing the browser and jSquash encoders. Alternative JPEG, WebP
and AVIF implementations have not been qualified.

The modules use integer calls and owned byte arrays. Direct
wasm32 exports avoid a generated JavaScript runtime and keep worker
initialization observable. This design does not require wasm-pack or
wasm-bindgen. There has been no measured comparison with wasm-opt.

## Rebuild and verify

Tested with Rust 1.88.0, Windows x86_64 GNU host, Node and the project's
locked npm dependencies. Use the installed Rust toolchain manager and a
native linker for tests. Run from the repository root.

```sh
rustup toolchain install 1.88.0 --profile minimal --component rustfmt,clippy --target wasm32-unknown-unknown
rustup override set 1.88.0
cargo fmt --all --check
cargo test --workspace --locked
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo clippy --locked -p filegpt-compression -p filegpt-wasm --target wasm32-unknown-unknown -- -D warnings
npm run rust:check
npm run rust:build
npm run rust:check
npx vitest run tests/unit/rustImage.test.ts tests/unit/rustCompression.test.ts
npm run build
npx playwright test tests/e2e/rust-image.spec.ts tests/e2e/rust-transforms.spec.ts tests/e2e/rust-gzip.spec.ts tests/e2e/rust-archive.spec.ts --workers=1
```

The release profile uses thin LTO, one codegen unit, stripped symbols and
abort on panic. Cargo.lock pins dependencies. The build script writes
SHA-256 filenames and matching worker manifests. Check in the reviewed
pair per engine and update third-party notices on dependency changes.
Review old assets before removal. Do not commit target or local caches.
A rebuild on a different host or toolchain may change hashes. The
[CI workflow](../.github/workflows/rust-workers.yml) tests the committed
artifacts and regenerated artifacts separately. The frontend
prebuild checks digests, module instantiation and ABI behavior without
Rust. Next serves versioned binaries as immutable application/wasm. The
digests are build consistency checks. Browser fetches rely on same-origin
delivery. Local production builds have been exercised, remote CI and a
Vercel deployment have not.
