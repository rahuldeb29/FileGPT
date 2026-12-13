"""Optional CPU benchmark. Download public model weights only on explicit runs.
Example: python -I scripts/word-paddle.py source-1.png new-report-directory
Use an isolated environment with paddlepaddle and paddleocr[doc-parser].
"""
import json
import os
from pathlib import Path
import sys

cache = Path(".model-cache").resolve()
if (cache / "paddle-libs").is_dir():
    sys.path.insert(0, str(cache / "paddle-libs"))
models = cache / "paddle-models"
models.mkdir(exist_ok=True)
os.environ.update(PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK="True",
                  PADDLE_PDX_CACHE_HOME=str(models), PADDLE_PDX_MODEL_SOURCE="BOS",
                  PADDLE_HOME=str(models / "paddle"), FLAGS_use_mkldnn="0",
                  HOME=str(models), USERPROFILE=str(models))

from paddleocr import PPStructureV3, TableStructureRecognition
from PIL import Image

source = Path(sys.argv[1])
out = Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=False)
cpu = dict(device="cpu", cpu_threads=2, enable_mkldnn=False)
pipeline = PPStructureV3(**cpu, use_doc_orientation_classify=False,
    use_doc_unwarping=False, use_textline_orientation=False,
    use_formula_recognition=False, use_chart_recognition=False,
    use_seal_recognition=False, use_table_recognition=False,
    text_detection_model_name="PP-OCRv5_mobile_det",
    text_recognition_model_name="PP-OCRv5_mobile_rec")
result = next(iter(pipeline.predict(str(source))))
result.save_to_json(str(out / "layout.json"))
blocks = json.loads((out / "layout.json").read_text(encoding="utf8"))["parsing_res_list"]
tables = [b for b in blocks if b["block_label"] == "table"]
print(len(blocks), "regions,", len(tables), "table candidates")
if tables:
    # Isolate recognition quality from layout detection on ruled tables.
    recognizer = TableStructureRecognition(model_name="SLANeXt_wired", **cpu)
    with Image.open(source) as page:
        for i, block in enumerate(tables):
            path = out / f"table-{i}.png"
            page.crop(block["block_bbox"]).save(path)
            table = next(iter(recognizer.predict(str(path))))
            table.save_to_json(str(path.with_suffix(".json")))
