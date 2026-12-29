# Memory and copies in the Rust trials

## 29 December checks

One repeat of the same Chromium page harness before the explicit Canvas
release change. The units are bytes of summed working sets. An absent
paired 402 MB trace still prevents attribution of the reported change.

| Path | Start | Sampled peak | 3 s idle | After page close |
| --- | ---: | ---: | ---: | ---: |
| Canvas | 187731968 | 345415680 | 290406400 | 169762816 |
| Reuse | 187592704 | 348975104 | 348975104 | 169512960 |
| Rust | 190124032 | 414019584 | 367808512 | 174858240 |

The Rust photo readback moved 24,000,000 B in and zero out. Linear
memory reached 34,865,152 B, reusable capacity 33,360,004 B. The full
pixel comparison reported 55.01 / 62.54 / 50.30 dB on photo, text and
alpha respectively, compared with 36.39 / 31.46 / 49.28 dB for Canvas.
This measures the resampler against the Sharp reference, before encoding.

The 320² mask worker still copies 409,600 B of RGBA into WASM and
409,600 B of prediction scores back into its reusable float planes.
The new paint path eliminates the 102,400 B matte slice and the JavaScript
loop that scattered those alpha bytes. Canvas still consumes a full
ImageData frame synchronously. The standalone matte API keeps an owned
copy. The fixed workspace is independent of ONNX runtime allocations.

Stored ZIP members borrow verified bytes until the next WASM operation.
Downloads still receive independent arrays. An Office compression session
instead takes subarrays from its original immutable ZIP for stored parts.
Deflated parts always leave scratch before the next entry. The original
input remains available to retry. See [benchmark details](RUST_BENCHMARKS.md).

## Resumed browser sample

Same resample command and fixtures as below, Chromium 159.0.8154.6.
Summed working sets in bytes for the page harness, including shared pages.

| Path | Start | Peak | 500 ms idle | 3 s idle | After page close |
| --- | ---: | ---: | ---: | ---: | ---: |
| Canvas | 178237440 | 350986240 | 350949376 | 350986240 | 164392960 |
| Reuse | 180146176 | 338341888 | 338341888 | 338341888 | 160854016 |
| Rust | 179363840 | 397205504 | 348262400 | 348438528 | 162791424 |

The earlier 480,440,320 figure below was both the peak and the 3 s sample.
Peak to peak the new observation was 17.3% lower. This is one repeat with
varying system load. It does not isolate the effect of worker termination,
because these functions run on a page. No paired 402 MB trace was found.
PSNR was 55.01, 62.54 and 50.30 dB. The photo copied 24,000,000 bytes into
Rust and zero out at this boundary, down from 2,160,000 copied out previously.
The previous tables and description of copied output below are historical.

Measurements on the [same Windows machine](RUST_BENCHMARKS.md) use
different counters. The WASM memory buffer reports committed logical
length. The Rust scratch counter reports reusable allocation capacities
including the input vector. These overlap. Never sum them or sum the
same instance's high-water mark across jobs.

## Image worker and isolated module

| Workload | Earlier Rust | Optimized Rust |
| --- | ---: | ---: |
| Opaque photo 3000 × 2000 → 900 × 600, linear bytes | 58,785,792 | 34,865,152 |
| Same photo, retained capacity bytes | 57,360,008 | 33,360,004 |
| Peak per instance for 50 small JPEGs, linear bytes | 3,407,872 | 2,752,512 |

The opaque check removes a 24,000,000-byte alpha scratch image on this
photo. Transparent images still require alpha handling. The output copy
stabilizes bytes for the asynchronous encoder after the synchronous
lease ends. The photo still moves 24,000,000 bytes into WASM and 2,160,000
out. The 50-file trial moves 34,560,000 bytes in and 15,360,000 out.
These figures omit Canvas readback, GPU traffic and codec internals.
Canvas alone has no such WASM boundary. Fusion removes an intermediate
PNG encode, file handoff and decode for the tested two-step case. A net
full-file copy reduction across the application has not been measured.

A 100-operation direct WASM test varies opaque pixels and filters at
480 × 360 → 320 × 240. After ten iterations the linear length stayed
constant through iteration 100. The observed isolated instance had
2,686,976 bytes linear memory and 1,459,204 bytes of retained capacity.
The suite checks output freshness as well as growth. A 1,000-plan
malformed-input loop checks invalidation and bounds. The separate GZIP
probe retained 10,551,296 linear bytes after six calls. In the app the
document worker is single-use.

## Sampled browser working sets

Run `node scripts/profile-resample.mjs chromium --retention`. Each path
uses a fresh browser and performs 15 resizes across the photo, text and
alpha fixtures. The sampler sums Windows WorkingSet64 for the original CDP
process list at roughly 100 ms intervals. All values are bytes. It may
double-count shared pages, miss later processes and miss short peaks.
This is a process-level proxy for memory pressure, not private allocation
accounting. No garbage collection was forced.

| Path | Start | Sampled peak | 500 ms idle | 3 s idle | 1.5 s after page close |
| --- | ---: | ---: | ---: | ---: | ---: |
| Canvas | 179,101,696 | 351,121,408 | 351,121,408 | 351,121,408 | 162,185,216 |
| Reuse | 177,410,048 | 335,589,376 | 335,441,920 | 335,589,376 | 164,089,856 |
| Rust | 178,278,400 | 480,440,320 | 479,879,168 | 480,440,320 | 162,295,808 |

Rust had the largest sampled peak. Dropping a reference after two seconds
did not produce an observable working-set drop at three seconds. Closing
the page removed renderer memory from the sampled set. This does not
demonstrate reclamation while a workspace remains open.

In an earlier pre-optimization run the sampled peaks were 353,792,000
bytes for Canvas and 648,060,928 for Rust. Another optimized run started
near 408 MB and peaked at 566,468,608 and 692,244,480 respectively.
Baseline variation precludes a claim of lower whole-browser RAM. Worker
and object URL counts during repeated workspace deletion, cancellation,
PDF compression and mixed undo/redo remain unmeasured. These are
[open acceptance gates](../TASKS.md).

## Equal-scale crop and rotation, 28 December

The Node 22.18.0 comparison used the WASM from 0664cc3 and the subsequent
direct region implementation. The script loads a photo as 1600 × 1100 RGBA
and rotates it clockwise 90 degrees. A second case first crops 1200 × 850
at (103, 61). A fresh instance handles six calls for each case. All 24
outputs matched the independent Sharp reference byte for byte.

| Operation | Old retained bytes | New retained bytes | Old linear bytes | New linear bytes |
| --- | ---: | ---: | ---: | ---: |
| Rotate | 21,120,000 | 14,080,000 | 22,347,776 | 15,269,888 |
| Crop then rotate | 15,200,000 | 11,120,000 | 16,449,536 | 12,320,768 |

The previous path stored the input, an intermediate rectangle and a turned
copy. The new path only needs the input and turned result for these cases.
One full-sized rotation saved 7,040,000 bytes of retained capacity. Both
versions still copy the source into WASM and copy the output back. These
numbers describe the module alone. Browser readback, codec, history and
process overhead are outside the counter.
