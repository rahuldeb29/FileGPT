# Architecture decision records

## ADR-001 — Client-only processing

**Decision.** All file processing runs in the browser. There is no upload API.
**Why.** Privacy is the product's core promise. It also removes server cost and file-retention risk.
**Cost.** Limited by device memory and CPU. That's why the hard limits exist (50 MB input, 40 MP decoded).

## ADR-002 — Next.js 16 + TypeScript strict + Tailwind v4

**Decision.** Use the Next.js App Router with a statically prerendered home page.
**Note.** The approved plan named Next.js 15. Version 16.5.1 was current when the project was scaffolded, so it was used.
**Why.** A conventional, well-supported stack that's ready for later server-side features (accounts, sharing)
without a rewrite.

## ADR-003 — Turbopack, with Tailwind through PostCSS

**Decision.** Build with Turbopack (the Next 16 default). Tailwind runs through `@tailwindcss/postcss`.
**Context.** The plan called for webpack, out of concern about worker and WASM asset URLs. Turbopack handled
`new Worker(new URL(...))` and jSquash's `new URL("*.wasm", import.meta.url)` correctly, so it was kept.
The scaffold's `@tailwindcss/turbopack` loader stalled the production build indefinitely. Moving to the
PostCSS plugin fixed that.

## ADR-004 — jSquash WASM codecs, Canvas for decoding and resampling

**Decision.** Decode with `createImageBitmap` and resample with `OffscreenCanvas` (high quality, stepwise
halving). Encode with jSquash: MozJPEG, libwebp, and OxiPNG (squoosh PNG when not optimising).
**Why.** Canvas `convertToBlob` quality varies between browsers, it can't encode WebP in Safari, and it has
no lossless optimiser. WASM encoders give identical bytes everywhere and fine-grained quality control, which
target-size search depends on.

## ADR-005 — Single-threaded OxiPNG

**Decision.** Import `@jsquash/oxipng/codec/pkg/squoosh_oxipng.js` directly instead of `@jsquash/oxipng`.
**Why.** The package entry point lazily imports a multithreaded build (wasm-bindgen-rayon). Its
self-referencing worker helpers made the Turbopack production build hang. The multithreaded build also
needs cross-origin isolation (COOP/COEP), which the site doesn't set, so it would never be used anyway.

## ADR-006 — Operation registry with zod schemas and declarative fields

**Decision.** Each operation is an `OperationDefinition`: a zod `params` schema (the source of truth for
validation), `fields` (UI hints) and `outputFormat()`. Runners live separately, in the worker.
**Why.** One place to add a tool. The UI, the worker and the tests stay in sync. Params are validated on both
sides of the thread boundary.

## ADR-007 — Cancel by terminating the worker

**Decision.** Cancel, timeout and crash all terminate the worker and spawn a new one on demand.
**Why.** A WASM encode can't be interrupted cooperatively. Terminating it is immediate and frees memory.

## ADR-008 — Validate before offering a download

**Decision.** Every output is re-sniffed, header-parsed, size-checked and actually decoded in the worker.
Any failure is an error, never a download.
**Why.** "Validated downloadable output" is a Phase 1 acceptance criterion and a trust feature.

## Local Office and PDF editing engines, December 2026

The Office exporters use the existing package readers, slide model, ExcelJS and pdf-lib in a document worker. Browser and Node probes with two LibreOffice WASM builds did not reliably finish initialization or save. Those assets are not shipped. The renderer reports fidelity limits and checks the PDF before returning it. See [verified scope](../TOOL_STATUS.md#office-to-pdf).

Native editing only removes isolated text objects that can be matched safely. Other supported horizontal regions use a visible fallback notice. English OCR runs locally through the existing Tesseract assets. The editor lazily loads local Noto Sans subsets and @pdf-lib/fontkit for selected characters. The asset script copies the font license with the files. MuPDF was evaluated but not bundled because its AGPL or commercial terms require a distribution decision.

## Rust/WASM review, December 2026

**Phase 4 amendment.** The [initial opt-in Rust worker trials](RUST.md)
supersede the earlier decision to avoid all project-owned Rust code.
Retain the existing production engines. [Measured results](RUST_BENCHMARKS.md)
show faster isolated Chromium resampling but no end-to-end JPEG batch
advantage. GZIP warm times were close to the native browser API and the
Rust module adds startup cost. The earlier codec evaluation follows.

**Question.** Would rewriting the processing engines in Rust make FileGPT faster? Three options were compared for the slowest everyday job, compressing a photo PDF to an exact size:

| Option                                            | What was measured                                                                | Result      |
| ------------------------------------------------- | -------------------------------------------------------------------------------- | ----------- |
| A. Engine as it was                               | 4 to 7 full passes over every picture for most limits                            | Baseline    |
| B. Same codecs, better search                     | 1 or 2 full passes, chosen from samples                                          | Chosen      |
| C. Another codec, in Rust or a maintained library | Codec timings in [the benchmarks](../COMPRESSION_BENCHMARKS.md#codec-comparison) | Not adopted |

**Findings.**

- In the traces, most of every pass is spent inside MozJPEG, which is already compiled C running as WASM. The TypeScript around it reads and writes the PDF structure once per pass. Moving that part to Rust would leave the slow part as it is.
- The cost came from encoding every picture too many times. Fewer passes helped more than any codec change measured here.
- MozJPEG's search for the best progressive scans doubles its time. On a 1600 × 1100 photo, leaving it out took quality 86 from 794 to 346 ms and quality 72 from 387 to 159 ms. Files were 0 to 4% larger, with the same PSNR. The search for a size limit uses this mode, except at "Maximum" effort and at the strongest level.
- Faster JPEG encoders exist: Chromium's own took 35 ms against 233 ms. At the same nominal quality its file was 34% larger, with a PSNR only 0.6 dB higher. It stays limited to Fast mode, because a size limit leaves no room for larger files.

**Decision.** Keep the maintained WASM libraries: MozJPEG, libwebp, OxiPNG (already Rust), qpdf, Tesseract, ONNX Runtime and FFmpeg. Each loads only when a job needs it. Add no Rust code of our own.

**Not tested.** This machine has no Rust toolchain, so no Rust encoder was compiled for comparison. The reason to skip it is where the time goes, not a measured loss.

**When to look again.** If profiling shows time outside the codecs, for example in documents with thousands of objects, or if a desktop version is built. Engines take a `Platform` object for codecs, so a Tauri build could supply native ones without changing them.
