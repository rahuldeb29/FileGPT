"""How close compressed PDFs look to their original. Called by scripts/bench-compare.mjs.

    python scripts/pdf-quality.py <original.pdf> <copy.pdf> [<copy.pdf> ...]

PyMuPDF draws every page, so nothing here shares code with the compressor. One JSON line per copy:
  view    mean structural similarity at the size a page is read at
  zoom    the same when the page is enlarged, where softness starts to show
  detail  the enlarged score for the busiest quarter of the picture: lettering and edges
  words   the text that can be selected is unchanged
"""
from pathlib import Path
import json
import sys

import numpy as np

sys.path.insert(0, str(Path(".model-cache/bench-libs").resolve()))
import pymupdf

pymupdf.TOOLS.mupdf_display_errors(False)
READ, ENLARGED = 100, 200
MOST_PAGES = 2
# A poster drawn like a letter would be one very large picture. Its corner shows the same lettering.
MOST_POINTS = 900


def gray(page, dpi):
    clip = page.rect & pymupdf.Rect(0, 0, MOST_POINTS, MOST_POINTS)
    pix = page.get_pixmap(dpi=dpi, colorspace=pymupdf.csGRAY, clip=clip)
    return np.frombuffer(pix.samples, np.uint8).reshape(pix.height, pix.stride)[:, : pix.width].astype(np.float32)


def window(x, n=8, step=4):
    """Mean of 8 by 8 squares that overlap by half."""
    h, w = (x.shape[0] // step) * step, (x.shape[1] // step) * step
    small = x[:h, :w].reshape(h // step, step, w // step, step).mean((1, 3))
    return (small[1:, 1:] + small[:-1, 1:] + small[1:, :-1] + small[:-1, :-1]) / 4


def similarity(a, b):
    ma, mb = window(a), window(b)
    va, vb = window(a * a) - ma * ma, window(b * b) - mb * mb
    both = window(a * b) - ma * mb
    score = ((2 * ma * mb + 6.5) * (2 * both + 58.5)) / ((ma * ma + mb * mb + 6.5) * (va + vb + 58.5))
    return score, va


original = pymupdf.open(sys.argv[1])
pages = range(min(MOST_PAGES, len(original)))
drawn = [(gray(original[i], READ), gray(original[i], ENLARGED)) for i in pages]
text = [original[i].get_text("words") for i in pages]
for path in sys.argv[2:]:
    copy = pymupdf.open(path)
    view, zoom, detail = [], [], []
    for i in pages:
        near = similarity(drawn[i][0], gray(copy[i], READ))[0]
        score, activity = similarity(drawn[i][1], gray(copy[i], ENLARGED))
        view.append(near.mean())
        zoom.append(score.mean())
        busy = activity >= np.quantile(activity, 0.75)
        detail.append(score[busy].mean())
    row = {
        "name": Path(path).name,
        "from": Path(path).parent.name,
        "view": round(float(np.mean(view)), 4),
        "zoom": round(float(np.mean(zoom)), 4),
        "detail": round(float(np.mean(detail)), 4),
        "words": all([w[4] for w in copy[i].get_text("words")] == [w[4] for w in text[i]] for i in pages),
        "pages": len(copy) == len(original),
    }
    print(json.dumps(row), flush=True)
