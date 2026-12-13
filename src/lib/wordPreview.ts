import { strFromU8, unzipSync } from "fflate";

// docx-preview does not implement Word's page frames or horizontal scaling,
// and treats wrapNone as relative to the paragraph. Read these properties
// from the exported package only. Never use the input PDF to paint a preview.
export function positionWordPreview(bytes: Uint8Array, container: HTMLElement) {
  const data = unzipSync(bytes, {
    filter: (f) => f.name === "word/document.xml",
  })["word/document.xml"];
  const doc = new DOMParser().parseFromString(
    strFromU8(data),
    "application/xml",
  );
  const descendants = (el: Document | Element, name: string) =>
    Array.from(el.getElementsByTagNameNS("*", name));
  const value = (el: Element, name: string) =>
    Number(el.getAttribute("w:" + name));
  const key = (s: string) => s.replace(/\s/g, "");
  const byText = new Map<string, HTMLElement[]>();
  const measure = document.createElement("canvas").getContext("2d");
  for (const section of container.querySelectorAll<HTMLElement>(
    "section.docx",
  )) {
    section.style.position = "relative";
    section.style.isolation = "isolate";
    for (const p of section.querySelectorAll<HTMLElement>("article p")) {
      const k = key(p.textContent ?? "");
      if (!k) continue;
      const group = byText.get(k) ?? [];
      group.push(p);
      byText.set(k, group);
    }
  }
  for (const p of descendants(doc, "p")) {
    const k = key(
      descendants(p, "t")
        .map((t) => t.textContent)
        .join(""),
    );
    const el = byText.get(k)?.shift();
    if (!el) continue;
    const frame = descendants(p, "framePr")[0];
    if (frame && frame.getAttribute("w:hAnchor") === "page") {
      Object.assign(el.style, {
        position: "absolute",
        left: value(frame, "x") / 20 + "pt",
        top: value(frame, "y") / 20 + "pt",
        width: value(frame, "w") / 20 + "pt",
        margin: "0",
      });
    }
    const spans = Array.from(
      el.querySelectorAll<HTMLElement>(":scope > span,:scope > a > span"),
    ).filter((s) => key(s.textContent ?? ""));
    const runs = descendants(p, "r").filter((r) =>
      descendants(r, "t").some((t) => key(t.textContent ?? "")),
    );
    if (!measure || spans.length !== runs.length) continue;
    runs.forEach((r, i) => {
      const scale = descendants(r, "w")[0];
      const s = spans[i],
        text = s.textContent;
      if (!scale || !text || descendants(r, "tab").length) return;
      const style = getComputedStyle(s);
      measure.font =
        style.fontStyle +
        " " +
        style.fontWeight +
        " " +
        style.fontSize +
        " " +
        style.fontFamily;
      const adjustment =
        (measure.measureText(text).width * (value(scale, "val") / 100 - 1)) /
        text.length;
      s.style.letterSpacing =
        (parseFloat(style.letterSpacing) || 0) + adjustment + "px";
    });
  }
  const drawings = Array.from(
    container.querySelectorAll<HTMLElement>("article p > span > div"),
  );
  const anchors = descendants(doc, "drawing");
  if (anchors.length !== drawings.length) return;
  anchors.forEach((drawing, i) => {
    const anchor = descendants(drawing, "anchor")[0];
    if (!anchor) return;
    const offsets = descendants(anchor, "posOffset").map(
      (n) => Number(n.textContent) / 12700,
    );
    const extent = descendants(anchor, "extent")[0];
    const el = drawings[i],
      section = el.closest("section.docx");
    if (!extent || !section || offsets.length !== 2) return;
    Object.assign(el.style, {
      position: "absolute",
      left: offsets[0] + "pt",
      top: offsets[1] + "pt",
      width: Number(extent.getAttribute("cx")) / 12700 + "pt",
      height: Number(extent.getAttribute("cy")) / 12700 + "pt",
      zIndex: anchor.getAttribute("behindDoc") === "1" ? "-1" : "1",
    });
    const color = descendants(anchor, "srgbClr")[0]?.getAttribute("val");
    if (color && /^[a-f0-9]{6}$/i.test(color))
      el.style.backgroundColor = "#" + color;
    section.appendChild(el);
  });
}
