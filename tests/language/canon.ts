/**
 * Scores the interpreter against the notation in workspaces.ts. Plans are compared after
 * resolving every page to a number and every id to the file it came from, so two ways of
 * writing the same work score the same and different work never does.
 */
import { interpret, type Context } from "@/core/language/interpret";
import { indexOf, type Plan, type Position } from "@/core/plan";
import { planStage, stagesOf, type Artifact } from "@/core/workflow";
import { WORKSPACES, type Case, type CaseFile } from "./workspaces";

export interface Op {
  name: string;
  files: string[];
  args: Record<string, string>;
}
export const artifacts = (files: readonly CaseFile[]): Artifact[] =>
  files.map((f, i) => ({
    id: "f" + i,
    name: f.name,
    kind: f.kind,
    bytes: f.kb * 1024,
    pages: f.pages,
    width: f.size?.[0],
    height: f.size?.[1],
    color: f.color,
  }));

const text = (s: unknown) => String(s).toLowerCase().replace(/\s+/g, "~");

/** The work a plan describes, in the notation the cases use. */
export function canon(plan: Plan, context: Context): Op[] {
  let files: Artifact[] = [...context.files];
  const names = new Map(files.map((f) => [f.id, f.name]));
  const label = (id: string) => names.get(id) ?? "*";
  const ops: Op[] = [];
  let parts: readonly Artifact[] = [];
  const add = (
    name: string,
    on: readonly Artifact[],
    args: Record<string, unknown> = {},
  ) =>
    ops.push({
      name,
      files: on.map((f) => label(f.id)),
      args: Object.fromEntries(
        Object.entries(args)
          .filter(([, v]) => v !== undefined)
          .map(([k, v]) => [k, String(v)]),
      ),
    });
  for (const group of stagesOf(plan)) {
    const start = files;
    for (const [k, step] of group.entries()) {
      const all = step.on
        ? step.on.map((id) => files.find((f) => f.id === id)!)
        : files;
      const doc =
        all.find((f) => f.kind === "pdf" || f.kind === "pptx") ?? all[0]!;
      // Page numbers in one instruction mean the pages as they were, unless it says "then".
      const seen = "sequential" in step && step.sequential ? doc : undefined;
      const pages =
        (seen ?? start.find((f) => f.id === doc.id) ?? doc).pages ?? 1;
      const images = files.filter((f) =>
        ["jpeg", "png", "webp"].includes(f.kind),
      );
      const n = (p: Position, total = pages) => indexOf(p, total) + 1;
      const range = (a: Position, b: Position, total?: number) =>
        n(a, total) === n(b, total)
          ? String(n(a, total))
          : n(a, total) + "-" + n(b, total);
      const anchor = (a?: string) => a?.replace(" ", "-");
      switch (step.op) {
        case "place": {
          const image = [images[Number(step.image) - 1]!];
          if (step.mode === "new")
            add("insert", image, {
              [step.relative ?? "page"]:
                step.page === "last"
                  ? (doc.pages ?? 0) + (step.relative ? 0 : 1)
                  : step.page,
            });
          else if (step.mode === "insert")
            add("place", image, {
              page: step.page === "last" ? doc.pages : step.page,
              anchor: anchor(step.anchor),
            });
          else
            add(
              step.mode === "move" ? "move-image" : step.mode + "-image",
              image,
              {
                page: step.page === "last" ? doc.pages : step.page,
                anchor: anchor(step.anchor),
              },
            );
          break;
        }
        case "slideImage":
          add("place", [all.find((f) => f.kind !== "pptx")!], {
            page: step.slide,
          });
          break;
        case "extract":
          add("keep", [doc], { pages: step.pages });
          break;
        case "retain":
          add("keep", [doc], {
            pages: step.ranges.map(([a, b]) => range(a, b)).join(","),
          });
          break;
        case "trim":
        case "remove": {
          const part =
            step.op === "remove" && step.source
              ? [parts[Number(step.source) - 1]!]
              : [doc];
          // Pages of one source are counted inside that source.
          const own = part[0] === doc ? undefined : part[0]!.pages;
          const pages =
            step.op === "trim"
              ? step.edge === "first"
                ? range(1, step.count)
                : range(step.count === 1 ? "last" : -step.count, "last")
              : range(
                  step.start as Position,
                  step.end ?? (step.start as Position),
                  own,
                );
          const last = ops.at(-1);
          if (last?.name === "remove" && last.files[0] === label(part[0]!.id))
            last.args.pages += "," + pages;
          else add("remove", part, { pages });
          break;
        }
        case "move": {
          const part = step.source ? parts[Number(step.source) - 1]! : doc;
          add("move", [part], {
            from: step.until
              ? range(step.from as Position, step.until)
              : n(step.from as Position, part.pages),
            to: n(step.to),
          });
          break;
        }
        case "swap":
          add("swap", [doc], { a: n(step.a), b: n(step.b) });
          break;
        case "alternate":
          add("alternate", all);
          break;
        case "copy":
          add("copy", [doc], {
            from: n(step.from),
            to: n(step.to, (doc.pages ?? 0) + 1),
          });
          break;
        case "found":
          add("found", all, {
            find: step.find,
            title: step.title && text(step.title),
            to: step.to === undefined ? undefined : n(step.to),
            as: step.as === "to" ? undefined : step.as,
          });
          break;
        case "blank":
          add("blank", [doc], {
            count: step.count,
            after: step.after === 0 ? 0 : n(step.after),
          });
          break;
        case "keep":
          add("pin", [doc], { page: n(step.at) });
          break;
        case "compress":
          add("compress", all, {
            kb: step.targetKB,
            level: step.targetKB ? undefined : (step.level ?? "auto"),
          });
          break;
        case "word":
        case "scanWord":
          add("convert", all, { to: "docx" });
          break;
        case "pdf":
        case "imagesPdf":
          add("convert", all, { to: "pdf" });
          break;
        case "convert":
          add("convert", all, { to: step.format, pages: step.pages });
          break;
        case "resize":
          add("resize", all, { width: step.width, height: step.height });
          break;
        case "merge":
          parts = all;
          add("merge", all);
          break;
        case "tool": {
          const p = step.params;
          switch (step.id) {
            case "image-crop":
              add("crop", all, { width: p.width, height: p.height });
              break;
            case "image-rotate":
              if (p.flip !== "none") add("flip", all, { axis: p.flip });
              else add("rotate", all, { angle: p.rotate });
              break;
            case "pdf-rotate":
              add("rotate", all, {
                angle: p.angle,
                pages: p.pages || undefined,
              });
              break;
            case "pdf-ocr":
              add("ocr", all);
              break;
            case "pdf-protect":
              add("protect", all, { password: text(p.password) });
              break;
            case "pdf-unlock":
              add("unlock", all, { password: text(p.password) });
              break;
            case "pdf-watermark":
              add("watermark", all, { text: text(p.text) });
              break;
            case "pdf-page-numbers":
              add("numbers", all, { position: p.position });
              break;
            case "pdf-split":
              add("split", all, p);
              break;
            case "xlsx-consolidate":
              add("consolidate", all);
              break;
            case "archive-extract":
              add("unzip", all);
              break;
            case "zip-merge":
              add("merge", all);
              break;
            case "docx-find-replace":
              add("replace", all, {
                find: text(p.find),
                replace: text(p.replace),
              });
              break;
            case "xlsx-remove-rows":
              add("rows", all, { empty: p.empty, duplicates: p.duplicates });
              break;
            case "csv-clean":
              add("rows", all, {
                empty: p.dropEmpty ?? true,
                duplicates: p.dedupe ?? true,
              });
              break;
            default:
              add(step.id, all);
          }
          break;
        }
        default:
          add(step.op, step.op === "undo" || step.op === "redo" ? [] : all);
      }
      if (step.op === "undo" || step.op === "redo" || step.op === "keep")
        continue;
      // Steps that share a stage are measured together, from the files it started with.
      files = planStage(start, group.slice(0, k + 1)).files;
    }
  }
  return ops;
}

export function expected(spec: string): Op[] {
  return spec.split(";").map((part) => {
    const [name, ...rest] = part.trim().split(/\s+/);
    const args: Record<string, string> = {};
    let files: string[] = [];
    for (const r of rest) {
      const eq = r.indexOf("=");
      if (eq > 0) args[r.slice(0, eq)] = r.slice(eq + 1);
      else files = r.split(",");
    }
    return { name: name!, files, args };
  });
}
/** "1,2" and "1-2" are the same pages, and so are "4,5" and "5,4" when removing. */
const pageSet = (s: string) =>
  s
    .split(",")
    .flatMap((part) => {
      const [a, b = a] = part.split("-").map(Number);
      return Array.from({ length: b! - a! + 1 }, (_, i) => a! + i);
    })
    .join();
const spelled = (v: string) => (v === "jpg" ? "jpeg" : v);
const sameValue = (key: string, got: string, want: string) =>
  spelled(got) === spelled(want) ||
  (key === "pages" &&
    /^[\d,-]+$/.test(got) &&
    /^[\d,-]+$/.test(want) &&
    !got.endsWith("-") &&
    pageSet(got) === pageSet(want));
const sameFiles = (a: Op, b: Op) =>
  // "combine everything into one PDF": a file that is a PDF already needs no conversion.
  (a.name === "convert" &&
    b.args.to === "pdf" &&
    b.files.length > a.files.length &&
    a.files.every((f) => b.files.includes(f)) &&
    b.files.every((f) => a.files.includes(f) || f.endsWith(".pdf"))) ||
  // "merge *": whatever the step before produced.
  (b.name === "merge" && b.files.join() === "*") ||
  ([...a.files].sort().join() === [...b.files].sort().join() &&
    // The order of a merge is part of the request.
    (b.name !== "merge" || a.files.join() === b.files.join()));
const sameArgs = (got: Op, want: Op) =>
  Object.entries(want.args).every(([k, v]) =>
    v.split("|").some((w) => sameValue(k, got.args[k] ?? "", w)),
  ) &&
  Object.keys(got.args).every(
    (k) => k in want.args || OPTIONAL.has(got.name + "." + k),
  );
/** "after page 13" and "as page 14" put a picture in the same place. */
const sameSpot = (got: Op, want: Op) =>
  got.name === "insert" &&
  !!got.args.after &&
  !!want.args.page?.split("|").includes(String(Number(got.args.after) + 1));
/** Details a case may leave unsaid. */
const OPTIONAL = new Set(["numbers.position"]);

export interface Score {
  case: Case;
  status: string;
  got: string;
  /** The right operations, in order. */
  intent: boolean;
  files: boolean;
  params: boolean;
  exact: boolean;
}
export const show = (ops: Op[]) =>
  ops
    .map((o) =>
      [
        o.name,
        o.files.join(","),
        ...Object.entries(o.args).map(([k, v]) => k + "=" + v),
      ]
        .filter(Boolean)
        .join(" "),
    )
    .join(" ; ");

export function score(c: Case): Score {
  const [workspace, instruction, spec, before = []] = c;
  let context: Context = { files: artifacts(WORKSPACES[workspace]) };
  const originals = context.files;
  const past: Context[] = [],
    future: Context[] = [];
  for (const said of before) {
    const r = interpret(said, context);
    if (r.status !== "ready")
      return blank(c, "setup: " + r.status, said + " → " + r.message);
    if (r.plan[0]!.op === "undo" || r.plan[0]!.op === "redo") {
      const [from, to] =
        r.plan[0]!.op === "undo" ? [past, future] : [future, past];
      to.push(context);
      context = from.pop() ?? context;
      continue;
    }
    past.push(context);
    context = r.next;
  }
  const reading = interpret(instruction, context);
  if (spec === "ask" || spec === "no") {
    // A request outside the app must not run anything. A vague one must lead to a question.
    const ok =
      spec === "ask"
        ? reading.status === "clarify"
        : reading.status === "clarify" || reading.status === "unsupported";
    return {
      case: c,
      status: reading.status,
      got:
        reading.status === "ready"
          ? show(canon(reading.plan, context))
          : reading.message,
      intent: ok,
      files: ok,
      params: ok,
      exact: ok,
    };
  }
  if (reading.status !== "ready")
    return blank(c, reading.status, reading.message);
  // Names of files as the person first added them.
  const named = {
    ...context,
    // A correction is planned from the files as they were before the request it corrects.
    files: (reading.over ?? context.files).map((f) => ({
      ...f,
      name: originals.find((o) => o.id === f.id)?.name ?? "*",
    })),
  };
  const got = canon(reading.plan, named),
    want = expected(spec);
  const intent =
    got.length === want.length && got.every((g, i) => g.name === want[i]!.name);
  const files = intent && got.every((g, i) => sameFiles(g, want[i]!));
  const params =
    intent &&
    got.every((g, i) => sameArgs(g, want[i]!) || sameSpot(g, want[i]!));
  return {
    case: c,
    status: "ready",
    got: show(got),
    intent,
    files,
    params,
    exact: files && params,
  };
}
const blank = (c: Case, status: string, got: string): Score => ({
  case: c,
  status,
  got,
  intent: false,
  files: false,
  params: false,
  exact: false,
});

/** A case from unseen.json, where `||` separates answers that are equally right. */
export interface Unseen {
  ws: Case[0];
  text: string;
  want: string;
  before?: string[];
  from?: string;
}
export function scoreAny(c: Unseen): Score {
  const scores = c.want
    .split("||")
    .map((want) => score([c.ws, c.text, want.trim(), c.before]));
  return scores.find((s) => s.exact) ?? scores[0]!;
}

export function summary(scores: readonly Score[]) {
  const runnable = scores.filter((s) => !["ask", "no"].includes(s.case[2]));
  const rate = (n: number, of: number) => Math.round((1000 * n) / of) / 10;
  const n = scores.length;
  return {
    cases: n,
    "intent %": rate(scores.filter((s) => s.intent).length, n),
    "file reference %": rate(scores.filter((s) => s.files).length, n),
    "parameter %": rate(scores.filter((s) => s.params).length, n),
    "exact plan %": rate(scores.filter((s) => s.exact).length, n),
    "compiles to a valid workflow %": rate(
      runnable.filter((s) => s.status === "ready").length,
      runnable.length,
    ),
    "unnecessary clarification %": rate(
      runnable.filter((s) => s.status !== "ready").length,
      runnable.length,
    ),
    "incorrect operation %": rate(
      scores.filter((s) => s.status === "ready" && !s.exact).length,
      n,
    ),
  };
}
