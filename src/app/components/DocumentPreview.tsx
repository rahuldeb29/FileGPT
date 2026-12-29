"use client";
import { useState, useEffect } from "react";
import dynamic from "next/dynamic";
import type { UKind } from "@/core/docs/kinds";
import { adapterFor, type LoadedSource } from "@/lib/organizer/adapters";
import { OrgCtx } from "./organizer/context";
import { ItemFrame } from "./organizer/Thumbnail";
import { KIND_INFO } from "@/core/docs/kinds";
import { MediaPreview } from "./MediaPreview";
import { WordDocument } from "./WordDocument";
import { ImageStage } from "./ImageStage";
import { formatBytes } from "@/core/limits";
type Source = { file: File; id: string; kind?: UKind; bytes?: Uint8Array };
const PdfFileCanvas = dynamic(
  () => import("./PdfCanvas").then((m) => m.PdfFileCanvas),
  { ssr: false },
);
const fallback = (
  <p className="p-3 text-sm text-muted">
    Preview unavailable. You can still try processing this file.
  </p>
);
/** The fitted viewer needs a page count, not every page's dimensions.
 * Share its PDF.js document with the thumbnail and the main canvas. */
function FitPdf({ id, bytes }: { id: string; bytes: Uint8Array }) {
  const [result, set] = useState<{ bytes: Uint8Array; count: number }>();
  useEffect(() => {
    let live = true;
    const reader = import("@/lib/pdfRender").then((m) => m.sharePdf(bytes));
    void reader.then(
      (pdf) => {
        if (live) set({ bytes, count: pdf.doc.numPages });
      },
      () => {
        if (live) set({ bytes, count: 0 });
      },
    );
    return () => {
      live = false;
      void reader.then(
        (pdf) => pdf.close(),
        () => {},
      );
    };
  }, [bytes]);
  if (result?.bytes !== bytes)
    return <p className="text-sm text-muted">Rendering preview…</p>;
  if (!result.count) return fallback;
  return <PdfFileCanvas id={id} bytes={bytes} count={result.count} />;
}

export function Pages({
  kind,
  file,
  bytes,
  thumbnail = false,
}: {
  thumbnail?: boolean;
  kind: "pdf" | "pptx";
  file: File;
  bytes: Uint8Array;
}) {
  const [page, select] = useState(0),
    [loaded, load] = useState<{
      source: LoadedSource;
      adapter: ReturnType<typeof adapterFor>;
    } | null>();
  useEffect(() => {
    let live = true;
    const adapter = adapterFor(kind);
    void adapter.load("preview", file.name, bytes.slice()).then(
      (s) => {
        if (live) load(s.count ? { source: s, adapter } : null);
        else adapter.disposeAll();
      },
      () => {
        if (live) load(null);
      },
    );
    return () => {
      live = false;
      adapter.disposeAll();
    };
  }, [kind, file.name, bytes]);
  if (thumbnail && !loaded)
    return (
      <span
        className="format-icon"
        title={loaded === null ? "Preview unavailable" : "Loading preview"}
      >
        {kind.toUpperCase()}
      </span>
    );
  if (loaded === null) return fallback;
  if (!loaded) return <p className="text-sm text-muted">Rendering preview…</p>;
  const { source, adapter } = loaded;
  const noun = adapter.noun.one;
  const item = (n: number) => ({
    ...source.dims[n],
    id: String(n),
    sourceId: "preview",
    index: n,
    rotation: 0 as const,
  });
  return (
    <OrgCtx.Provider
      value={{
        adapter,
        sources: new Map([
          [
            "preview",
            {
              id: "preview",
              name: file.name,
              size: file.size,
              kind,
              color: 0,
              itemCount: source.count,
              meta: source.meta,
            },
          ],
        ]),
      }}
    >
      <div className={thumbnail ? "w-full" : "rounded-xl bg-paper p-3"}>
        <ItemFrame
          key={page}
          item={item(page)}
          stage={thumbnail ? 1 : 1.42}
          width={thumbnail ? 100 : 900}
          eager
          noun={noun}
        />
        {!thumbnail && (
          <>
            {kind === "pptx" && (
              <p className="text-center text-xs text-muted">
                Simplified slide preview. Charts and effects may differ.
              </p>
            )}
            <p className="my-2 text-center text-xs">
              {noun} {page + 1} of {source.count}
            </p>
            <div className="flex gap-2 overflow-x-auto">
              {source.dims.map((_, i) => (
                <button
                  type="button"
                  aria-current={page === i ? "page" : undefined}
                  aria-label={noun + " " + (i + 1)}
                  className={
                    "w-20 shrink-0 rounded-lg border p-1 text-xs " +
                    (page === i ? "border-ember" : "border-line")
                  }
                  key={i}
                  onClick={() => select(i)}
                >
                  <ItemFrame item={item(i)} stage={1} width={110} noun={noun} />
                  {i + 1}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </OrgCtx.Provider>
  );
}
type View = {
  text?: string;
  sheets?: { name: string; rows: string[][] }[];
  entries?: { name: string; size: number; text?: string }[];
};
async function read(file: File, kind: UKind, bytes: Uint8Array): Promise<View> {
  const input = { name: file.name, bytes };
  if (kind === "docx") {
    const { docxText } = await import("@/engines/office");
    return {
      text: new TextDecoder()
        .decode(docxText(input).outputs[0].bytes)
        .slice(0, 30000),
    };
  }
  if (kind === "xlsx") {
    const { checkZipBounds } = await import("@/engines/archive");
    checkZipBounds(bytes);
    const { loadWorkbook } = await import("@/engines/sheet");
    const wb = await loadWorkbook(input);
    return {
      sheets: wb.worksheets.map((sheet) => ({
        name: sheet.name,
        rows: Array.from({ length: Math.min(100, sheet.rowCount) }, (_, r) =>
          Array.from({ length: Math.min(25, sheet.columnCount) }, (_, c) =>
            sheet.getCell(r + 1, c + 1).text.slice(0, 300),
          ),
        ),
      })),
    };
  }
  if (kind === "zip" || kind === "tar" || kind === "gz") {
    const { extractArchive } = await import("@/engines/archive");
    return {
      entries: extractArchive(input, kind)
        .outputs.slice(0, 300)
        .map((o) => ({
          name: o.name,
          size: o.bytes.length,
          text: /\.(txt|md|csv|xml|json|yaml)$/i.test(o.name)
            ? new TextDecoder().decode(o.bytes.subarray(0, 2000))
            : undefined,
        })),
    };
  }
  return { text: new TextDecoder().decode(bytes.subarray(0, 30000)) };
}
/** A tiny extract of the real first worksheet or the document text. */
export function OfficeThumb({
  file,
  bytes,
  kind,
}: {
  file: File;
  bytes: Uint8Array;
  kind: "docx" | "xlsx";
}) {
  const [view, set] = useState<View>();
  useEffect(() => {
    let live = true;
    void read(file, kind, bytes).then(
      (v) => {
        if (live) set(v);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [file, kind, bytes]);
  const rows = view?.sheets?.[0]?.rows;
  if (!view?.text && !rows?.length)
    return <span className="format-icon">{kind.toUpperCase()}</span>;
  return (
    <span className="office-thumb" aria-hidden>
      {rows
        ? rows.slice(0, 10).map((row, r) => (
            <span key={r}>
              {row.slice(0, 4).map((cell, c) => (
                <span key={c}>{cell}</span>
              ))}
            </span>
          ))
        : view?.text?.slice(0, 450)}
    </span>
  );
}
function Content({
  file,
  kind,
  bytes,
}: {
  file: File;
  kind: UKind;
  bytes: Uint8Array;
}) {
  const [view, set] = useState<View | null>(),
    [index, select] = useState(0);
  useEffect(() => {
    let live = true;
    void read(file, kind, bytes).then(
      (v) => {
        if (live) set(v);
      },
      () => {
        if (live) set(null);
      },
    );
    return () => {
      live = false;
    };
  }, [file, bytes, kind]);
  if (view === null) return fallback;
  if (!view) return <p className="text-xs">Opening preview…</p>;
  return (
    <div className="max-h-[52vh] overflow-auto rounded-xl border border-line bg-paper p-4 text-sm">
      {view.text !== undefined && (
        <>
          <p className="mb-2 text-xs text-muted">Text preview</p>
          <pre className="whitespace-pre-wrap wrap-anywhere">{view.text}</pre>
        </>
      )}
      {view.entries?.map((e, n) => (
        <details
          key={n}
          style={{
            paddingLeft: Math.min(8, e.name.split("/").length - 1) * 12,
          }}
        >
          <summary>
            {e.name} · {formatBytes(e.size)}
          </summary>
          <pre className="whitespace-pre-wrap">
            {e.text ?? "Binary or unsupported preview"}
          </pre>
        </details>
      ))}
      {view.sheets && (
        <>
          <select
            aria-label="Worksheet"
            className="mb-2 rounded-lg bg-surface p-2"
            value={index}
            onChange={(e) => select(+e.target.value)}
          >
            {view.sheets.map((s, n) => (
              <option value={n} key={n}>
                {s.name}
              </option>
            ))}
          </select>{" "}
          · First 100 rows and 25 columns
          <table className="bg-surface">
            <tbody>
              {view.sheets[index]?.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((s, c) => (
                    <td
                      className="border border-line px-3 py-1 whitespace-nowrap"
                      key={c}
                    >
                      {s}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
export function DocumentPreview({
  items,
  fitPdf = false,
}: {
  items: readonly Source[];
  fitPdf?: boolean;
}) {
  const [index, select] = useState(0),
    i = Math.min(index, items.length - 1),
    source = items[i];
  if (!source?.bytes || !source.kind) return null;
  const { file, kind, bytes, id } = source;
  const group = KIND_INFO[kind].category;
  if (
    items.every((it) =>
      ["jpeg", "png", "webp", "bmp", "gif", "avif"].includes(it.kind ?? ""),
    )
  )
    return <ImageStage items={items} />;
  return (
    <div className="min-w-0" data-testid="document-preview">
      {items.length > 1 && (
        <select
          aria-label="Preview file"
          className="mb-2 max-w-full rounded-lg border border-line p-2 text-sm"
          value={i}
          onChange={(e) => select(+e.target.value)}
        >
          {items.map((it, n) => (
            <option key={it.id} value={n}>
              {it.file.name}
            </option>
          ))}
        </select>
      )}
      {group === "audio" || group === "video" ? (
        <MediaPreview key={id} file={file} video={group === "video"} rate={0} />
      ) : ["jpeg", "png", "webp", "bmp", "gif", "avif"].includes(kind) ? (
        <ImageStage key={id} items={[source]} />
      ) : kind === "docx" ? (
        <WordDocument
          key={id}
          bytes={bytes}
          fallback={<Content file={file} kind={kind} bytes={bytes} />}
        />
      ) : kind === "pdf" && fitPdf ? (
        <FitPdf key={id} id={id} bytes={bytes} />
      ) : kind === "pdf" || kind === "pptx" ? (
        <Pages key={id} file={file} kind={kind} bytes={bytes} />
      ) : [
          "xlsx",
          "zip",
          "gz",
          "tar",
          "csv",
          "tsv",
          "xml",
          "json",
          "yaml",
          "txt",
          "md",
          "html",
        ].includes(kind) ? (
        <Content key={id} file={file} kind={kind} bytes={bytes} />
      ) : (
        fallback
      )}
    </div>
  );
}
