# Reusing Office package parts

## Session behavior

The per-tab ZIP trial validates every part, keeps untouched DEFLATE streams
in Rust, and exposes only relationships, content types and media to the
compression job. The writer takes changes to existing parts, emits an owned
ZIP, then clears edits before the next pass. The same immutable source can
serve several quality levels. ZIP64 and over-limit documents still use the
standard reader. The trial does not persist files across jobs.

Identical media share one encode at a given quality and dimension. Name
removal also requires compatible types and no explicit override or outgoing
relationships. Two fresh regressions covered a single-quoted override and
UTF-16 relationships. Both previously lost a referenced image. The writer
now protects explicitly named parts and stages relationship edits until it
knows every relationship can be read as UTF-8.

## Workbook measurements

Run `node --expose-gc --import tsx scripts/profile-office-reuse.ts prepare`
once, then use `baseline` and `reuse` as the final argument in separate
processes. Baseline uses the complete Rust ZIP reader and fflate level 9.
Reuse uses the Rust session writer. Node 22.18.0 on Windows processed the
same 1,586,818-byte workbook with 36,000 rows and a hidden sheet. Each
process opened once across four lossless calls. ExcelJS verified the last
formula, cached result and sheet state. Every unpacked part matched.

| Metric | Baseline | Reuse |
| --- | ---: | ---: |
| Part bytes exposed to JavaScript | 9,362,718 | 2,825 |
| WASM linear memory, bytes | 12,124,160 | 12,124,160 |
| Initial RSS, bytes | 115,929,088 | 116,441,088 |
| Peak process RSS, bytes | 151,515,136 | 134,549,504 |
| RSS after collection, bytes | 134,770,688 | 133,033,984 |
| First call, ms | 3,197.5 | 200.9 |
| Next three calls, ms | 2,473.2 / 2,242.8 / 1,986.3 | 4.7 / 2.1 / 1.9 |
| Output, bytes | 1,558,922 | 1,586,818 |

This is a single paired run on a busy machine. RSS includes Node and
libraries. Preserving already compressed spreadsheet XML saved work and
gave up 27,896 bytes of compression. Keep the trial opt-in. The public
operation keeps original bytes if the candidate is as large or larger.

## Editable fixtures

Use the same command with `render` on Windows with Office installed.
The probe compares all unpacked parts with the standard writer, then
compares text and RGBA bytes at 1.5× using PDF.js on native PDF exports.
The measured candidate sizes below precede the public size check.

| Input | Original bytes | Baseline bytes | Reuse bytes | Parts checked |
| --- | ---: | ---: | ---: | ---: |
| report-a.docx | 52,036 | 45,493 | 37,617 | 20 |
| deck-a.pptx | 706,034 | 704,296 | 704,202 | 61 |
| sales.xlsx | 7,319 | 7,419 | 7,319 | 17 |

Native exports matched all text and **6,846,768 rendered pixels**. Word
and Excel each produced one page of 1,090,584 pixels. PowerPoint produced
four slides totaling 4,665,600 pixels. The spreadsheet check covers the
first sheet's printout. These fixtures do not establish fidelity for every
Office feature. The original adapter's Word SaveAs call left the fixture
locked, so the probe uses the project's dedicated Word fixed-format export
helper for both files in a single instance. Excel required a retry while
the first instance was closing. The application adapter is unchanged.
python-docx 1.2.0 matched seven paragraphs, one table and the inline
picture dimensions, then saved and reopened an additional test paragraph.

## Regression checks

Run `cargo test -p filegpt-compression`, rebuild the compression WASM and run
`node node_modules/vitest/vitest.mjs run tests/unit/rustOffice.test.ts tests/unit/rustCompression.test.ts tests/unit/office-duplicates.test.ts`.
The three suites passed 17 tests with one worker. Removing the session
implementation and its worker integration reverts the ZIP trial changes.
