# Language evaluation

## December 2026 processing pass

The [independent matrix](HOLDOUT.md) scored 1040/1376 both before and after
this pass. The [registry diagnostics](REGISTRY_AUDIT.md) matched 71 typed
operations in all ten variants, including attachment selection with a
distractor. Sheet organization and direct PDF text editing require the manual
tools. Diagnostic variants deliberately share grammar with the product.

Run `node --import tsx scripts/profile-retrieval.ts` for the offline retrieval
experiment. Character trigram cosine matching over operation IDs and examples
with an input-kind filter got 320/419 single-operation development requests
right. It retrieved the expected operation for 24/33 cases the final parser
did not execute, but also proposed a tool on 49/60 requests labeled ambiguous
or unsupported. Median ranking time was 0.082 ms. It cannot validate arguments
or source identity. It is excluded from automatic execution. This is lexical
retrieval, not a learned embedding benchmark.

The [saved quantized model trials](LOCAL_MODEL_EVALUATION.md) increased
incorrect ready plans from one to 22 in the hybrid comparison. No new model,
GPU runtime, remote API or model download was introduced. A fresh comparison
of learned embeddings and a smaller local runtime remains open.

### Previously exposed attachment requests

Run `node --import tsx scripts/blind-eval.ts`. Despite the original script
name, the 559 examples are now development data. Changes to conversion verbs,
polite endings, attachment scope and width requests were informed by misses.
The first column comes from the previous local run with the same digest.

| Check | Before | After |
|---|---:|---:|
| Exact decisions | 407/559 | 503/559 |
| Correct supported plans | 362/499 | 458/499 |
| Incorrect ready decisions | 0/559 | 0/559 |
| Unnecessary clarifications | 136/499 | 40/499 |
| Explicit mentions | 150/200 | 187/200 |
| Two files | 189/250 | 230/250 |
| Parameters | 77/100 | 92/100 |
| Multi-step | 64/80 | 72/80 |
| Required clarification | 30/30 | 30/30 |
| Unsupported response | 15/30 | 15/30 |
| Actual execution among eligible requests | 260/359 | 324/359 |
| Actual execution among eligible exact plans | 260/260 | 324/324 |

The executor checks the source and uses real local engines. It excludes
operations depending on external runtimes, and never executes an incorrect
plan. Unsupported requests which received clarification still count as misses.
See [browser results](REGISTRY_EXPORTS.md) for a different export test.

How often a typed request becomes exactly the right plan. These scores cover plans, not exported files. Run them with `npx tsx --tsconfig tsconfig.json scripts/language-eval.ts [set]`.

A set counts as unseen only on its first run. After that it is used for fixing, so later scores show regressions and say nothing about new wording.

## First runs

| Set | Requests | Exact plan | Wrong operation | Source |
| --- | ---: | ---: | ---: | --- |
| `unseen4` | 107 | 72 (67.3%) | 1 | Written for the set |
| `unseen5` | 67 | 49 (73.1%) | 4 scored, 1 real | 12 public question titles, 55 written for the set |
| `unseen6` | 70 | 46 (65.7%) | 0 | 10 copied from the owner's brief, 60 written for the set |
| `unseen7` | 33 | 29 (87.9%) | 1 (3%) | Titles other people wrote on public forums and help pages |
| `unseen8` | 40 | 34 (85%) | 1 (2.5%) | Written for the set: blank, repeated and titled pages, rows, tables |

`unseen4` ran before `clauses.ts` and `revise.ts` existed. `unseen5` ran after them. The sets contain different requests, so the difference between the two scores isn't a measured improvement.

| Group in `unseen5` | Exact on first run |
| --- | ---: |
| Public question titles | 11 of 12 |
| Everyday requests | 16 of 30 |
| Several steps | 3 of 6 |
| Unclear or unsupported, must ask or decline | 9 of 9 |
| Corrections to the request before | 10 of 10 |

**The goal of 95% on clear supported requests isn't met for new wording.** Everyday requests reached 53% on their first run. Most misses ask a question instead of doing the wrong thing.

`unseen7` is the most independent set: 33 titles from community.adobe.com, learn.microsoft.com, discussions.apple.com, forums.macrumors.com, signnow.com, pythonware.com, wps.com and how-to guides, copied as written. Only the labels are ours. On its first run:

| Measure | `unseen7` |
| --- | ---: |
| Exact plan on the first attempt | 87.9% |
| Wrong operation | 3.0% |
| Asked although the request was clear | 18.8% |

The parser from before the December 24 rules scores the same 87.9% on `unseen7`. Those rules help chat-style requests like the ones in `unseen6`. They did not raise first-attempt accuracy on titles by other people. Six of the ten requests from the owner's brief worked on their first run. All ten work now.

Four `unseen5` plans were scored as wrong:

- "send pages 5 to 9 only" moved page 5 to position 9. This was a real mistake and is fixed.
- "cut the size of this photo by half" halved the file size. The label expected half the dimensions. Both readings are reasonable.
- A quoted password was compared after lowercasing. The plan itself keeps the capitals.
- One label used `place … mode=new` where the scorer writes `insert`. The plan was right.

The set is frozen, so these labels stay as they are.

The same assistant wrote the parser, most of the requests and all the labels. Expect lower accuracy from real users.

## Regression scores after fixing

| Set | Exact plan | Wrong operation |
| --- | ---: | ---: |
| `unseen` human / plain / typed | 99.2% / 100% / 100% | 0% |
| `unseen2` | 98.7% | 0.6% |
| `unseen3` | 88.9%, before 82.8% | 1.0% |
| `unseen4` | 106 of 107 | 0 |
| `unseen5` | 56 of 67 | 4 scored, 0 known real |
| `unseen6` | 70 of 70 | 0 |
| `unseen7` | 32 of 33 | 1 scored. It converts both files to PDF and merges them. The label expected a question |
| `unseen8` | 37 of 40 | 0. The other three ask a question |

The wrong plan on the first run of `unseen8` was "remove duplicates" on a spreadsheet, which removed its metadata. It now removes repeated rows. The three open misses are "there are some blank pages in this pdf, kindly remove them", "this deck has repeated slides, delete them" and "only shrink the pictures inside the pdf, dont touch the text".

## What changed

- `src/core/language/clauses.ts` joins a remark to its request: "page 2 came out sideways, turn it to the right". It drops a remark only when the pronoun says what it was about. Numbers, sizes and formats are never dropped.
- `src/core/language/revise.ts` reads corrections: "make it 300 instead", "not the logo though", "undo only the compression". A correction starts from the files as they were before the last request, so nothing is compressed twice.
- "Undo the compression" after "remove page 2 and compress it" used to bring page 2 back as well. It now undoes only the compression.
- "Rotate page 6 by 180 degrees" used to read "6 by 180" as dimensions.
- After edits made on the PDF canvas, a correction asks you to undo first, because the earlier files don't contain those edits.

## Speed

Time to read one request in Node on the development computer, over 361 evaluation requests. Later rules were added and the computer was busy at the last run (median 3.3 ms, p95 17.6 ms), so repeat this when it is idle.

| | Median | p95 | Slowest |
| --- | ---: | ---: | ---: |
| Before | 9.9 ms | 72.7 ms | 327.8 ms |
| After | 2.3 ms | 4.6 ms | 12.2 ms |

Phrases are no longer split again on every lookup, and spelling lookups are kept. The composer reads the text on each key press.

## Known gaps

- Extracting sound from a video isn't supported. The reply says so.
- "Video is 40 mb, email allows 25" is read as a request to send email.
