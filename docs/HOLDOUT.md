# Held-out language evaluation

Run `node --import tsx scripts/holdout.ts` at evaluation time only. Keep the
generator and individual outputs away from parser development. If a developer
uses its cases to tune behavior, retire this set to development and freeze a
new one before evaluating again.

An independent evaluation agent wrote the labeled matrix before the parser
changes. The generator in `tests/language/holdout-matrix.ts` expands 86 constructions
over 16 profiles. Names, formats, references, page positions, sizes and widths
vary systematically. The 1,376 case-insensitive unique instructions cover
direct and informal English, Hinglish, misspellings, mixed workspaces,
structured and unbound mentions, pronouns, prior context, multi-step tasks,
ambiguity, unsupported actions and malformed or adversarial requests. This
synthetic matrix has correlated examples and does not estimate real user
traffic. No production documents are involved.

Before the first attempt the SHA-256 of UTF-8 `JSON.stringify(rows)`, including
context and labels, was frozen at
`de5dcd50f507bf621a50dd3ffa9949b9afc1e057ce739ad6c2549622f7f22c01`.
The runner checks both digest and unique count before evaluation.

## First attempt

Measured on the working tree with the previous attachment improvements in
place. The timed region covers interpretation and compilation, excluding file
execution. Median was 2.162 ms and p95 was 15.949 ms in Node during concurrent
local work. Use a controlled repeat for latency comparisons.

| Measure | Count |
| --- | ---: |
| All exact decisions | 1040 / 1376 |
| Ordered engine operations | 784 / 1072 |
| Source lineage across all operations | 784 / 1072 |
| Requested argument checks | 528 / 704 |
| Size constraints and associated arguments | 240 / 320 |
| Complete supported workflows | 768 / 1072 |
| Complete supported attachment requests | 368 / 512 |
| Multi-step workflows | 80 / 96 |
| Corrections with prior file version | 32 / 64 |
| Expected clarification | 144 / 144 |
| Unsupported correctly rejected | 128 / 160 |
| Unnecessary clarification | 288 / 1072 |
| Incorrect ready decisions | 16 / 1376 |
| Incorrect among all ready decisions | 16 / 784 |
| Actual WebP output across eligible prompts | 26 / 32 |
| Actual WebP output among correct eligible plans | 26 / 26 |

Exact supported decisions require the right ordered operations, source IDs
traced through intermediate outputs, labeled arguments and prior version where
specified. Unlabeled defaults and clarification wording are unscored. An
incorrect ready decision measures exposure to wrong execution. Those plans
are never executed by this runner.

The execution subset is fixed by the expected single WebP conversion and
all-PNG inputs. Once the selected ID and plan match, the MCP image engine
encodes a generated 1600 × 900 PNG and Sharp decodes the result, checks format
and dimensions and computes pixel statistics. Browser downloads, visual quality
and other engines require separate export tests.

## Final comparison

The same frozen digest returned identical counts before and after the
processing and grammar changes. Overall exact decisions remained 1040/1376
(75.6%). The final scorer recorded 2.43 ms median and 11.18 ms p95.
Incorrect ready decisions remain a release concern at 16/1376, or 16/784
among executable plans. These aggregate scores were checked without
inspecting individual holdout prompts during tuning. The separate development
corpus was used to diagnose missed wording. Generalization remains unproven.
