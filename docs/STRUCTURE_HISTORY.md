# Editing history

## What the workspace keeps

The PDF and slide organizer keeps its document bytes in the adapter. The
last 200 edits use a full state checkpoint every 16 positions, on source
changes and when more than half the target item map changes. Each other
entry describes the change from its neighbor. One undo or redo reads a
checkpoint or applies one edit. A new edit after undo discards redo.

`OrganizerEdit` version 1 contains plain JSON. Half-open positions describe
block moves, swaps, reversals or a splice. The item changes use stable IDs
for removal and complete records for insertions and replacements. Replay
preserves IDs for blanks and duplicates. For a 2,000-page sequence, swapping
the ends or reversing the whole sequence previously needed a 16,959-byte
JSON splice. The corresponding operations now use 56 and 59 bytes. A Rust
consumer can read these data types. Replay currently runs in TypeScript.

The home workspace retains 12 earlier selections. Each generated result
keeps its exact `File`, including outputs that cannot be reproduced. Inactive
versions release redundant byte arrays. Restoring a version reads missing
arrays and correction inputs before updating either stack. A failed read
or a superseding action leaves the stacks intact. One-to-one results point
directly to their upload so an original remains available after 13 edits.
An output with no matching upload stays marked as generated.

The image index lasts one inspection or restore. It holds up to 64 entries
or 32 MiB, with an 8 MiB per-image limit. A sampled fingerprint selects a
candidate and a full byte comparison decides whether to share. Each image
keeps its own File. Two independently opened PDF slots keep separate buffers
even when the user selects the same generated File twice.

## Measurements on 29 December

Run the two modes in fresh Node processes. The snapshot control uses the
same commands with the journal and byte sharing disabled. The table gives
medians from three runs per mode on Node 22.18.0 on Windows, ordered
snapshots, journal, journal, snapshots, snapshots, journal.

```sh
node --expose-gc --import tsx scripts/profile-history-storage.ts snapshots
node --expose-gc --import tsx scripts/profile-history-storage.ts journal
```

| Workload and metric | Snapshots | Journal and sharing |
| --- | ---: | ---: |
| 2,000 pages, 200 alternating moves and rotations, saved states | 200 | 13 |
| Serialized history including current state, V8 bytes | 3,755,149 | 651,091 |
| Peak sampled heap increase, bytes | 19,975,888 | 8,838,080 |
| Retained heap increase after GC, bytes | 12,266,920 | 1,858,720 |
| Commit all 200 edits, ms | 421.87 | 460.33 |
| Undo all 200 edits, ms | 5.83 | 434.53 |
| Redo all 200 edits, ms | 0.91 | 380.58 |
| 12 successive 2 MiB CSV results plus upload, live entry buffers, bytes | 27,262,976 | 6,291,456 |
| Peak sampled ArrayBuffer increase, bytes | 54,525,952 | 54,525,952 |
| Retained ArrayBuffer increase after GC, bytes | 54,525,952 | 33,554,432 |
| Restore 12 selections, ms | 0.07 | 48.71 |
| 96 copies of alpha.png, unique image buffer bytes | 10,551,456 | 109,911 |
| Create and index the 96 entries, ms | 65.24 | 165.48 |

The organizer used about 85% less retained heap. Replaying edits cost
roughly 2 ms each on this input. The CSV case saved 20 MiB after collection
with no observed peak reduction. Its active upload, latest result and latest
correction input still hold full byte arrays. Both modes had identical
SHA-256 digests for the final organizer state and for all restored CSV
selections and correction inputs. The batch preserved all 96 file identities
and matched every byte.

Peak samples are taken after each edit and can miss transient allocations.
The ArrayBuffer figures include Node's backing stores for Files. Batch
buffer counts exclude File storage. These are local engine measurements
under varying machine load. Browser memory use and render time require
separate measurement. A further journal run after isolating document slots
matched the same digests and retained ArrayBuffer count. Its 12 restores
took 148.58 ms.

## Verification and boundaries

```sh
npm test -- tests/unit/organizer.test.ts tests/unit/organizer-journal.test.ts tests/unit/workspace-history.test.ts
npm run test:e2e -- tests/e2e/workspace-history.spec.ts tests/e2e/attachment-mentions.spec.ts
```

The 36 focused unit tests passed, including replay and PDF and PowerPoint
export plans across eviction, branching, cancellation, read errors and
image fingerprint collisions. The browser tests exercise downloaded bytes,
redo, branching and the original after the undo window expires. Browser
results are tracked with the production run.

Live composition, independent editor drafts and recent downloads retain
their own resources. The journal lives in the current tab and does not
persist across reloads. Roll back the journal with the organizer wiring,
or workspace history with its home wiring. Neither change migrates storage.
