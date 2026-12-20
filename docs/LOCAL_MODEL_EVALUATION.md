# Local workflow planning evaluation

Keep the deterministic assistant. Do not use either Qwen2.5-0.5B-Instruct q4f16 output for automatic execution. Rewriting only when the parser asks a question still raised incorrect executable plans from 1 to 22. No model ships or loads with the app.

## Saved CPU runs

These are 99 previously consumed human3 requests. They measure plans, not export fidelity or general accuracy. The original parser scorer reports 82.8% exact, 1.0% incorrect and 41% unnecessary clarification. Its runnable denominator depends on which alternative the scorer chooses. For a fixed comparison, the last two columns below use only the 36 requests whose frozen labels require execution under every accepted interpretation.

| Method | Exact / 99 | Ready | Incorrect ready / 99 | Asked / 36 | Correct operation and files / 36 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Saved deterministic parser | 82 | 24 | 1 | 16 | 20 |
| Structured JSON | 38 | 0 | 0 | 12 | 0 |
| Rewrite then parse | 62 | 51 | 28 | 3 | 27 |
| Use a ready rewrite only after clarification | 74 | 54 | 22 | 3 | 32 |

An incorrect ready plan includes wrong parameters or files. An exact answer can be a warranted refusal or clarification. Of the structured answers, 98 parsed as JSON, all with empty steps. Only 62 gave a recognized reason. Zero actions means file choice and parameter reliability cannot be established. The rewrite added explicit sizes, dimensions or angles absent from 23 of 99 requests (23.2%). Manual inspection confirmed the additions. Twenty became executable plans. For example, a request to shrink a PDF acquired a 100 KB limit. The hybrid would accept 14 such rewrites. This is a lower bound on invented parameters. No comparable numeric invention measure was collected for the saved parser.

| Run | Load | Median response | p95 | Final process RSS |
| --- | ---: | ---: | ---: | ---: |
| Rewrite | 75.55 s | 8.46 s | 13.92 s | 1.94 GiB |
| Structured | 7.15 s | 9.49 s | 14.72 s | 2.27 GiB |

Load times may include different cache states. RSS is neither peak nor model-only memory. Parser latency and memory were absent from the saved baseline. Hybrid counts are an offline simulation with no new latency measurement.

## Reproduce

Run `npx tsx scripts/score-saved-model.ts <parser3.json> <q25.plain.json> <q25.json.json> --details` with the three original local artifacts in that order. SHA-256 checks guard the exact input bytes and frozen labels. The script checks the parser against all saved statuses, scores and executable plans. It never executes operations or loads weights.
