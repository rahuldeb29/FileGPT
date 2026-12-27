# Document engine baseline

Measured on 27 December 2026 against 1e24e2c plus the existing uncommitted attachment changes, before changes to the engines. Windows, AMD Ryzen 7 3700U, eight logical CPUs, 14,974,476,288 bytes of RAM, Node 22.18.0 and sharp 0.35.6. Other development work ran on this laptop. Treat these three-run samples as diagnostic. They cannot establish a speedup or a reliable P95.

## Reproduction

Run from the project root. The second argument filters the case names. Compare the input SHA-256 values the script prints before comparing builds. The generated scan depends on local fonts and sharp.

```powershell
node --import tsx scripts/profile-documents.ts 3
node --import tsx scripts/profile-documents.ts 3 word
```

The first command covers the full matrix. The second gives the separately measured Word rows below. The initial body-only text check missed the 20-page report's dynamic Word header. The corrected check accepts a header part with a PAGE field and also checks each page's unique body record. The rerun used the same PDFs.

Each case runs serially on the same input objects within one process. The first observation includes lazy imports and cold caches where applicable. Only the first case starts in a fresh process. Repetitions can benefit from the PDF session cache keyed by byte-array identity. CPU is process user plus kernel time. RSS is the maximum observed process resident memory at boundaries and 10 ms intervals. It includes previous allocations and can miss peaks during synchronous processing. Times include engine serialization and built-in validation. Fixture preparation, additional content checks, writing files, browser UI, scheduling and download are outside the timer. Node uses the MCP platform with sharp. Browser codecs and worker lifetimes differ.

## Baseline results

All eight workloads passed three times each after correcting the Word check. All times are milliseconds. Output size is the first successful result in bytes. Warm columns show individual observations.

| Case | First | Warm 1 | Warm 2 | Median | Median CPU | Max RSS MiB | Output |
|---|---:|---:|---:|---:|---:|---:|---:|
| 4,780,160-byte photo PDF to 400 KiB | 12149 | 4201 | 3271 | 4201 | 3797 | 491 | 385513 |
| Balanced, 18-page 20,489,116-byte synthetic scan | 75163 | 5518 | 4601 | 5518 | 4016 | 627 | 895219 |
| Balanced, 200-page native report, 244,613 bytes | 3168 | 314 | 763 | 763 | 141 | 339 | 238227 |
| Two-page synthetic resume to DOCX | 12162 | 590 | 400 | 590 | 375 | 425 | 3672 |
| 20-page report to DOCX | 7007 | 3544 | 3095 | 3544 | 1718 | 451 | 7552 |
| Merge 3 + 5 PDF pages, reverse order | 256 | 229 | 210 | 229 | 47 | 395 | 3250 |
| Delete page 2, rotate new page 3, compress | 379 | 296 | 410 | 379 | 125 | 400 | 1980 |
| Merge two PowerPoint decks | 581 | 319 | 363 | 363 | 172 | 406 | 2054722 |

The cold scan consumed 60,547 ms of CPU. Its first run cost roughly 14 times as much wall time as the first warm repeat. This warrants profiling initial scan analysis and preserving valid analysis between attempts. The 200-page text-only report saved just 6,386 bytes. The edit and reorder rows measure sequential engine calls including intermediate files, independently of the language planner.

The harness checks original file digests, the photo target, selected native text and ordering, PDF page counts, the edited page angle, image operators on the first and last scan pages, editable DOCX text and seven slide parts. These checks do not grade scan legibility or all Office styling. The scan is seeded raster text over noisy paper. The report has 40 records per page. The resume combines the repository resume fixture with a project history page.

## Word rendering

After the Word runs, use an installed Microsoft Word and Python with NumPy and PyMuPDF. Only generated test files belong in the results directory.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/word-pdf.ps1 -Directory test-results/profile-documents
python scripts/word-fidelity.py test-results/profile-documents
```

The installed Microsoft Word exported both DOCX files to PDF. PyMuPDF compared all pages with the source. The resume's first page looked closely aligned in the side-by-side rendering. Across the documents, position and line preservation still need work.

| Case | Pages retained | Word recall | Within 5 pt | Median shift | P95 shift | Lines intact | SSIM |
|---|---:|---:|---:|---:|---:|---:|---:|
| Resume | 2/2 | 387/387 | 66.4% | 1.68 pt | 15.65 pt | 21.6% | 0.859 |
| Report | 20/20 | 7260/7260 | 90.0% | 1.56 pt | 5.45 pt | 100% | 0.607 |

These results cover synthetic, text-only source documents. They do not establish fidelity for LaTeX, complex tables, scanned text or image-heavy layouts.

## Repeat after the browser and language changes

All eight input digests matched the baseline, including the generated scans.
All 24 checks passed. The two Word rows use the separate Word run, as above.
The document engines themselves were unchanged. The browser queue and layer
cache do not run in these Node timings. Treat variation here as a control
for system load and cache state. In particular there is no evidence of lower
peak scan memory. Rendering in Word was performed for the baseline only.

| Case | First ms | Repeat 1 ms | Repeat 2 ms | Median before / after ms | Median CPU ms | Max RSS MiB | First bytes |
|---|---:|---:|---:|---:|---:|---:|---:|
| Target 400 KiB | 7468 | 2487 | 2612 | 4201 / 2612 | 3703 | 492 | 385513 |
| Scan | 53219 | 3536 | 3348 | 5518 / 3536 | 4609 | 627 | 895219 |
| Digital | 1301 | 101 | 115 | 763 / 115 | 125 | 348 | 238227 |
| Resume | 5829 | 344 | 350 | 590 / 350 | 313 | 418 | 3672 |
| Report | 3180 | 1660 | 1008 | 3544 / 1660 | 1547 | 442 | 7552 |
| Merge and reorder | 58 | 49 | 35 | 229 / 49 | 62 | 383 | 3250 |
| Delete, rotate and compress | 91 | 121 | 99 | 379 / 99 | 281 | 390 | 1980 |
| Merge decks | 321 | 156 | 149 | 363 / 156 | 156 | 394 | 2054722 |
