# Browser export audit

Run the production server on 127.0.0.1 port 3119 and run `node --import tsx scripts/audit-exports.ts`. One attachment-based command per registry entry, using local fixtures. The open matrix tests alternate wording separately. Each export check requires a download, a nonempty file and a matching detected type when specified. Raster images must also decode. For multi-output jobs this checks the first download. Passing does not establish full semantic correctness of document contents.

| Operation | Browser outcome |
| --- | --- |
| pdf-compose | Downloaded pdf (501132 bytes) |
| docx-to-pdf | Downloaded pdf (105420 bytes) |
| pptx-to-pdf | Downloaded pdf (657063 bytes) |
| xlsx-to-pdf | Downloaded pdf (1980 bytes) |
| pdf-merge | Downloaded pdf (3251 bytes) |
| pdf-split | Downloaded pdf (979 bytes) |
| pdf-organize | Downloaded pdf (2298 bytes) |
| pdf-extract-pages | Downloaded pdf (1644 bytes) |
| pdf-delete-pages | Downloaded pdf (1972 bytes) |
| pdf-rotate | Downloaded pdf (2306 bytes) |
| pdf-compress | Downloaded pdf (1042104 bytes) |
| pdf-to-jpg | Downloaded jpeg (28676 bytes) |
| pdf-to-png | Downloaded png (70086 bytes) |
| pdf-to-webp | Downloaded webp (13038 bytes) |
| audio-convert | Downloaded mp3 (33062 bytes) |
| video-compress | Downloaded mp4 (61751 bytes) |
| video-convert | Downloaded webm (81755 bytes) |
| pdf-ocr | Downloaded pdf (13410 bytes) |
| pdf-to-word | Downloaded docx (3021 bytes) |
| pdf-to-excel | Downloaded xlsx (6578 bytes) |
| pdf-to-text | Downloaded txt (554 bytes) |
| pdf-page-numbers | Downloaded pdf (3433 bytes) |
| pdf-watermark | Downloaded pdf (3797 bytes) |
| pdf-remove-metadata | Downloaded pdf (2130 bytes) |
| images-to-pdf | Downloaded pdf (1234524 bytes) |
| image-remove-metadata | Downloaded jpeg (1129385 bytes) |
| image-rotate | Downloaded jpeg (1501961 bytes) |
| docx-merge | Downloaded docx (76108 bytes) |
| docx-to-text | Downloaded txt (116 bytes) |
| txt-to-docx | Downloaded docx (1100 bytes) |
| docx-extract-images | Downloaded png (109911 bytes) |
| docx-clean | Downloaded docx (60075 bytes) |
| docx-find-replace | Downloaded docx (60417 bytes) |
| pptx-image | Downloaded pptx (719361 bytes) |
| pptx-merge | Downloaded pptx (2054722 bytes) |
| pptx-to-text | Downloaded txt (267 bytes) |
| pptx-extract-images | Downloaded jpeg (652037 bytes) |
| pptx-clean | Downloaded pptx (704159 bytes) |
| pptx-compress | Downloaded pptx (185713 bytes) |
| docx-compress | Downloaded docx (45739 bytes) |
| xlsx-compress | Downloaded xlsx (7419 bytes) |
| xlsx-merge | Downloaded xlsx (8014 bytes) |
| xlsx-consolidate | Downloaded xlsx (6763 bytes) |
| xlsx-to-csv | Downloaded csv (111 bytes) |
| xlsx-to-json | Downloaded json (408 bytes) |
| csv-to-xlsx | Downloaded xlsx (6729 bytes) |
| json-to-xlsx | Downloaded xlsx (6692 bytes) |
| xlsx-organize | No verified export — Error: Open Organize Sheets to rename sheets and arrange them in order. |
| xlsx-clean | Downloaded xlsx (7243 bytes) |
| xlsx-remove-rows | Downloaded xlsx (7434 bytes) |
| zip-create | Downloaded zip (1131717 bytes) |
| archive-extract | Downloaded txt (5 bytes) |
| zip-merge | Downloaded zip (5762 bytes) |
| csv-to-json | Downloaded json (392 bytes) |
| json-to-csv | Downloaded csv (86 bytes) |
| tsv-to-csv | Downloaded csv (28 bytes) |
| csv-to-tsv | Downloaded tsv (158 bytes) |
| json-to-xml | Downloaded xml (329 bytes) |
| xml-to-json | Downloaded json (251 bytes) |
| yaml-to-json | Downloaded json (136 bytes) |
| json-to-yaml | Downloaded yaml (135 bytes) |
| json-format | Downloaded json (234 bytes) |
| csv-clean | Downloaded csv (128 bytes) |
| pdf-edit | No verified export — Error: Open Edit PDF to change text on a page. In Word, try “replace ‘old’ with ‘new’”. |
| image-background | Downloaded png (13060 bytes) |
| image-crop | Downloaded jpeg (984019 bytes) |
| pdf-protect | Downloaded pdf (5208 bytes) |
| pdf-unlock | Downloaded pdf (4032 bytes) |
| convert-jpeg | Downloaded jpeg (8144 bytes) |
| convert-png | Downloaded png (4435634 bytes) |
| convert-webp | Downloaded webp (861174 bytes) |
| resize | Downloaded jpeg (138206 bytes) |
| compress-target | Downloaded jpeg (202735 bytes) |
