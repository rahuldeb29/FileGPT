"""Compare Word's own layout of a converted DOCX with the original PDF.

Called by scripts/word-bench.ts. PyMuPDF reads both PDFs, so the measurement
shares no code with the converter. Install it into .model-cache/bench-libs.
"""
from collections import defaultdict
from difflib import SequenceMatcher
from pathlib import Path
from statistics import median
from zipfile import ZipFile
import json
import re
import sys
import unicodedata

import numpy as np

# numpy comes from this Python. The folder below may hold one built for another version.
sys.path.insert(0, str(Path(".model-cache/bench-libs").resolve()))
import pymupdf

pymupdf.TOOLS.mupdf_display_errors(False)
out = Path(sys.argv[1])


def norm(s):
    s = unicodedata.normalize("NFKC", s).replace("\u00ad", "")
    return s.replace("\u2010", "-").replace("\u2011", "-").strip()


def words(page):
    """Words with exact glyph boxes, font size, weight and a line number."""
    found, line_no = [], 0
    for block in page.get_text("rawdict", flags=pymupdf.TEXT_PRESERVE_LIGATURES)["blocks"]:
        for line in block.get("lines", []):
            line_no += 1
            current = None
            for span in line["spans"]:
                bold = bool(span["flags"] & 16) or bool(re.search("bold|black|heavy|semibold|cmbx", span["font"], re.I))
                for ch in span["chars"]:
                    if not ch["c"].strip() or ch["c"] == "\ufffd":
                        current = None
                        continue
                    x0, _, x1, _ = ch["bbox"]
                    if current and x0 - current["x1"] > span["size"] * 0.22 and line["dir"][0] > 0.9:
                        current = None
                    if not current:
                        current = {"t": "", "x0": x0, "y": ch["origin"][1], "size": span["size"], "bold": bold,
                                   "line": line_no, "font": span["font"]}
                        found.append(current)
                    current["t"] += ch["c"]
                    current["x1"] = x1
    for w in found:
        w["t"] = norm(w["t"])
    return [w for w in found if w["t"]]


def match(a, b):
    """Pair equal words, nearest first."""
    index = defaultdict(list)
    for j, w in enumerate(b):
        index[w["t"]].append(j)
    pairs = sorted(
        (abs(w["x0"] - b[j]["x0"]) + abs(w["y"] - b[j]["y"]), i, j) for i, w in enumerate(a) for j in index[w["t"]]
    )
    left, right, result = set(), set(), []
    for _, i, j in pairs:
        if i not in left and j not in right:
            left.add(i)
            right.add(j)
            result.append((a[i], b[j]))
    return result


def gray(page, size):
    pix = page.get_pixmap(matrix=pymupdf.Matrix(size[0] / page.rect.width, size[1] / page.rect.height),
                          colorspace=pymupdf.csGRAY, alpha=False)
    data = np.frombuffer(pix.samples, np.uint8).reshape(pix.height, pix.stride)[:, : pix.width]
    return data[: size[1], : size[0]].astype(float)


def visual(p, q):
    w, h = int(p.rect.width) // 8 * 8, int(p.rect.height) // 8 * 8
    a, b = gray(p, (w, h)), gray(q, (w, h))
    h, w = min(a.shape[0], b.shape[0]) // 8 * 8, min(a.shape[1], b.shape[1]) // 8 * 8
    cut = lambda m: m[:h, :w].reshape(h // 8, 8, w // 8, 8).transpose(0, 2, 1, 3).reshape(-1, 64)
    a, b = cut(a), cut(b)
    ma, mb = a.mean(1), b.mean(1)
    cov = ((a - ma[:, None]) * (b - mb[:, None])).mean(1)
    s = ((2 * ma * mb + 6.5) * (2 * cov + 58.5)) / ((ma**2 + mb**2 + 6.5) * (a.var(1) + b.var(1) + 58.5))
    ink = (a.min(1) < 200) | (b.min(1) < 200)
    return float(s.mean()), float(s[ink].mean()) if ink.any() else 1.0


def pictures(page):
    return [pymupdf.Rect(i["bbox"]) & page.rect for i in page.get_image_info()]


def overlap(a, b):
    both = pymupdf.Rect(a) & b
    area = both.get_area() if not both.is_empty else 0
    return area / max(1, a.get_area() + b.get_area() - area)


def docx(path):
    xml = ZipFile(path).read("word/document.xml").decode("utf8")
    text = lambda x: "".join(re.findall(r"<w:t(?: [^>]*)?>([^<]*)</w:t>", x))
    full = text(xml)
    boxed = sum(len(text(p)) for p in re.findall(r"<w:p>(?:(?!</w:p>).)*?<w:framePr.*?</w:p>", xml, re.S))
    boxed += sum(len(text(p)) for p in re.findall(r"<w:txbxContent>.*?</w:txbxContent>", xml, re.S))
    spaced = re.sub(r"</w:p>|<w:br/>|<w:tab/>", " ", xml)
    unescape = lambda s: s.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", '"').replace("&amp;", "&")
    order = norm(unescape(re.sub(r"<[^>]+>", "", spaced))).split()
    return {"tables": xml.count("<w:tbl>"), "boxed": boxed / max(1, len(full)), "words": order}


rows = []
for item in json.loads((out / "list.json").read_text("utf8")):
    row = {"case": item["name"], "cpu": item.get("cpu"), "kb": round(item.get("size", 0) / 1024)}
    rows.append(row)
    target = out / (item["name"] + ".word.pdf")
    if not target.exists():
        row["failed"] = item["notes"][-1:] or ["Word could not export it"]
        continue
    src, dst = pymupdf.open(item["file"]), pymupdf.open(target)
    row["pages"] = [len(src), len(dst)]
    total = matched = close = near = lines = intact = sized = weighted = 0
    shifts, ssim, inked, images, stream = [], [], [], [], []
    for i, p in enumerate(src):
        a = words(p)
        total += len(a)
        stream += [w["t"] for w in a]
        if i >= len(dst):
            continue
        q = dst[i]
        b = words(q)
        pairs = match(a, b)
        matched += len(pairs)
        by_line = defaultdict(list)
        for w in a:
            by_line[w["line"]].append(w)
        where = {id(w): v for w, v in pairs}
        for w, v in pairs:
            dx, dy = abs((w["x0"] + w["x1"] - v["x0"] - v["x1"]) / 2), abs(w["y"] - v["y"])
            shifts.append(max(dx, dy))
            close += max(dx, dy) <= 2
            near += max(dx, dy) <= 5
            sized += abs(w["size"] - v["size"]) <= 0.55
            weighted += w["bold"] == v["bold"]
        for group in by_line.values():
            if len(group) < 2:
                continue
            lines += 1
            ys = [where[id(w)]["y"] for w in group if id(w) in where]
            intact += len(ys) == len(group) and max(ys) - min(ys) < 4 + max(w["y"] for w in group) - min(w["y"] for w in group)
        s, k = visual(p, q)
        ssim.append(s)
        inked.append(k)
        there = pictures(q)
        images += [max([overlap(r, t) for t in there] or [0]) for r in pictures(p) if r.get_area() > 60]
    info = docx(out / (item["name"] + ".docx"))
    # Reading order. The producer writes text in document order, so compare with that.
    order = SequenceMatcher(None, stream, info["words"], autojunk=False).ratio()
    row.update(
        words=total, recall=matched / max(1, total), within2=close / max(1, total), within5=near / max(1, total),
        shift50=median(shifts) if shifts else None, shift95=float(np.percentile(shifts, 95)) if shifts else None,
        lines=intact / max(1, lines), size=sized / max(1, matched), weight=weighted / max(1, matched), order=order,
        images=[round(v, 2) for v in images], tables=info["tables"], boxed=info["boxed"],
        ssim=float(np.mean(ssim)), ink=float(np.mean(inked)))
    # Side by side pictures for the visual check.
    for i in range(max(len(src), len(dst))):
        sheet = pymupdf.open()
        size = (src[i] if i < len(src) else dst[i]).rect
        page = sheet.new_page(width=size.width * 2 + 30, height=size.height + 20)
        page.draw_rect(page.rect, fill=(0.35, 0.4, 0.45), color=None)
        for n, d in enumerate((src, dst)):
            if i < len(d):
                box = pymupdf.Rect(10 + n * (size.width + 10), 10, 10 + n * (size.width + 10) + size.width, 10 + size.height)
                page.draw_rect(box, fill=(1, 1, 1), color=None)
                page.show_pdf_page(box, d, i)
        page.get_pixmap(dpi=100).save(out / f"{item['name']}-{i + 1}.png")

(out / "scores.json").write_text(json.dumps(rows, indent=1), "utf8")
head = "case pages words recall <=2pt <=5pt med p95 lines size bold order tbl boxed ssim ink cpu".split()
print("{:26}{:>7}".format(*head[:2]) + "".join(f"{h:>8}" for h in head[2:]) + "  images")
done = [r for r in rows if "pages" in r]
for r in rows:
    if "pages" not in r:
        print(f"{r['case']:26} FAILED {r['failed']}")
        continue
    cells = [r["words"], r["recall"], r["within2"], r["within5"], r["shift50"], r["shift95"], r["lines"], r["size"],
             r["weight"], r["order"], r["tables"], r["boxed"], r["ssim"], r["ink"], r["cpu"]]
    text = "".join(f"{c:>8}" if isinstance(c, int) else f"{c:>8.2f}" if c is not None else f"{'-':>8}" for c in cells)
    print(f"{r['case'][:25]:26}{r['pages'][0]:>4}/{r['pages'][1]:<2}{text}  {r['images'][:6]}")
if done:
    mean = lambda k: sum(r[k] for r in done) / len(done)
    print("MEAN " + " ".join(f"{k}={mean(k):.3f}" for k in "recall within2 within5 lines size weight order ssim ink".split()),
          f"pages kept={sum(r['pages'][0] == r['pages'][1] for r in done)}/{len(rows)}")
