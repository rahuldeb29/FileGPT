# Lossless PDF structure and scan processing

## What changes

The structural pass considers the whole PDF, including its dictionaries,
lookups, object streams and optional qpdf output. It keeps the shortest
accepted document, including the original as a candidate. It refuses to
rewrite signed documents. Text runs, OCR, vector drawing commands and page
placements stay in PDF objects.

Resource matching uses a bounded fingerprint index for lookup. A match
requires equivalent PDF values, the same indirect references and every
encoded stream byte. Unordered dictionaries can match. Array order,
decoding settings, dimensions, masks and encoding names remain significant.
The index keeps at most 65,536 buckets with 16 entries each. A full bucket
can miss a saving. It cannot authorize reuse on a hash match alone.

The pass can share exact image streams, embedded font files, compatible
font dictionaries, graphics states and self-contained Form XObjects such
as repeated vector stationery. It skips tagged documents, private
resources, differing colour contexts, Type 3 fonts, font dictionaries with
ToUnicode, and Forms with appearance consumers. A gray image may also be a
mask. The existing image session recounts all its consumers after rewiring
so shrinking one image cannot shrink another image's mask.

For an opaque 8-bit DeviceRGB scan, the Rust worker tests whether a
full-resolution selector plus a table of exact ink, paper and mark colours
fits better. It writes the selector as 1, 2, 4 or 8 bits per sample with
Flate compression. The PDF stores a standard Indexed colour space. No
custom viewer, symbol atlas or synthesized glyph is needed. More than
256 colours, a mask, interpolation, a predictor, a colour override or
unexpected stream data disqualifies this candidate. The worker checks
0.3–10 million pixels per image, up to 40 million attempted per document.
The candidate is optional if the WASM module cannot load.

This is a limited, exact version of layered encoding with constant ink
and background colours. Continuous-tone photography and existing JPEG
scan separation stay on their existing paths. The measurements compare
lossless structural processing only. They do not compare a quality-targeted
JPEG export with a lossless one.

## Local results · 29 December 2026

Each pair uses the same input digest, separate Node processes, the same
qpdf settings and the same lossless requirements. Each cell below gives
the result at `4c7e218` followed by the current result. The scan is a
1,013 × 1,427 synthetic receipt with fine text, rules, a red stamp, a
blue pen stroke and an invisible OCR layer. The extra-colour control adds
512 distinct samples. The photo control includes a 360 × 294 photographic
patch. The vector fixture has 24 pages with repeated transparent Forms.

| Input | Source B | Output B | Saving vs prior | Processing ms | PDF.js ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Receipt | 84,135 | 75,601 → 16,607 | 78.0% | 1,018 → 1,250 | 326 → 213 |
| Stationery | 152,180 | 23,946 → 6,275 | 73.8% | 450 → 508 | 1,127 → 1,183 |
| Extra colours | 85,750 | 77,440 → 77,440 | 0% | 1,257 → 1,179 | 288 → 1,420 |
| Photo on receipt | 367,130 | 356,746 → 356,746 | 0% | 1,566 → 2,333 | 422 → 951 |

| Input | Process peak MiB | After GC MiB | PDF WASM linear memory B |
| --- | ---: | ---: | ---: |
| Receipt | 140.9 → 145.1 | 126.0 → 124.0 | 0 → 5,963,776 |
| Stationery | 96.1 → 100.0 | 93.4 → 94.9 | 0 → 0 |
| Extra colours | 126.0 → 133.5 | 111.7 → 112.6 | 0 → 5,636,096 |
| Photo on receipt | 140.7 → 141.3 | 119.8 → 122.2 | 0 → 5,898,240 |

All eight runs selected qpdf output. Across 54 output pages, PDF.js
found zero different RGBA pixels and identical extracted text. Every
scan's decoded RGB samples matched the source exactly, and the input
buffers remained unchanged. The receipt test also compares PDF.js renders
at 43% zoom. The two high-colour controls kept their DeviceRGB streams.
The 85,152-byte PDF WASM payload is a one-time browser asset on applicable
jobs. The exported file needs only the standard PDF decoder.

These single runs under concurrent machine load show a size benefit on
two fixtures. They do not establish a speed or memory improvement.
Processing includes parse, rewrite, qpdf and validation, with local WASM
initialization where applicable. PDF.js time includes opening, extracting
text and rendering the output. Peak is the process high-water mark up to
the end of compression, including setup. After-GC RSS includes live input,
output, fixture data and the Node runtime. A broader real scan corpus,
other renderers and repeated device measurements remain open.

The five focused Vitest files passed 30 tests on the host. The final
structure suite passed 6/6 after adding a further identity check for
dimensions, samples, decode, interpolation and mask references. The
nested Form fixture exceeded the 10-second setup timeout in two sandbox
runs, then passed unchanged on the host. ESLint passed on the four
TypeScript files edited in this pass.

## Reproduction

Run in PowerShell at the repository root after installing the project
dependencies. The photo workload additionally uses the local docs fixture
`tests/fixtures/docs/photo.jpg`. The two baseline modules use the same
dependencies through the project's normal path aliases.

```powershell
New-Item -ItemType Directory -Force .model-cache/pdf-continue-prior | Out-Null
foreach ($name in 'pdfAnalysis','pdfStructure') {
  $code = git show "4c7e218:src/engines/$name.ts"
  $code.Replace('from "./','from "@/engines/').Replace('from "@/engines/pdfAnalysis"', 'from "./pdfAnalysis"') | Set-Content -Encoding utf8 ".model-cache/pdf-continue-prior/$name.ts"
}
foreach ($workload in 'scan','forms','mixed','photo') {
  foreach ($mode in 'prior','rust') {
    node --expose-gc --import tsx scripts/profile-pdf-structure.ts $mode $workload
    if ($LASTEXITCODE) { throw "PDF comparison failed" }
  }
}
node node_modules/vitest/vitest.mjs run --maxWorkers=1 tests/unit/pdf-structure.test.ts tests/unit/pdf-resources.test.ts tests/unit/pdf-mask-sharing.test.ts tests/unit/pdf-pipelines.test.ts tests/unit/scans.test.ts
```
