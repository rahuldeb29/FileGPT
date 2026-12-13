"""Optional offline benchmark. Run with an isolated pdf2docx and PyMuPDF installation."""
from pathlib import Path
import sys
from zipfile import ZipFile
from xml.etree import ElementTree as ET

if Path(".model-cache/bench-libs").is_dir():
    sys.path.insert(0, str(Path(".model-cache/bench-libs").resolve()))
import pymupdf
from pdf2docx import Converter

out = Path(".model-cache/fidelity/alternative")
out.mkdir(parents=True, exist_ok=True)
ns = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
for arg in sys.argv[1:]:
    file = Path(arg)
    dest = out / (file.stem + ".docx")
    with pymupdf.open(file) as pdf:
        print(file.name, len(pdf), "pages, native characters", sum(len(p.get_text().strip()) for p in pdf))
    converter = Converter(str(file))
    try:
        converter.convert(str(dest), multi_processing=False)
        with ZipFile(dest) as doc:
            root = ET.fromstring(doc.read("word/document.xml"))
            print(file.name, "editable characters", sum(len(n.text or "") for n in root.iter(ns+"t")),
                  "tables", len(list(root.iter(ns+"tbl"))), "pictures", len(list(root.iter(ns+"drawing"))))
    except Exception as exc:
        print(type(exc).__name__, str(exc)[:250])
    finally:
        converter.close()
