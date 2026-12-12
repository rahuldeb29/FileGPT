# Operations (Phase 1)

All operations accept JPEG, PNG and WebP input. Parameters are validated by the zod schemas in
`src/core/registry/operations.ts`.

| Id                | Output             | Parameters (default)                                                                                   | Output name             |
| ----------------- | ------------------ | ------------------------------------------------------------------------------------------------------ | ----------------------- |
| `convert-jpeg`    | JPEG               | `quality` 1–100 (85), `background` `#rrggbb` (`#ffffff`) fills transparency                          | `name.jpg`              |
| `convert-png`     | PNG                | `optimise` (true) runs OxiPNG level 2, which is lossless                                              | `name.png`              |
| `convert-webp`    | WebP               | `quality` 1–100 (82), `lossless` (false)                                                               | `name.webp`             |
| `resize`          | same / JPEG / PNG / WebP | `mode` fit \| exact; `width`, `height` 1–16 384; `format`; `quality` (85); `background`         | `name-WxH.ext`          |
| `compress-target` | same / JPEG / WebP / PNG | `targetKB` (required); `format`; `allowResize` (true); `background`                             | `name-compressed.ext`   |

## Resize rules

- `fit` with only width or only height: the other side follows the aspect ratio.
- `fit` with both: the largest size that fits inside the box, with aspect ratio preserved.
- `exact`: both are required, and the image is stretched to match.
- Upscaling is allowed. Output larger than 40 MP is rejected with `IMAGE_TOO_LARGE`.

## Error codes

`EMPTY_FILE`, `FILE_TOO_LARGE`, `UNSUPPORTED_FORMAT`, `CORRUPT_FILE`, `IMAGE_TOO_LARGE`,
`UNKNOWN_OPERATION`, `OPERATION_NOT_APPLICABLE`, `INVALID_PARAMS`, `DECODE_FAILED`, `ENCODE_FAILED`,
`TARGET_UNREACHABLE`, `VALIDATION_FAILED`, `CANCELLED`, `TIMEOUT`, `WORKER_CRASHED`,
`WORKER_UNAVAILABLE`, `INTERNAL`.

## Validation checks shown on every result

Not empty · Format signature · Dimensions · Within target size (compress only) · Decodes.
