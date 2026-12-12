import { beforeEach, describe, expect, it } from "vitest";
import {
  DragTracker,
  filesFromTransfer,
  hasIngestHandler,
  ingestFiles,
  resetIngest,
  setIngestHandler,
} from "@/lib/ingest";

const file = (name: string) => new File([new Uint8Array([1, 2, 3])], name);

describe("file ingestion", () => {
  beforeEach(() => resetIngest());

  it("hands files to the registered workspace", () => {
    const got: string[][] = [];
    setIngestHandler((files, source) =>
      got.push([source, ...files.map((f) => f.name)]),
    );
    expect(ingestFiles([file("a.pdf"), file("b.pdf")], "picker")).toBe(true);
    expect(got).toEqual([["picker", "a.pdf", "b.pdf"]]);
  });

  it("imports one drop event exactly once", () => {
    let calls = 0;
    setIngestHandler(() => calls++);
    const event = {};
    ingestFiles([file("a.png")], "drop", event);
    ingestFiles([file("a.png")], "drop", event);
    ingestFiles([file("a.png")], "drop", {});
    expect(calls).toBe(2);
  });

  it("ignores empty imports", () => {
    let calls = 0;
    setIngestHandler(() => calls++);
    expect(ingestFiles([], "paste")).toBe(false);
    expect(calls).toBe(0);
  });

  it("holds files until a workspace registers (drop on a page without one)", () => {
    expect(hasIngestHandler()).toBe(false);
    ingestFiles([file("x.docx")], "drop");
    const got: string[] = [];
    setIngestHandler((files) => got.push(...files.map((f) => f.name)));
    expect(got).toEqual(["x.docx"]);
  });

  it("unregisters only its own handler", () => {
    const off1 = setIngestHandler(() => {});
    const off2 = setIngestHandler(() => {});
    off1();
    expect(hasIngestHandler()).toBe(true);
    off2();
    expect(hasIngestHandler()).toBe(false);
  });
});

describe("external vs internal drags", () => {
  it("treats OS file drags as external and page drags as internal", () => {
    const t = new DragTracker();
    expect(t.isExternalFileDrag(["Files"])).toBe(true);
    expect(t.isExternalFileDrag(["text/plain"])).toBe(false);
    expect(t.isExternalFileDrag(null)).toBe(false);
    t.start(); // dragstart fired in this document: a slide, page or image
    expect(t.isExternalFileDrag(["Files", "text/uri-list"])).toBe(false);
    t.end();
    expect(t.isExternalFileDrag(["Files"])).toBe(true);
  });
});

describe("extracting dropped files", () => {
  it("reads items, skips directories and non-files, falls back to files", () => {
    const a = file("a.jpg");
    const b = file("b.jpg");
    const dt = {
      items: [
        {
          kind: "file",
          getAsFile: () => a,
          webkitGetAsEntry: () => ({ isDirectory: false }),
        },
        {
          kind: "file",
          getAsFile: () => null,
          webkitGetAsEntry: () => ({ isDirectory: true }),
        },
        { kind: "string", getAsFile: () => null },
      ],
      files: [a, b],
    } as unknown as DataTransfer;
    expect(filesFromTransfer(dt)).toEqual([a]);
    const noItems = { items: [], files: [a, b] } as unknown as DataTransfer;
    expect(filesFromTransfer(noItems)).toEqual([a, b]);
    expect(filesFromTransfer(null)).toEqual([]);
  });
});
