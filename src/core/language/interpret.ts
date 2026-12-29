/**
 * Reads an instruction against the workspace and returns a validated workflow, one specific
 * question, or a plain statement of what isn't possible. It never returns part of a request:
 * words that were not understood, files that can't be told apart and settings an operation
 * rejects all stop here, before any file is touched.
 */
import { isImageFormat } from "../contracts/file";
import type { UKind } from "../docs/kinds";
import {
  indexOf,
  planSchema,
  rearranges,
  type Plan,
  type Position,
  type Step,
} from "../plan";
import {
  compileWorkflow,
  converter,
  formatName,
  planStage,
  stagesOf,
  deckOf,
  type Artifact,
  type Task,
} from "../workflow";
import { arrange } from "../organizer/arrange";
import { COLORS, FORMATS, NOUNS } from "./lexicon";
import { parse, Unsupported, type Frame, type Spot } from "./parse";
import { revise, type Last } from "./revise";
import { Trouble, type Noun, type Pages, type Range } from "./reader";
import { lex, stemOf, type AttachmentMention } from "./tokens";

/** A picture that an earlier instruction put into the document. */
export interface Placed {
  readonly image: string;
  readonly page: number;
  /** It has a page of its own, so moving the picture moves the page. */
  readonly own: boolean;
  /** Part of the saved page now. Its page can still move, the picture on it can't. */
  readonly baked?: boolean;
}
export interface Context {
  readonly files: readonly Artifact[];
  readonly mentions?: readonly AttachmentMention[];
  readonly originals?: readonly Artifact[];
  /** Only for the context-free syntax checker used before upload. */
  readonly syntaxOnly?: boolean;
  /** What the person is looking at or just produced. "It" and "the result" mean these. */
  readonly focus?: readonly string[];
  readonly placed?: readonly Placed[];
  /** Files the person left out. Only naming one brings it back in. */
  readonly unticked?: readonly string[];
  /** The page in view, 1-based. */
  readonly page?: number;
  readonly last?: Last & {
    readonly focus?: readonly string[];
    readonly placed?: readonly Placed[];
  };
  /** Answers to earlier questions about this same instruction, by slot. */
  readonly answers?: Readonly<Record<string, string>>;
  /** The files are one sequence of pages already, as in the page organizer. */
  readonly combined?: boolean;
}
export interface Option {
  readonly label: string;
  readonly value: string;
}
export type Reading =
  | {
      status: "ready";
      plan: Plan;
      /** A correction: the plan replaces the last one and starts from these files. */
      over?: readonly Artifact[];
      sourceVersion?: "previous" | "original";
      /** The workspace as it should look afterwards. */
      next: Context;
      notes: string[];
    }
  | { status: "clarify"; message: string; slot?: string; options: Option[] }
  /** Understood, and nothing has to change. */
  | { status: "note"; message: string }
  | { status: "unsupported"; message: string };

class Ask extends Trouble {
  constructor(
    message: string,
    readonly slot: string,
    readonly options: Option[],
  ) {
    super(message);
  }
}
export const MAX_INSTRUCTION = 1000;

export function interpret(text: string, context: Context): Reading {
  try {
    if (text.length > MAX_INSTRUCTION)
      throw new Trouble("Split this request into shorter steps.");
    const lexed = lex(text, context.files, context.mentions, context.answers);
    if (lexed.invalidNumber)
      throw new Trouble(
        "Use positive numbers for sizes, dimensions and page numbers.",
      );
    if (lexed.stale)
      throw new Trouble(
        "That attachment was removed or its mention changed. Select it again with @.",
      );
    if (lexed.ambiguous) {
      const { name, indices, start } = lexed.ambiguous;
      throw new Ask(
        `Which copy of “${name}” should I use?`,
        "mention:" + start,
        indices.map((i) => ({
          label: `${context.files[i]!.name} (file ${i + 1})`,
          value: context.files[i]!.id,
        })),
      );
    }
    if (!lexed.words.length)
      throw new Trouble("Say what you would like to do.");
    const correction = context.mentions?.length
      ? null
      : corrected(text, lexed.words, context);
    if (correction) return correction;
    const vocabulary = new Set(
      context.files.flatMap((f) =>
        [f.name, ...(f.aliases ?? [])]
          .map(stemOf)
          .join(" ")
          .toLowerCase()
          .split(/[^\p{L}\d]+/u)
          .flatMap((w) => [w, w.replace(/\d+$/, "")])
          .filter((w) => w.length > 2 && !/^\d+$/.test(w))
          .flatMap((w) => [w, singularize(w)]),
      ),
    );
    const frames = parse(lexed, vocabulary);
    const subjects = frames.flatMap((f) =>
      "things" in f ? (f.things ?? []) : [],
    );
    if (subjects.some((n) => n.previous || n.original)) {
      const original = subjects.some((n) => n.original);
      const last = context.last;
      const earlier =
        original && context.originals
          ? context.originals
          : last?.revisable
            ? last.files
            : undefined;
      if (earlier && (last || context.files.some((f) => f.made))) {
        if (
          subjects.some((n) => (original ? n.previous : n.original)) ||
          lexed.words.some((w) => w.startsWith("file:"))
        )
          throw new Trouble(
            "Choose one version at a time. Use the original or the current attachment.",
          );
        const currentIds = context.focus?.filter((id) =>
          earlier.some((f) => f.id === id),
        );
        const prior = {
          files: earlier,
          focus: currentIds?.length ? currentIds : last?.focus,
          answers: context.answers,
        };
        const reading = new World(prior, text).run(frames);
        if (reading.status === "ready") {
          const ids = reading.plan[0]?.on;
          if (
            original &&
            earlier.some((a) => a.made && (!ids || ids.includes(a.id)))
          )
            throw new Trouble(
              "The original is no longer available. Attach the original file to continue.",
            );
          return {
            ...reading,
            over: earlier,
            sourceVersion: original ? "original" : "previous",
          };
        }
        return reading;
      }
      if (!original || last || context.files.some((a) => a.made))
        throw new Trouble(
          "That earlier version is unavailable. Attach the version you want to use.",
        );
    }
    return new World(
      context,
      text,
      lexed.words.some((w) => w.startsWith("file:")),
    ).run(frames);
  } catch (e) {
    if (e instanceof Ask)
      return {
        status: "clarify",
        message: e.message,
        slot: e.slot,
        options: e.options,
      };
    if (e instanceof Unsupported)
      return { status: "unsupported", message: e.message };
    if (e instanceof Trouble)
      return { status: "clarify", message: e.message, options: [] };
    throw e;
  }
}
const singularize = (w: string) => w.replace(/s$/, "");
const DOCS: readonly UKind[] = ["pdf", "pptx"];
const OFFICE: readonly UKind[] = ["pdf", "pptx", "docx", "xlsx"];
const picture = (a: Artifact) => isImageFormat(a.kind);
const ACTS = (f: Frame) => !["pin", "note", "quality"].includes(f.do);
const list = (names: string[]) =>
  names.length < 2
    ? (names[0] ?? "")
    : names.slice(0, -1).join(", ") + " and " + names.at(-1);

/** "Delete page 3 and move page 3 to the front" asks for two things that can't both happen. */
function contradiction(frames: readonly Frame[]) {
  const gone = new Set<string>();
  const keys = (pages: Pages) =>
    pages.source
      ? []
      : pages.ranges.flatMap(([a, b]) =>
          typeof a === "number" && typeof b === "number" && a > 0 && b >= a
            ? Array.from({ length: Math.min(b - a + 1, 5000) }, (_, n) =>
                String(a + n),
              )
            : [String(a)],
        );
  for (const f of frames) {
    if (f.seq) gone.clear();
    if (f.do === "remove" && f.pages) keys(f.pages).forEach((k) => gone.add(k));
  }
  for (const f of frames)
    if ((f.do === "move" || f.do === "copy") && f.pages && !f.seq) {
      const both = keys(f.pages).find((k) => gone.has(k));
      if (both)
        throw new Trouble(
          `Page ${both} can’t be deleted and ${f.do === "move" ? "moved" : "copied"} at the same time. Which one do you want?`,
        );
    }
}

/** Reads "make it 300 instead" against the request before it, or returns null. */
function corrected(
  text: string,
  words: readonly string[],
  context: Context,
): Reading | null {
  const { last } = context;
  if (!last) return null;
  const before: Context = {
    files: last.files,
    originals: context.originals,
    focus: last.focus,
    placed: last.placed,
  };
  const named = (phrase: string) => {
    const r = interpret(phrase, { files: last.files, focus: last.focus });
    return r.status === "ready" &&
      r.plan.length === 1 &&
      r.plan[0]!.op === "zip"
      ? (r.plan[0]!.on ?? last.files.map((f) => f.id))
      : null;
  };
  const change = revise(text, words, last, {
    only: (phrase) => named("zip " + phrase),
    except: (phrase) => named("zip everything except " + phrase),
  });
  if (!change) return null;
  if (change.do === "ask")
    return { status: "clarify", message: change.message, options: [] };
  if (change.do === "undo")
    return new World(context, text).replay([{ op: "undo" }]);
  if (change.from === "now")
    return new World(context, text).replay(change.plan);
  if (!last.revisable)
    return {
      status: "clarify",
      message:
        "Say “undo” first, then send the whole request again with the change.",
      options: [],
    };
  const reading = new World(before, text).replay(change.plan);
  return reading.status === "ready"
    ? { ...reading, over: last.files }
    : reading;
}

class World {
  private files: Artifact[];
  private readonly knows: boolean;
  private readonly plan: Plan = [];
  private readonly notes: string[] = [];
  /** Outputs of the step before, inside this instruction. */
  private current: string[] = [];
  /** Files named so far, so "the other one" has a meaning. */
  private mentioned: string[] = [];
  private readonly excluded: Set<string>;
  private merged: { id: string; parts: Artifact[] } | null = null;
  private placed: Placed[];
  /** Conversions said side by side: "the JPG to PNG and the PNGs to WebP". */
  private parallel = false;
  private quality: "light" | "lossless" | "strong" | null = null;
  private preserveResolution = false;
  /** The stage being built, so steps that run together are simulated together. */
  private stage: {
    files: Artifact[];
    steps: Plan;
    placed: readonly Placed[];
  } | null = null;
  /** An undo or redo led to a state that isn't recorded here, so nothing can be counted from it. */
  private adrift = false;
  /** Files kept out by this instruction itself. */
  private pinned = 0;
  /** The placed picture a phrase means, even when its file has left the workspace. */
  private held: string | undefined;

  constructor(
    private readonly context: Context,
    private readonly text: string,
    private readonly namedSource = false,
  ) {
    this.files = [...context.files];
    this.knows = context.files.length > 0 && !context.combined;
    this.placed = [...(context.placed ?? [])];
    this.excluded = new Set(context.unticked);
  }

  run(frames: Frame[]): Reading {
    this.preserveResolution = frames.some(
      (f) => f.do === "quality" && f.preserveResolution,
    );
    if (
      this.preserveResolution &&
      frames.some(
        (f) => f.do === "resize" || f.do === "crop" || f.do === "half",
      )
    )
      throw new Trouble(
        "Changing the dimensions conflicts with keeping the original resolution. Which should I do?",
      );
    for (const f of frames) {
      if (f.do === "quality") this.quality = f.level as "light";
      if (f.do === "note" && f.text) {
        if (!f.text.startsWith("about:")) this.notes.push(f.text);
      }
      if (f.do === "pin" && f.things && this.knows)
        for (const n of f.things)
          // "Leave the rest unchanged": the rest is whatever the other steps don't name.
          if (n.other && frames.some((o) => ACTS(o))) this.pinned++;
          else
            this.pick(n).forEach((a) => {
              this.excluded.add(a.id);
              this.pinned++;
            });
    }
    contradiction(frames);
    for (const [i, f] of frames.entries()) this.frame(f, frames, i);
    return this.finish();
  }

  /** What follows "undo that and …" starts from the files as they were before that request. */
  private rewind(op: "undo" | "redo") {
    const { last } = this.context;
    const back = op === "undo" && !this.plan.length && last?.revisable;
    this.plan.push({ op });
    if (back) {
      this.files = [...last.files];
      this.placed = [...(last.placed ?? [])];
    } else this.adrift = true;
  }

  /** Runs steps that were planned before, on files with the same ids. */
  replay(plan: Plan): Reading {
    for (const { on, ...step } of plan) {
      if (step.op === "undo") {
        this.plan.push(step);
        continue;
      }
      const files = on?.map((id) => {
        const file = this.live(id);
        if (!file)
          throw new Trouble(
            "One of those files is part of a later result now. Name the file to change.",
          );
        return file;
      });
      if (step.op === "place") this.emitPlace(step, files?.[0]);
      else this.emit(step as Step, files);
    }
    return this.finish();
  }

  private finish(): Reading {
    if (!this.plan.length) {
      if (this.notes.length || this.pinned || this.quality)
        return {
          status: "note",
          message:
            (this.notes[0] ?? "Noted.") +
            " Say what to change and it will be left out of that.",
        };
      throw new Trouble("Say what you would like to do with your files.");
    }
    for (const s of this.plan)
      if (s.op === "compress" && !s.targetKB && !s.level && this.quality)
        s.level = this.quality;
    const parsed = planSchema.safeParse(this.plan);
    if (!parsed.success)
      throw new Trouble(
        this.plan.length > 64
          ? "That is more than 64 steps. Split it into smaller requests."
          : "Check the numbers in this request. " +
              parsed.error.issues[0]!.message,
      );
    const plan = parsed.data;
    if (this.knows && !plan.some((s) => s.op === "undo" || s.op === "redo"))
      this.guard(() => compileWorkflow(this.context.files, plan));
    return {
      status: "ready",
      plan,
      notes: [...new Set(this.notes)],
      next: {
        files: this.files,
        originals: this.context.originals ?? this.context.files,
        focus: this.current.length ? this.current : this.context.focus,
        placed: this.placed,
        last: {
          plan,
          files: this.context.files,
          focus: this.context.focus,
          placed: this.context.placed,
          revisable: true,
        },
      },
    };
  }

  private guard<T>(work: () => T): T {
    try {
      return work();
    } catch (e) {
      if (e instanceof Trouble) throw e;
      throw new Unsupported(
        e instanceof Error
          ? e.message
          : "That isn’t possible with these files.",
      );
    }
  }

  /** Adds a step and moves the simulated workspace past it. */
  private emit(step: Step, on?: readonly Artifact[]) {
    const all = this.files.length;
    const full: Step =
      this.knows && on && (this.namedSource || on.length !== all || all > 1)
        ? { ...step, on: on.map((a) => a.id) }
        : step;
    this.plan.push(full);
    if (!this.knows || step.op === "keep") return;
    const before = new Set(this.files.map((f) => f.id));
    if (!this.stage || stagesOf([...this.stage.steps, full]).length > 1)
      this.stage = { files: this.files, steps: [], placed: this.placed };
    this.stage.steps.push(full);
    const { files: from, steps } = this.stage;
    const { stage, files } = this.guard(() => planStage(from, steps));
    if (step.op === "merge" && on)
      this.merged = {
        id: stage.tasks.find((t) => t.engine !== "keep")!.ids[0]!,
        parts: [...on],
      };
    this.files = files;
    if (rearranges(step)) this.follow(stage.tasks, from);
    const made = stage.tasks.flatMap((t) => (t.engine === "keep" ? [] : t.ids));
    this.current = made.length
      ? made
      : files
          .filter((f) => !before.has(f.id) || on?.some((a) => a.id === f.id))
          .map((f) => f.id);
  }

  /** Pictures in the document travel with the pages they are on. */
  private follow(tasks: readonly Task[], from: readonly Artifact[]) {
    const placed = this.stage!.placed;
    if (!placed.length) return;
    for (const task of tasks) {
      if (task.engine !== "arrange" || task.id !== "pdf-organize") continue;
      const decks = deckOf(task.indices.map((i) => from[i]!));
      // Only one document at a time holds placed pictures.
      if (!decks || decks.length > 1) continue;
      const { order } = arrange(decks, task.steps, "pdf");
      this.placed = placed.flatMap((p) => {
        const page = order.indexOf("0:" + (p.page - 1)) + 1;
        return page ? [{ ...p, page, baked: true }] : [];
      });
    }
  }

  /* ------------------------------------------------------------- files */

  private live(id: string): Artifact | undefined {
    return (
      this.files.find((f) => f.id === id) ??
      // The file became part of a later result.
      this.files.find(
        (f) => f.id.includes("(") && f.id.split(/[(),]/).includes(id),
      )
    );
  }
  private set(ids: readonly string[] | undefined): Artifact[] {
    return [...new Set((ids ?? []).flatMap((id) => this.live(id) ?? []))];
  }
  /** What "it" means right now: the last result, then what is on screen. */
  private focus(): Artifact[] {
    const now = this.set(this.current);
    return now.length ? now : this.set(this.context.focus);
  }
  private question(
    noun: Noun,
    from: readonly Artifact[],
    message?: string,
  ): never {
    const what = noun.base === "item" || !noun.base ? "file" : noun.base;
    throw new Ask(
      message ??
        `Which ${what} do you mean${noun.raw ? ` by “${this.say(noun.raw)}”` : ""}?`,
      "file:" + noun.raw,
      from.slice(0, 8).map((a) => ({ label: a.name, value: a.id })),
    );
  }
  private say(raw: string) {
    return raw
      .replace(/\b1th\b/g, "first")
      .replace(/\b2th\b/g, "second")
      .replace(/\b3th\b/g, "third")
      .replace(
        /file:(\d+)/g,
        (_, n) => this.context.files[Number(n)]?.name ?? "",
      )
      .replace(/(?:gone|str):\d+/g, "that name");
  }

  /** Finds the files a phrase refers to, or asks about exactly that phrase. */
  pick(noun: Noun, accept?: (a: Artifact) => boolean): Artifact[] {
    const answer = this.context.answers?.["file:" + noun.raw];
    if (answer) {
      const chosen = this.live(answer);
      if (chosen) return this.mention([chosen]);
    }
    if (noun.gone.length)
      throw new Ask(
        `“${noun.gone[0]}” isn’t in the workspace. Attach it, or choose one of these files.`,
        "file:" + noun.raw,
        this.files.slice(0, 8).map((a) => ({ label: a.name, value: a.id })),
      );
    const subtract = (found: Artifact[]) => {
      if (!noun.except.length) return found;
      const skip = new Set(
        noun.except.flatMap((n) =>
          this.pick(
            n.base ? n : { ...n, base: n.hints.length ? undefined : noun.base },
          ).map((a) => a.id),
        ),
      );
      const rest = found.filter((a) => !skip.has(a.id));
      if (!rest.length)
        throw new Trouble("Nothing is left after those exceptions.");
      return rest;
    };
    if (noun.files.length)
      return this.mention(
        subtract(
          noun.files.map((i) => {
            const file = this.context.files[i]!;
            const hit = this.live(file.id);
            if (!hit)
              throw new Trouble(
                `“${file.name}” was already used by an earlier step.`,
              );
            const kinds = noun.base && NOUNS[noun.base];
            if (kinds && kinds.length && !kinds.includes(hit.kind))
              throw new Trouble(
                `“${file.name}” is a ${formatName(hit.kind)} file. Which ${noun.base} did you mean?`,
              );
            return hit;
          }),
        ),
      );
    const focus = this.focus();
    if (noun.pronoun) {
      if (noun.pronoun === "one" && !noun.all) {
        const usable = accept ? focus.filter(accept) : focus;
        if (usable.length === 1 || (usable.length > 1 && this.current.length))
          return subtract(usable);
        const all = this.files.filter(
          (a) => !this.excluded.has(a.id) && (!accept || accept(a)),
        );
        const main = this.main(usable.length ? usable : all);
        if (main.length === 1) return subtract(main);
        if (!main.length) throw new Trouble(this.nothing(noun, accept));
        this.question(noun, main);
      }
      const many = (focus.length ? focus : this.files).filter(
        (a) => !this.excluded.has(a.id) && (!accept || accept(a)),
      );
      if (!many.length) throw new Trouble(this.nothing(noun, accept));
      return subtract(many);
    }

    const kinds = noun.base ? NOUNS[noun.base]! : [];
    const was = (a: Artifact) =>
      (this.parallel && this.context.files.find((f) => f.id === a.id)?.kind) ||
      a.kind;
    const ofKind = (a: Artifact) => !kinds.length || kinds.includes(was(a));
    let found = this.files.filter(ofKind);
    if (
      noun.base === "document" &&
      found.length > 1 &&
      !noun.all &&
      !noun.plural
    ) {
      const office = found.filter((a) => OFFICE.includes(a.kind));
      if (office.length) found = office;
    }
    if (noun.result) {
      const made = (
        focus.some((f) => f.made)
          ? focus.filter((f) => f.made)
          : this.files.some((f) => f.made)
            ? this.files.filter((f) => f.made)
            : focus
      ).filter(ofKind);
      if (made.length) return subtract(made);
      // "the final PDF" before anything was produced is simply the PDF.
    }
    if (noun.original) {
      const first = this.context.files
        .filter(ofKind)
        .flatMap((a) => this.live(a.id) ?? []);
      if (first.length) found = [...new Set(first)];
    }
    if (!found.length) throw new Trouble(this.nothing(noun, accept));
    const whole = found;

    if (noun.hints.length) {
      const parts = (a: Artifact) => {
        const was = this.context.files.find((f) => f.id === a.id) ?? a;
        return [was.name, ...(was.aliases ?? [])]
          .map(stemOf)
          .join(" ")
          .toLowerCase()
          .split(/[^\p{L}\d]+/u)
          .flatMap((w) => [w, singularize(w), w.replace(/\d+$/, "")]);
      };
      const score = (a: Artifact) =>
        noun.hints.filter(
          (h) => parts(a).includes(h) || parts(a).includes(singularize(h)),
        ).length;
      const best = Math.max(
        ...this.files.map((a) => (ofKind(a) ? score(a) : 0)),
      );
      if (best > 0) found = found.filter((a) => score(a) === best);
      else if (found.length > 1 && !noun.result) {
        const rest =
          focus.length === 1 && found.includes(focus[0]!) && noun.near
            ? focus
            : null;
        if (rest) return rest;
        this.question(
          noun,
          found,
          noun.hints[0] === "logo"
            ? "Which file is the logo?"
            : `None of the file names mention “${noun.hints.join(" ")}”, and FileGPT can’t recognise what a picture shows. Which file is it?`,
        );
      }
    }
    if (noun.color) {
      const named = found.filter((a) =>
        [a.name, ...(a.aliases ?? [])].some((name) =>
          stemOf(name)
            .toLowerCase()
            .split(/[^\p{L}]+/u)
            .includes(noun.color!),
        ),
      );
      const seen = found.filter((a) => a.color === noun.color);
      // A name that says another colour outranks nothing: pixels decide when names are silent.
      const match = named.length ? named : seen;
      if (match.length) found = match;
      else if (
        found.length > 1 ||
        (found[0]!.color && COLORS.includes(found[0]!.color))
      )
        this.question(
          noun,
          found,
          `I can’t tell which picture is ${noun.color}. Which one do you mean?`,
        );
    }
    if (noun.other) {
      const used = new Set([
        ...this.mentioned,
        ...(this.mentioned.length ? [] : focus.map((a) => a.id)),
      ]);
      let rest = found.filter((a) => !used.has(a.id));
      // "Add the first picture, and the other one …": another of the same sort.
      const last = this.files.find((a) => a.id === this.mentioned.at(-1));
      if (!noun.base && last) {
        const alike = rest.filter((a) =>
          picture(last) ? picture(a) : a.kind === last.kind,
        );
        if (alike.length) rest = alike;
      }
      if (rest.length) found = rest;
      else
        throw new Trouble(
          `There is no other ${noun.base ?? "file"} in the workspace.`,
        );
      if (noun.all || noun.plural || found.length === 1)
        return this.mention(subtract(found));
      this.question(noun, found);
    }
    if (noun.size && found.length > 1) {
      const by = (a: Artifact) => a.bytes ?? 0;
      const sorted = [...found].sort((a, b) => by(b) - by(a));
      const pickOne = noun.size === "largest" ? sorted[0]! : sorted.at(-1)!;
      if (found.every((a) => a.bytes)) return this.mention([pickOne]);
    }
    if (noun.ordinal !== undefined) {
      if (noun.count) {
        const slice =
          noun.ordinal === 1
            ? found.slice(0, noun.count)
            : found.slice(-noun.count);
        return this.mention(subtract(slice));
      }
      const n = noun.ordinal;
      const i =
        n === "last" ? found.length - 1 : n < 0 ? found.length + n : n - 1;
      if (!found[i])
        throw new Trouble(
          `There ${whole.length === 1 ? "is" : "are"} only ${whole.length} ${noun.base ?? "file"}${whole.length === 1 ? "" : "s"} in the workspace.`,
        );
      return this.mention([found[i]!]);
    }
    if (noun.except.length)
      return subtract(found.filter((a) => !this.excluded.has(a.id)));
    if (noun.count) found = found.filter((a) => !this.excluded.has(a.id));
    if (noun.count && noun.count !== found.length) {
      if (found.length < noun.count)
        throw new Trouble(
          `You mentioned ${noun.count}, but the workspace has ${found.length}. Attach the missing file or name the ones to use.`,
        );
      this.question(
        noun,
        found,
        `You mentioned ${noun.count}, but there are ${found.length}. Which ones do you mean?`,
      );
    }
    if (noun.all || noun.plural || noun.count) {
      const selected =
        this.context.focus?.length &&
        !this.current.length &&
        !noun.all &&
        noun.near
          ? found.filter((a) => this.context.focus!.includes(a.id))
          : [];
      const group = (selected.length ? selected : found).filter(
        (a) => !this.excluded.has(a.id),
      );
      if (!group.length) throw new Trouble("Every matching file is excluded.");
      const usable = accept && !kinds.length ? group.filter(accept) : group;
      return usable.length ? usable : group;
    }
    if (found.length === 1) return this.mention(found);
    const near = found.filter(
      (a) => focus.some((f) => f.id === a.id) && (!accept || accept(a)),
    );
    if (near.length === 1) return this.mention(near);
    const open = found.filter((a) => !this.excluded.has(a.id));
    if (open.length === 1) return this.mention(open);
    this.question(noun, found);
  }
  private nothing(noun: Noun, accept?: (a: Artifact) => boolean) {
    void accept;
    const what = noun.base
      ? noun.base === "word"
        ? "Word document"
        : noun.base === "pdf" || noun.base === "csv"
          ? noun.base.toUpperCase()
          : noun.base
      : "matching file";
    return `There is no ${what} in the workspace. Attach one, then send this again.`;
  }
  private mention(found: Artifact[]) {
    for (const a of found)
      if (!this.mentioned.includes(a.id)) this.mentioned.push(a.id);
    return found;
  }
  /** With one document and some pictures, the document is the subject. */
  private main(found: Artifact[]): Artifact[] {
    const docs = found.filter((a) => OFFICE.includes(a.kind));
    return docs.length === 1 && found.every((a) => a === docs[0] || picture(a))
      ? docs
      : found;
  }
  /** Files for an action that names none. */
  private subject(
    nouns: readonly Noun[],
    accept: (a: Artifact) => boolean,
    what: string,
  ): Artifact[] {
    if (!this.knows) return [];
    if (nouns.length) {
      const found = [...new Set(nouns.flatMap((n) => this.pick(n, accept)))];
      const usable = found.filter(accept);
      if (!usable.length)
        throw new Unsupported(
          `${list(found.map((a) => a.name))} can’t be ${what}. Choose a different file.`,
        );
      // "these files" may include some the action doesn't apply to. Named files may not.
      if (
        usable.length < found.length &&
        nouns.some((n) => n.files.length || (n.base && NOUNS[n.base]!.length))
      )
        throw new Unsupported(
          `${list(found.filter((a) => !accept(a)).map((a) => a.name))} can’t be ${what}.`,
        );
      return usable;
    }
    const focus = this.focus().filter(accept);
    if (focus.length) return focus;
    const all = this.files.filter((a) => accept(a) && !this.excluded.has(a.id));
    if (!all.length)
      throw new Unsupported(`None of these files can be ${what}.`);
    return all;
  }

  /* ------------------------------------------------------------- pages */

  /** The document whose pages are meant. */
  private doc(source: Noun | undefined, raw: string): Artifact | undefined {
    if (!this.knows) return undefined;
    if (source) {
      const found = this.pick(source, (a) => DOCS.includes(a.kind));
      const docs = found.filter((a) => DOCS.includes(a.kind));
      if (docs.length === 1) return docs[0]!;
      if (!docs.length)
        throw new Unsupported(
          `Pages can be changed in PDFs and presentations, not in ${list(found.map((a) => a.name))}.`,
        );
      this.question(source, docs);
    }
    const slides = /\bslides?\b/.test(raw);
    let docs = this.files.filter((a) => DOCS.includes(a.kind));
    if (slides && docs.some((a) => a.kind === "pptx"))
      docs = docs.filter((a) => a.kind === "pptx");
    else if (/\bpages?\b/.test(raw) && docs.some((a) => a.kind === "pdf"))
      docs = docs.filter((a) => a.kind === "pdf");
    if (!docs.length)
      throw new Unsupported(
        "Pages and slides can be changed in PDFs and presentations. Attach one, or convert this file to PDF first.",
      );
    if (docs.length === 1) return docs[0]!;
    const near = docs.filter((a) => this.focus().some((f) => f.id === a.id));
    if (near.length === 1) return near[0]!;
    const answer = this.context.answers?.["doc"];
    const chosen = answer && this.live(answer);
    if (chosen) return chosen;
    throw new Ask(
      `Which ${slides ? "presentation" : "document"} should that apply to?`,
      "doc",
      docs.map((a) => ({ label: a.name, value: a.id })),
    );
  }
  private count(doc?: Artifact) {
    return doc?.pages;
  }
  /** Page numbers as ranges, checked against the document when its length is known. */
  private ranges(pages: Pages, doc?: Artifact): Range[] {
    const total = this.count(doc);
    let ranges = pages.ranges;
    const page = this.context.page;
    if (pages.current || pages.selected) {
      if (!page) throw new Trouble("Which page? Give its number.");
      ranges = [[page, page]];
    }
    if (pages.parity !== undefined) {
      if (!total) throw new Trouble("List the page numbers instead.");
      ranges = Array.from({ length: total }, (_, i) => i + 1)
        .filter((n) => n % 2 === pages.parity)
        .map((n) => [n, n] as Range);
    }
    if (pages.all) ranges = [[1, "last"]];
    if (total)
      for (const p of ranges.flat())
        if ((typeof p === "number" ? Math.abs(p) : 1) > total)
          throw new Trouble(
            `${doc!.name} has ${total} ${doc!.kind === "pptx" ? "slide" : "page"}${total === 1 ? "" : "s"}, so there is no ${doc!.kind === "pptx" ? "slide" : "page"} ${Math.abs(p as number)}.`,
          );
    if (pages.except) {
      const skip = this.ranges(pages.except, doc);
      const finite = (r: Range[]) => {
        if (!total && r.flat().some((p) => typeof p !== "number" || p < 0))
          throw new Trouble("List the page numbers to use instead.");
        return new Set(r.flatMap(([a, b]) => span(a, b, total ?? 0)));
      };
      const gone = finite(skip);
      const rest = [...finite(ranges)].filter((n) => !gone.has(n));
      if (!rest.length)
        throw new Trouble("Nothing is left after that exception.");
      ranges = runs(rest);
    }
    return ranges;
  }
  /** 1-based number of a position, when it can be known. */
  private at(p: Position, total?: number): number | null {
    if (typeof p === "number" && p > 0) return p;
    return total ? indexOf(p, total) + 1 : null;
  }

  /* ------------------------------------------------------------- frames */

  private frame(f: Frame, frames: Frame[], i: number) {
    const seq = f.seq ? { sequential: true } : {};
    this.parallel =
      !f.seq && f.do === "convert" && frames[i - 1]?.do === "convert";
    switch (f.do) {
      case "quality":
      case "limit":
      case "note":
        return;
      case "undo":
      case "redo":
        this.rewind(f.do);
        return;
      case "repeat":
        return this.repeat(f.things);
      case "pin": {
        if (f.things) {
          if (!this.knows)
            throw new Trouble("Which items should change? Name those instead.");
          return;
        }
        const others = frames.some((o) =>
          [
            "move",
            "swap",
            "reverse",
            "remove",
            "blank",
            "copy",
            "keep",
            "insert",
          ].includes(o.do),
        );
        if (!others) {
          if (frames.length === 1) {
            this.notes.push("That page stays as it is.");
            return;
          }
          throw new Trouble(
            "Pages can be kept in place while others move. They can’t be left out of compression or conversion.",
          );
        }
        const doc = this.doc(f.pages!.source, f.raw);
        for (const [a, b] of this.ranges(f.pages!, doc)) {
          for (const n of a === b ? [a] : span(a, b, this.count(doc) ?? 0))
            this.emit({ op: "keep", at: n }, doc && [doc]);
        }
        return;
      }
      case "keep":
        return this.keep(f, frames, i);
      case "found":
        return this.found(f);
      case "remove":
        return this.remove(f, seq);
      case "move":
        return this.move(f, seq);
      case "insert":
        return this.insert(f);
      case "blank": {
        const doc = this.doc(f.spot?.doc, f.raw);
        const s = f.spot;
        let after: Position | 0 = "last";
        if (s?.page !== undefined) {
          if (s.rel === "after") after = s.page;
          else if (s.page === "last") after = s.rel === "before" ? -2 : "last";
          else after = s.page === 1 ? 0 : s.page < 0 ? s.page - 1 : s.page - 1;
        }
        if (after !== 0 && doc?.pages && this.at(after, doc.pages)! > doc.pages)
          throw new Trouble(
            `${doc.name} has ${doc.pages} pages. Choose a position inside it.`,
          );
        return this.emit({ op: "blank", count: f.count, after }, doc && [doc]);
      }
      case "swap": {
        const doc = this.doc(f.source, f.raw || "page");
        this.ranges(
          {
            ranges: [
              [f.a, f.a],
              [f.b, f.b],
            ],
            named: true,
            raw: "",
          },
          doc,
        );
        return this.emit({ op: "swap", a: f.a, b: f.b }, doc && [doc]);
      }
      case "alternate": {
        if (!this.knows) return this.emit({ op: "alternate", a: f.a, b: f.b });
        const docs = f.things?.length
          ? f.things.flatMap((n) =>
              this.pick({ ...n, all: n.ordinal === undefined }),
            )
          : this.files.filter((a) => DOCS.includes(a.kind));
        if (docs.length !== 2)
          throw new Trouble("Choose exactly two documents to alternate.");
        return this.emit({ op: "alternate", a: 1, b: 2 }, docs);
      }
      case "reverse": {
        const doc = this.doc(f.things[0], f.raw);
        return this.emit({ op: "reverse" }, doc && [doc]);
      }
      case "copy": {
        const doc = this.doc(f.pages.source, f.raw);
        const ranges = this.ranges(f.pages, doc);
        const from = ranges[0]![0];
        if (ranges.length > 1 || ranges[0]![1] !== from)
          throw new Trouble("Copy one page or slide at a time.");
        const total = this.count(doc);
        const s = f.spot;
        let to: Position;
        if (!s || s.page === undefined) {
          const n = this.at(from, total);
          to = n ? n + 1 : "last";
        } else if (s.rel) {
          const n = this.at(s.page, total);
          to = n === null ? "last" : s.rel === "after" ? n + 1 : n;
        } else to = s.page;
        return this.emit({ op: "copy", from, to }, doc && [doc]);
      }
      case "compress":
        return this.compress(f);
      case "half": {
        const only = this.knows && this.subject(f.things, () => true, "halved");
        if (!only || only.every(picture)) {
          const answer = this.context.answers?.["half"];
          if (!answer)
            throw new Ask(
              "Half the file size, or half the width and height?",
              "half",
              [
                { label: "Half the file size", value: "bytes" },
                { label: "Half the dimensions", value: "pixels" },
              ],
            );
          if (answer === "pixels")
            return this.resize({ ...f, do: "resize", ratio: 0.5 });
        }
        return this.compress({ ...f, do: "compress", ratio: 0.5 });
      }
      case "grow":
        return this.grow(f);
      case "nudge":
        return this.emitPlace({
          op: "place",
          image: this.placedImage(f.things[0]),
          mode: f.way,
        });
      case "resize":
        return this.resize(f);
      case "crop":
        return this.crop(f);
      case "rotate":
        return this.rotate(f);
      case "flip": {
        const images = this.subject(f.things, picture, "flipped");
        return this.emit(
          {
            op: "tool",
            id: "image-rotate",
            params: { rotate: "0", flip: f.axis },
          },
          images,
        );
      }
      case "convert":
        return this.convert(f);
      case "merge":
        return this.merge(f);
      case "consolidate": {
        const sheets = this.subject(
          f.things,
          (a) => a.kind === "xlsx",
          "combined into one sheet",
        );
        return this.emit(
          { op: "tool", id: "xlsx-consolidate", params: {} },
          sheets,
        );
      }
      case "split":
        return this.split(f);
      case "zip":
        return this.emit(
          { op: "zip" },
          this.knows ? this.subject(f.things, () => true, "zipped") : undefined,
        );
      case "unzip":
        return this.emit(
          { op: "tool", id: "archive-extract", params: {} },
          this.subject(
            f.things,
            (a) => ["zip", "tar", "gz"].includes(a.kind),
            "unpacked",
          ),
        );
      case "background":
        return this.emit(
          { op: "background" },
          this.subject(f.things, picture, "cut out from its background"),
        );
      case "metadata":
        return this.emit(
          { op: "metadata" },
          this.subject(
            f.things,
            (a) => picture(a) || OFFICE.includes(a.kind),
            "cleaned of metadata",
          ),
        );
      case "text":
        return this.emit(
          { op: "convert", format: "txt" },
          this.subject(
            f.things,
            (a) => !!converter(a.kind, "txt"),
            "turned into text",
          ),
        );
      case "images": {
        const docs = this.subject(
          f.things,
          (a) => OFFICE.includes(a.kind),
          "searched for pictures",
        );
        const bad = docs.find((a) => a.kind !== "docx" && a.kind !== "pptx");
        if (bad)
          throw new Unsupported(
            `Embedded pictures can be extracted from Word and PowerPoint files. For ${bad.name}, try “convert the pages to JPG”.`,
          );
        for (const a of docs.length ? docs : [undefined])
          this.emit(
            {
              op: "tool",
              id: (a?.kind ?? "docx") + "-extract-images",
              params: {},
            },
            a && [a],
          );
        return;
      }
      case "ocr": {
        const found = this.subject(
          f.things,
          (a) => a.kind === "pdf" || picture(a),
          "made searchable",
        );
        if (found.length && found.every(picture)) {
          this.emit({ op: "imagesPdf" }, found);
          return this.emit(
            { op: "tool", id: "pdf-ocr", params: {} },
            this.set(this.current),
          );
        }
        return this.emit(
          { op: "tool", id: "pdf-ocr", params: {} },
          found.filter((a) => a.kind === "pdf"),
        );
      }
      case "tool":
        return this.tool(f);
    }
  }

  private keep(f: Extract<Frame, { do: "keep" }>, frames: Frame[], i: number) {
    const doc = this.doc(f.pages.source, f.raw);
    const ranges = this.ranges(f.pages, doc);
    const single = ranges.length === 1 && ranges[0]![0] === ranges[0]![1];
    const moves = frames
      .slice(0, i)
      .some((o) => o.do === "move" || o.do === "swap");
    if (moves && single && !f.extract && !/\bonly\b|\bjust\b/.test(f.raw))
      return this.emit({ op: "keep", at: ranges[0]![0] }, doc && [doc]);
    const plain = ranges.every(
      ([a, b]) =>
        typeof a === "number" && typeof b === "number" && a > 0 && b > 0,
    );
    if (f.extract && plain && doc?.kind !== "pptx" && !f.seq)
      return this.emit({ op: "extract", pages: spec(ranges) }, doc && [doc]);
    this.emit({ op: "retain", ranges }, doc && [doc]);
    if (f.pdf && doc?.kind === "pptx") this.emit({ op: "pdf" }, [doc]);
  }

  /** Pages picked by what is on them. The file is read when the step runs. */
  private found(f: Extract<Frame, { do: "found" }>) {
    if (!this.knows) throw new Trouble("Attach the PDF or presentation first.");
    const docs = this.subject(
      f.things,
      (a) => DOCS.includes(a.kind),
      "changed page by page",
    );
    const slides = docs.filter((a) => a.kind === "pptx");
    const on =
      !f.things.length && /\bslides?\b/.test(f.raw) && slides.length
        ? slides
        : docs;
    if (f.find !== "titled")
      return this.emit({ op: "found", find: f.find }, on);
    if (on.length > 1)
      throw new Trouble(
        `Which file is “${f.title}” in: ${list(on.map((a) => a.name))}?`,
      );
    this.emit(
      {
        op: "found",
        find: "titled",
        title: f.title,
        ...(f.spot
          ? { to: f.spot.page, as: f.spot.rel ?? ("to" as const) }
          : {}),
      },
      on,
    );
  }

  private remove(
    f: Extract<Frame, { do: "remove" }>,
    seq: { sequential?: boolean },
  ) {
    if (f.things) {
      if (this.placed.length) {
        const image = this.placedImage(f.things[0]);
        return this.emitPlace({ op: "place", image, mode: "delete" });
      }
      const found = this.knows ? f.things.flatMap((n) => this.pick(n)) : [];
      if (!found.length)
        throw new Trouble(
          "What should be removed? Name pages, backgrounds, metadata or a password.",
        );
      throw new Unsupported(
        `To take ${list(found.map((a) => a.name))} out of the workspace, use the × on the file. Pictures that are already inside a document can’t be removed.`,
      );
    }
    const pages = f.pages!;
    if (pages.selected && !this.knows)
      return this.emit({ op: "remove", start: "selected", ...seq });
    const { doc, source } = this.sourced(pages, f.raw);
    const ranges = this.ranges(pages, doc);
    if (pages.all)
      throw new Trouble("That would remove every page. Leave at least one.");
    const total = this.count(doc);
    if (
      total &&
      !source &&
      new Set(ranges.flatMap(([a, b]) => span(a, b, total))).size >= total
    )
      throw new Trouble("That would remove every page. Leave at least one.");
    const on = doc && [doc];
    ranges.forEach(([start, end], n) => {
      if (typeof start === "number" && start < 0 && end === "last")
        return this.emit({ op: "trim", edge: "last", count: -start }, on);
      this.emit(
        {
          op: "remove",
          ...(n ? {} : seq),
          ...(source !== undefined ? { source } : {}),
          start,
          ...(end !== start ? { end } : {}),
        },
        on,
      );
    });
  }

  /** Separates "page 2 of contract.pdf" from "slide 4 of the second deck" after a merge. */
  private sourced(
    pages: Pages,
    raw: string,
  ): { doc?: Artifact; source?: Position | `@${string}` } {
    const noun = pages.source;
    if (!noun) return { doc: this.doc(undefined, raw || pages.raw) };
    if (!this.knows) {
      const name =
        noun.gone[0] ??
        (noun.files.length
          ? this.context.files[noun.files[0]!]!.name
          : undefined);
      if (name) return { source: ("@" + name) as `@${string}` };
      if (noun.ordinal !== undefined) return { source: noun.ordinal };
      if (noun.hints.length) {
        const hit = this.context.files.filter((f) =>
          noun.hints.every((h) => f.name.toLowerCase().includes(h)),
        );
        if (hit.length === 1)
          return { source: ("@" + hit[0]!.name) as `@${string}` };
      }
      return {};
    }
    if (this.merged && !noun.result && !noun.pronoun) {
      const original = this.original(noun);
      const i = original
        ? this.merged.parts.findIndex((p) => p.id === original.id)
        : -1;
      if (i >= 0) return { doc: this.live(this.merged.id), source: i + 1 };
    }
    return { doc: this.doc(noun, raw) };
  }
  /** The file a phrase meant before earlier steps combined it. */
  private original(noun: Noun): Artifact | null {
    const before = new World(this.context, this.text);
    try {
      const found = before.pick(noun);
      return found.length === 1 ? found[0]! : null;
    } catch (e) {
      if (e instanceof Trouble) return null;
      throw e;
    }
  }

  /* ---------------------------------------------------------- placement */

  private images(): Artifact[] {
    return this.files.filter(picture);
  }
  /** How a step names a picture: its number, or the older forms when no files are known. */
  private reference(noun: Noun | undefined, moving: boolean): number | string {
    if (!noun) return "current";
    const name =
      noun.gone[0] ??
      (noun.files.length
        ? this.context.files[noun.files[0]!]!.name
        : undefined);
    if (name) return "@" + name;
    if (typeof noun.ordinal === "number" && noun.ordinal > 0)
      return noun.ordinal;
    if (noun.ordinal === "last") return "last";
    if (noun.other) return "other";
    if (
      noun.pronoun ||
      (noun.near &&
        (/\bthat\b/.test(noun.raw) || (moving && /\bthis\b/.test(noun.raw))))
    )
      return "current";
    return "single";
  }
  /** A picture that is already in the document. */
  private placedImage(noun: Noun | undefined): number | string {
    if (!this.knows) return this.reference(noun, true);
    const images = this.images();
    const here = [...new Set(this.placed.map((p) => p.image))];
    const number = (id: string) => {
      this.held = id;
      return images.findIndex((a) => a.id === id) + 1;
    };
    if (
      !noun ||
      noun.pronoun ||
      (noun.near &&
        !noun.files.length &&
        !noun.color &&
        noun.ordinal === undefined &&
        !noun.hints.length)
    ) {
      const latest = this.placed.at(-1);
      if (latest) return number(latest.image);
      throw new Trouble(
        "Which image? None has been placed in the document yet.",
      );
    }
    if (
      !noun.files.length &&
      !noun.gone.length &&
      noun.ordinal === undefined &&
      !noun.color &&
      !noun.hints.length &&
      !noun.other &&
      here.length === 1
    )
      return number(here[0]!);
    const found = this.pick(noun).filter(picture);
    if (found.length !== 1) this.question(noun, found.length ? found : images);
    return number(found[0]!.id);
  }
  private emitPlace(
    step: Record<string, unknown> & { op: "place" },
    doc?: Artifact,
  ) {
    const target = this.knows
      ? (doc ??
        this.files.find(
          (a) => a.kind === "pdf" && this.focus().some((f) => f.id === a.id),
        ) ??
        this.files.find((a) => a.kind === "pdf"))
      : undefined;
    const clean = Object.fromEntries(
      Object.entries(step).filter(([, v]) => v !== undefined),
    ) as unknown as Step;
    const pdfs = this.files.filter((a) => a.kind === "pdf").length;
    const held = this.held;
    this.held = undefined;
    if (this.knows && step.mode !== "new" && step.mode !== "insert") {
      const id = held ?? this.images()[Number(step.image) - 1]?.id;
      const there = this.placed.findLast((p) => p.image === id);
      if (there?.baked) return this.emitBaked(step, there, target);
    }
    this.emit(clean, target && pdfs > 1 ? [target] : undefined);
    if (!this.knows) return;
    if (target) this.current = [target.id];
    const image = this.images()[Number(step.image) - 1];
    if (!image) return;
    const i = this.placed.findLastIndex((p) => p.image === image.id);
    if (step.mode === "delete") this.placed.splice(i, 1);
    else if (step.mode === "new" || step.mode === "insert") {
      const total = this.live(target!.id)?.pages ?? 1;
      const base = step.page === "last" ? total : Number(step.page);
      const page = step.relative === "after" ? base + 1 : base;
      // A new page pushes the ones from earlier instructions back. Positions inside one
      // instruction are already the finished ones.
      if (step.mode === "new")
        this.placed = this.placed.map((p) =>
          p.page >= page && this.context.placed?.includes(p)
            ? { ...p, page: p.page + 1 }
            : p,
        );
      this.placed.push({ image: image.id, page, own: step.mode === "new" });
    } else if (i >= 0) {
      const old = this.placed[i]!;
      this.placed.splice(i, 1);
      this.placed.push({
        ...old,
        page:
          step.page === undefined
            ? old.page
            : step.page === "last"
              ? (this.live(target!.id)?.pages ?? 1)
              : Number(step.page),
      });
    }
  }

  /** A later operation saved the picture into its page, so only the page itself can change. */
  private emitBaked(
    step: Record<string, unknown>,
    there: Placed,
    target: Artifact | undefined,
  ) {
    const page = step.page as Position | undefined;
    if (there.own && step.mode === "move" && page !== undefined && !step.anchor)
      return this.emit(
        { op: "move", from: there.page, to: page },
        target && [target],
      );
    if (there.own && step.mode === "delete")
      return this.emit({ op: "remove", start: there.page }, target && [target]);
    if (there.own && step.mode === "rotate")
      return this.emit(
        {
          op: "tool",
          id: "pdf-rotate",
          params: { angle: "90", pages: String(there.page) },
        },
        target && [target],
      );
    throw new Unsupported(
      "That picture was saved into its page by a later step. Undo that step to adjust the picture.",
    );
  }

  private insert(f: Extract<Frame, { do: "insert" }>): void {
    const [spot, second] = f.spots;
    if (!this.knows) {
      if (!spot || (spot.page === undefined && !spot.pages && !spot.anchor))
        throw new Trouble(
          "Specify the image and its destination, for example “first image on page 2” with an optional corner.",
        );
      const first = f.things[0]!;
      if (
        first.base &&
        NOUNS[first.base]!.length &&
        !NOUNS[first.base]!.includes("png") &&
        !NOUNS[first.base]!.includes("jpeg")
      )
        throw new Trouble("Choose an image to insert.");
      if (
        /\bslides?\b/.test(f.raw) &&
        spot.page !== undefined &&
        !spot.anchor &&
        spot.as !== "new"
      )
        return this.emit({ op: "slideImage", slide: this.at(spot.page)! });
      f.things.forEach((noun, n) => {
        const image = this.reference(noun, false);
        this.emitPlace(
          this.placement(
            image,
            spot,
            spot.pages?.[n] ?? spot.page,
            image === "current" && spot.as !== "new" ? "move" : undefined,
          ),
        );
      });
      return;
    }
    const [only] = f.things;
    if (
      this.placed.length &&
      f.things.length === 1 &&
      (only!.pronoun ||
        (only!.near &&
          (!only!.base || only!.base === "image") &&
          !only!.files.length &&
          !only!.color &&
          !only!.hints.length &&
          only!.ordinal === undefined)) &&
      spot
    )
      // "Put it on page 4 instead": the picture that was just placed.
      return this.move(
        { ...f, do: "move", things: f.things, spot: { ...spot, as: "to" } },
        {},
      );
    let found = [...new Set(f.things.flatMap((n) => this.pick(n)))];
    const docs = found.filter((a) => DOCS.includes(a.kind));
    if (docs.length) return this.join(docs, found, spot);
    if (!found.every(picture))
      throw new Unsupported(
        `${list(found.filter((a) => !picture(a)).map((a) => a.name))} can’t be inserted into a document. JPG, PNG and WebP images can.`,
      );
    // "Put it on page 6 instead": a picture that is already there moves.
    const again =
      /^(?:put|place|set|make|use)\b|\b(?:should|must|has to|needs to|supposed to) (?:be|go)\b/.test(
        f.raw,
      ) &&
      found.length === 1 &&
      this.context.placed?.some((p) => p.image === found[0]!.id);
    const target = this.target(spot, f.raw);
    if (target.kind === "pptx") {
      if (found.length !== 1)
        throw new Trouble("Add one picture to a slide at a time.");
      if (spot?.every) throw new Trouble("Name one slide for the picture.");
      const page = spot?.page;
      if (page === undefined)
        throw new Trouble("Which slide should the picture go on?");
      if (spot!.as === "new" && !/\bon\b/.test(f.raw))
        throw new Unsupported(
          "Pictures are added to existing slides. Say “on slide 3”, or insert a blank slide first.",
        );
      const n = this.at(page, target.pages);
      if (!n || (target.pages && n > target.pages))
        throw new Trouble(`${target.name} has ${target.pages} slides.`);
      return this.emit({ op: "slideImage", slide: n }, [target, found[0]!]);
    }
    let where = spot;
    if (
      !where ||
      (where.page === undefined &&
        !where.pages &&
        !where.every &&
        !(again && where.anchor))
    ) {
      const answer = this.context.answers?.["where"];
      if (!answer)
        throw new Ask(
          `Where should ${found.length === 1 ? found[0]!.name : "the images"} go in ${target.name}?`,
          "where",
          [
            { label: "New last page", value: "last" },
            { label: "New first page", value: "1" },
          ],
        );
      where = {
        ...where,
        as: "new",
        page: answer === "last" ? "last" : Number(answer),
      };
    }
    const images = this.images();
    const number = (a: Artifact) => images.findIndex((i) => i.id === a.id) + 1;
    if (where.every) {
      if (!target.pages)
        throw new Trouble("List the pages the picture should go on.");
      if (target.pages * found.length > 60)
        throw new Unsupported(
          "A picture can be added to at most 60 pages at once.",
        );
      for (let p = 1; p <= target.pages; p++)
        for (const a of found)
          this.emitPlace(this.placement(number(a), where, p), target);
      return;
    }
    if (where.pages) {
      if (found.length === 1 && where.pages.length > 1)
        found = where.pages.map(() => found[0]!);
      if (found.length !== where.pages.length)
        throw new Trouble(
          `There are ${found.length} images and ${where.pages.length} positions. Match them one to one.`,
        );
    }
    const total = target.pages;
    found.forEach((a, n) => {
      let page = where.pages?.[n] ?? where.page;
      let at = where;
      if (
        found.length > 1 &&
        !where.pages &&
        where.as === "new" &&
        !where.rel
      ) {
        // Several pictures at one position follow each other from there.
        if (page === "last") at = { ...where, rel: "after" };
        else page = (page as number) + n;
      }
      if (
        total &&
        page !== undefined &&
        where.as !== "new" &&
        typeof page === "number" &&
        page > total
      )
        throw new Trouble(
          `${target.name} has ${total} pages, so there is no page ${page}.`,
        );
      this.emitPlace(
        this.placement(number(a), at, page, again ? "move" : undefined),
        target,
      );
    });
    if (second)
      for (const a of found)
        this.emitPlace(this.placement(number(a), second, second.page), target);
    const pages = this.live(target.id)?.pages;
    const far = this.plan.find(
      (s) =>
        s.op === "place" &&
        s.mode === "new" &&
        !s.relative &&
        typeof s.page === "number" &&
        pages &&
        s.page > pages + images.length,
    );
    if (far?.op === "place")
      throw new Trouble(
        `The finished PDF has ${pages} pages, so nothing can become page ${far.page}.`,
      );
  }
  private placement(
    image: number | string,
    s: Spot,
    page?: Position,
    mode?: string,
  ) {
    return {
      op: "place" as const,
      image,
      mode: mode ?? (s.as === "new" ? "new" : "insert"),
      relative: s.rel,
      page:
        page === undefined
          ? undefined
          : typeof page === "number" && page < 0
            ? this.negative(page)
            : page,
      anchor: s.anchor,
      width: s.width,
    };
  }
  private negative(p: number) {
    const pdf = this.files.find((a) => a.kind === "pdf");
    const n = this.at(p, pdf?.pages);
    if (!n) throw new Trouble("Give that page’s number.");
    return n;
  }
  /** The document a picture goes into. */
  private target(spot: Spot | undefined, raw: string): Artifact {
    if (spot?.doc) {
      const doc = this.pick(spot.doc).filter((a) => DOCS.includes(a.kind));
      if (doc.length === 1) return doc[0]!;
    }
    const docs = this.files.filter((a) => DOCS.includes(a.kind));
    if (!docs.length)
      throw new Trouble("Add a PDF or presentation to put the picture in.");
    if (docs.length === 1) return docs[0]!;
    return this.doc(undefined, raw)!;
  }

  /** Puts whole documents inside another at a position. */
  private join(docs: Artifact[], found: Artifact[], spot?: Spot) {
    if (docs.length !== found.length)
      throw new Trouble("Insert documents and pictures in separate steps.");
    const others = this.files.filter(
      (a) => a.kind === docs[0]!.kind && !docs.includes(a),
    );
    const into = spot?.doc
      ? this.pick(spot.doc)[0]!
      : others.length === 1
        ? others[0]!
        : null;
    if (!into) throw new Trouble("Which document should it go into?");
    if (into.kind !== docs[0]!.kind || docs.some((d) => d.kind !== into.kind))
      throw new Unsupported(
        "Only files of the same type can be joined. Convert them to PDF first.",
      );
    if (!spot || spot.page === undefined)
      throw new Trouble(
        `Where in ${into.name} should it go? Name a page, or say “at the end”.`,
      );
    const total = into.pages;
    const at =
      spot.page === "last" && spot.rel !== "before"
        ? null
        : this.at(spot.page, total);
    if (spot.page === 1 && spot.rel !== "after")
      return this.emit({ op: "merge" }, [...docs, into]);
    if (at === null || (spot.rel === "after" && at === total))
      return this.emit({ op: "merge" }, [into, ...docs]);
    const length = docs.reduce((n, d) => n + (d.pages ?? NaN), 0);
    if (!total || !Number.isFinite(length))
      throw new Trouble(
        "The page counts of these documents aren’t known yet. Try again in a moment.",
      );
    if (at > total) throw new Trouble(`${into.name} has ${total} pages.`);
    this.emit({ op: "merge" }, [into, ...docs]);
    this.emit(
      {
        op: "move",
        from: total + 1,
        ...(length > 1 ? { until: total + length } : {}),
        to: spot.rel === "after" ? at + 1 : at,
      },
      this.set(this.current),
    );
  }

  private move(
    f: Extract<Frame, { do: "move" }>,
    seq: { sequential?: boolean },
  ): void {
    const spot = f.spot;
    if (spot.by && (!this.knows || !this.placed.length || this.adrift))
      throw new Trouble("Which page should it move to? Give its number.");
    if (!f.pages) {
      const noun = f.things?.[0];
      const position = /\bposition\b/.test(f.raw);
      if (!this.knows) {
        if (
          !noun ||
          ((noun.pronoun || (noun.near && !noun.base)) && position)
        ) {
          if (spot.page === undefined)
            throw new Trouble("Where should it move to?");
          return this.emit({
            op: "move",
            from: "selected",
            ...seq,
            to: spot.page,
          });
        }
        const image = this.reference(noun, true);
        if (spot.page === undefined && !spot.anchor)
          throw new Trouble("Which page should it move to?");
        return this.emitPlace(
          this.placement(
            image,
            { ...spot, as: "to", rel: undefined },
            spot.page,
            "move",
          ),
        );
      }
      const isPicture =
        !noun ||
        noun.pronoun ||
        noun.near ||
        // "the image", when only one has been placed, is that one.
        (noun.base === "image" &&
          !noun.other &&
          new Set(this.placed.map((p) => p.image)).size === 1) ||
        this.pick(noun).every(picture);
      if (this.placed.length && isPicture) {
        const image = this.placedImage(noun);
        let page = spot.page;
        if (spot.by) {
          const from = this.placed.findLast(
            (p) => p.image === this.images()[Number(image) - 1]?.id,
          );
          const pages = this.files.find((a) => a.kind === "pdf")?.pages;
          if (!from) throw new Trouble("Which page should the image move to?");
          page = from.page + spot.by;
          if (page < 1 || (pages && page > pages))
            throw new Trouble(
              `The image is on page ${from.page}${pages ? ` of ${pages}` : ""}, so it can’t move that far.`,
            );
        }
        const id = this.images()[Number(image) - 1]?.id;
        const now = this.placed.findLast((p) => p.image === id);
        if (!now)
          return this.insert({
            ...f,
            do: "insert",
            things: f.things!,
            spots: [spot],
          } as never);
        if (spot.rel && page !== undefined) {
          const pdf = this.files.find((a) => a.kind === "pdf");
          const n = this.at(page, pdf?.pages)!;
          page =
            spot.rel === "after"
              ? now.own && n > now.page
                ? n
                : n + 1
              : now.own && n > now.page
                ? n - 1
                : n;
        }
        if (page === undefined && !spot.anchor)
          throw new Trouble("Which page should the image move to?");
        return this.emitPlace({
          op: "place",
          image,
          mode: "move",
          page:
            typeof page === "number" && page < 0 ? this.negative(page) : page,
          anchor: spot.anchor,
        });
      }
      if (noun && !noun.pronoun && !(noun.near && !noun.base)) {
        // Not in the document yet: moving it there means putting it there.
        return this.insert({
          ...f,
          do: "insert",
          things: f.things!,
          spots: [spot],
        } as never);
      }
      if (!this.context.page || spot.page === undefined)
        throw new Trouble("Which page should move? Give its number.");
      const doc = this.doc(undefined, "page");
      return this.emit(
        { op: "move", from: this.context.page, ...seq, to: spot.page },
        doc && [doc],
      );
    }
    const pages = f.pages;
    if (pages.selected && !this.knows) {
      if (spot.page === undefined)
        throw new Trouble("Where should it move to?");
      return this.emit({ op: "move", from: "selected", ...seq, to: spot.page });
    }
    if (spot.page === undefined)
      throw new Trouble("Where should that page go?");
    if (spot.page === 0) throw new Trouble("Page numbers start at 1.");
    const taken =
      this.knows &&
      pages.source &&
      !this.merged &&
      /\b(?:from|out of)\b/.test(pages.raw)
        ? this.across(pages, spot, f.raw)
        : null;
    if (taken) return;
    const { doc, source } = this.sourced(pages, f.raw);
    const ranges = this.ranges(pages, doc);
    const total = this.count(doc);
    const on = doc && [doc];
    const numeric = ranges.map(
      ([a, b]) => [this.at(a, total), this.at(b, total)] as const,
    );
    const block = numeric.every(([a, b]) => a !== null && b !== null)
      ? numeric.flatMap(([a, b]) => span(a!, b!, total ?? 0))
      : null;
    let to: Position = spot.page;
    if (spot.rel) {
      const anchor = this.at(spot.page, total);
      const before =
        block && anchor !== null
          ? block.filter((n) => n < anchor).length
          : null;
      if (before === null) {
        if (spot.page === "last" && spot.rel === "after") to = "last";
        else throw new Trouble("Give the final position as a number.");
      } else if (block!.includes(anchor!))
        throw new Trouble(
          "A page can’t be moved next to itself. Choose another position.",
        );
      else to = spot.rel === "after" ? anchor! - before + 1 : anchor! - before;
      if (
        total &&
        block &&
        to === total - block.length + 1 &&
        spot.rel === "after"
      )
        to = block.length === 1 ? to : "last";
    }
    if (total && this.at(to, total) !== null) this.check(to, total, doc!);
    if (!block || block.length === 1) {
      if (ranges.length > 1 || (ranges[0]![0] !== ranges[0]![1] && !block))
        throw new Trouble("Give those pages as numbers.");
      return this.emit(
        {
          op: "move",
          from: ranges[0]![0],
          ...(source !== undefined ? { source } : {}),
          ...seq,
          to,
        },
        on,
      );
    }
    if (source !== undefined)
      throw new Trouble("Move pages from a merged source one at a time.");
    const sorted = [...block].sort((a, b) => a - b);
    if (sorted.every((n, k) => !k || n === sorted[k - 1]! + 1))
      return this.emit(
        { op: "move", from: sorted[0]!, until: sorted.at(-1)!, ...seq, to },
        on,
      );
    // Scattered pages: gather them one by one, counting the shifts each move causes.
    if (!total) throw new Trouble("Move those pages in separate steps.");
    const order = Array.from({ length: total }, (_, k) => k + 1);
    const rest = order.filter((n) => !block.includes(n));
    const at = to === "last" ? rest.length : indexOf(to, total);
    const goal = [...rest.slice(0, at), ...block, ...rest.slice(at)];
    const now = [...order];
    goal.forEach((page, k) => {
      const from = now.indexOf(page);
      if (from === k || !block.includes(page)) return;
      now.splice(k, 0, ...now.splice(from, 1));
      this.emit(
        { op: "move", from: from + 1, sequential: true, to: k + 1 },
        on,
      );
    });
    if (goal.some((n, k) => now[k] !== n))
      throw new Trouble("Move those pages in separate steps.");
  }
  private check(to: Position, total: number, doc: Artifact) {
    if (typeof to === "number" && Math.abs(to) > total)
      throw new Trouble(
        `${doc.name} has ${total} ${doc.kind === "pptx" ? "slides" : "pages"}, so ${to} isn’t a position in it.`,
      );
  }
  /** "Take slide 4 from the second deck and put it at position 2": the decks become one. */
  private across(pages: Pages, spot: Spot, raw: string): boolean {
    const from = this.doc(pages.source, raw)!;
    const peers = this.files.filter((a) => a.kind === from.kind);
    if (
      peers.length < 2 ||
      (spot.doc && this.pick(spot.doc)[0]?.id === from.id)
    )
      return false;
    const ranges = this.ranges(pages, from);
    if (ranges.length !== 1 || ranges[0]![0] !== ranges[0]![1])
      throw new Trouble("Move one page or slide between documents at a time.");
    this.emit({ op: "merge" }, peers);
    const into = this.set(this.current);
    const source = peers.indexOf(from) + 1;
    let to = spot.page!;
    if (spot.rel) {
      const n = this.at(to, peers[0]!.pages);
      if (n === null) throw new Trouble("Give the final position as a number.");
      to = spot.rel === "after" ? n + 1 : n;
    }
    this.emit({ op: "move", from: ranges[0]![0], source, to }, into);
    this.notes.push(
      `${list(peers.map((a) => a.name))} are combined into one file.`,
    );
    return true;
  }

  /* ---------------------------------------------------------- settings */

  private compress(f: Extract<Frame, { do: "compress" }>) {
    const step = (kb?: number): Step => ({
      op: "compress",
      ...(kb ? { targetKB: kb } : {}),
      ...(this.preserveResolution ? { preserveResolution: true as const } : {}),
      ...(f.level && !kb ? { level: f.level } : {}),
    });
    if (f.kb !== undefined && f.kb > 512000)
      throw new Trouble("Targets can be up to 500 MB.");
    if (!this.knows) {
      if (f.ratio)
        throw new Trouble("Say the size you want, such as “under 500 KB”.");
      return this.emit(step(f.kb));
    }
    const can = (a: Artifact) =>
      picture(a) ||
      OFFICE.includes(a.kind) ||
      /^(?:mp4|mov|webm|mkv|avi|mp3|wav|flac|m4a|ogg|aac)$/.test(a.kind);
    let files = this.subject(f.things, can, "compressed");
    if (this.preserveResolution && files.some((a) => !picture(a)))
      throw new Unsupported(
        "I can preserve resolution when compressing images. I can’t guarantee it for these other file types.",
      );
    if (!f.things.length && !this.current.length && !this.context.focus?.length)
      files = this.main(files);
    if (f.ratio) {
      for (const a of files) {
        if (!a.bytes)
          throw new Trouble("Say the size you want, such as “under 500 KB”.");
        this.emit(step(Math.round((a.bytes * f.ratio) / 1024)), [a]);
      }
      return;
    }
    if (!this.preserveResolution && !f.kb && !f.level && this.harder(files))
      return;
    this.emit(step(f.kb), files);
  }
  /** "Make it smaller" after a size limit was met: about a third less than that. */
  private harder(files: Artifact[]): boolean {
    const last = this.context.last?.plan.findLast((s) => s.op === "compress");
    if (this.plan.length || last?.op !== "compress" || files.length !== 1)
      return false;
    if (last.on && !last.on.includes(files[0]!.id)) return false;
    if (!last.targetKB) {
      if (last.level === "strong") return false;
      this.emit({ op: "compress", level: "strong" }, files);
      return true;
    }
    const now = files[0]!.bytes ? files[0]!.bytes / 1024 : Infinity;
    this.emit(
      {
        op: "compress",
        targetKB: Math.max(1, Math.round(Math.min(now, last.targetKB) * 0.7)),
      },
      files,
    );
    this.notes.push("The new limit is about 30% below the last one.");
    return true;
  }
  private grow(f: Extract<Frame, { do: "grow" }>) {
    const noun = f.things[0];
    if (!this.knows) {
      if (noun && !noun.pronoun && (noun.base === "image" || noun.gone.length))
        return this.emitPlace({
          op: "place",
          image: this.reference(noun, true),
          mode: f.way,
          ...(f.spot?.anchor ? { anchor: f.spot.anchor } : {}),
          ...(f.spot?.page !== undefined ? { page: f.spot.page } : {}),
        });
      if (f.way === "larger")
        throw new Trouble("How large should it be? Give a width in pixels.");
      return this.emit({ op: "compress" });
    }
    const placed =
      this.placed.length > 0 &&
      (!noun ||
        ((noun.pronoun || noun.near) &&
          !/pdf|document|file/.test(noun.base ?? "") &&
          !this.lastWasCompression()) ||
        (!noun.pronoun &&
          this.pick(noun).every((a) =>
            this.placed.some((p) => p.image === a.id),
          )));
    if (placed) {
      const image = this.placedImage(noun);
      const anchor = f.spot?.anchor;
      return this.emitPlace({
        op: "place",
        image,
        mode: f.way,
        ...(anchor ? { anchor } : {}),
        ...(f.spot?.page !== undefined ? { page: f.spot.page } : {}),
      });
    }
    if (f.way === "larger")
      throw new Trouble(
        "How large should it be? Give a width in pixels, such as “1600 px wide”.",
      );
    if (
      f.ambiguousSize &&
      !this.lastWasCompression() &&
      !this.preserveResolution &&
      this.subject(f.things, () => true, "made smaller").every(picture)
    )
      throw new Trouble(
        "Do you want a smaller file in KB or smaller dimensions in pixels?",
      );
    return this.compress({ ...f, do: "compress" });
  }
  private lastWasCompression() {
    return this.context.last?.plan.at(-1)?.op === "compress";
  }
  private resize(f: Extract<Frame, { do: "resize" }>) {
    if (!this.knows) {
      if (f.ratio) throw new Trouble("Give the width in pixels.");
      return this.emit({
        op: "resize",
        ...(f.width ? { width: f.width } : {}),
        ...(f.height ? { height: f.height } : {}),
      });
    }
    const images = this.subject(f.things, picture, "resized");
    if (f.ratio) {
      for (const a of images) {
        if (!a.width) throw new Trouble("Give the width in pixels.");
        this.emit(
          { op: "resize", width: Math.max(1, Math.round(a.width * f.ratio)) },
          [a],
        );
      }
      return;
    }
    this.emit(
      {
        op: "resize",
        ...(f.width ? { width: f.width } : {}),
        ...(f.height ? { height: f.height } : {}),
      },
      images,
    );
  }
  private crop(f: Extract<Frame, { do: "crop" }>) {
    if (!f.width && !f.ratio)
      throw new Trouble(
        "What should remain? Give a size such as “800x600”, or say “square”. Crop image also lets you draw the area.",
      );
    const images = this.knows ? this.subject(f.things, picture, "cropped") : [];
    if (!images.length) throw new Trouble("Attach the image to crop first.");
    for (const a of images) {
      if (!a.width || !a.height)
        throw new Trouble(
          "The image is still being read. Try again in a moment.",
        );
      let { width, height } = f as { width?: number; height?: number };
      if (f.ratio) {
        width = Math.min(a.width, Math.floor(a.height * f.ratio));
        height = Math.min(a.height, Math.floor(width / f.ratio));
      }
      if (width! > a.width || height! > a.height)
        throw new Trouble(
          `${a.name} is ${a.width} × ${a.height} px, so it can’t be cropped to ${width} × ${height}.`,
        );
      this.emit(
        {
          op: "tool",
          id: "image-crop",
          params: {
            left: Math.floor((a.width - width!) / 2),
            top: Math.floor((a.height - height!) / 2),
            width: width!,
            height: height!,
          },
        },
        [a],
      );
    }
    this.notes.push("The middle of the picture is kept.");
  }
  private rotate(f: Extract<Frame, { do: "rotate" }>) {
    const angle = String(f.angle);
    const noun = f.things[0];
    const onPicture =
      !f.pages &&
      this.placed.length &&
      (!noun || noun.pronoun || noun.near || noun.base === "image");
    if (
      onPicture ||
      (!this.knows && noun && !f.pages && noun.base === "image")
    ) {
      const image = this.placedImage(noun);
      for (let n = 0; n < f.angle / 90; n++)
        this.emitPlace({ op: "place", image, mode: "rotate" });
      return;
    }
    if (f.pages) {
      const doc = this.doc(f.pages.source, f.raw);
      if (doc && doc.kind !== "pdf")
        throw new Unsupported(
          "Slides can’t be rotated. PDF pages and images can.",
        );
      const pages = f.pages.all
        ? ""
        : spec(
            this.ranges(f.pages, doc).map(([a, b]) => [
              this.at(a, doc?.pages) ?? a,
              this.at(b, doc?.pages) ?? b,
            ]),
          );
      return this.emit(
        { op: "tool", id: "pdf-rotate", params: { angle, pages } },
        doc && [doc],
      );
    }
    const found = this.subject(
      f.things,
      (a) => picture(a) || a.kind === "pdf",
      "rotated",
    );
    const subject =
      f.things.length || this.current.length ? found : this.main(found);
    const pdfs = subject.filter((a) => a.kind === "pdf"),
      images = subject.filter(picture);
    if (pdfs.length || !this.knows)
      this.emit(
        { op: "tool", id: "pdf-rotate", params: { angle, pages: "" } },
        pdfs,
      );
    if (images.length)
      this.emit(
        {
          op: "tool",
          id: "image-rotate",
          params: { rotate: angle, flip: "none" },
        },
        images,
      );
  }

  private convert(f: Extract<Frame, { do: "convert" }>) {
    let format: string | undefined = f.format;
    if (!format) {
      const inputs = this.subject(f.things, () => true, "converted");
      const slot = "format:" + this.plan.length;
      const formats = [...new Set(Object.values(FORMATS))].filter(
        (target) =>
          inputs.length &&
          inputs.every((a) => a.kind !== target && converter(a.kind, target)),
      );
      const answer = this.context.answers?.[slot];
      format = formats.find((target) => target === answer);
      if (!format) {
        if (inputs.length && !formats.length)
          throw new Unsupported(
            "These files have no shared conversion format. Select one file to see its available tools.",
          );
        throw new Ask(
          "Which format should I convert to?",
          slot,
          formats.map((value) => ({ label: formatName(value), value })),
        );
      }
    }
    if (format === "image") {
      format = "jpeg";
      this.notes.push(
        "Pictures are saved as JPG. Say “as PNG” for lossless copies.",
      );
    }
    if (format === "video") format = "mp4";
    if (format === "audio") format = "mp3";
    if (!this.knows) {
      if (!this.context.files.length && !this.context.syntaxOnly)
        throw new Trouble(
          `Which file should I convert to ${formatName(format)}? Attach it or select it with @.`,
        );
      const noun = f.things[0];
      const images = !!noun?.base && NOUNS[noun.base]!.includes("png");
      if (format === "docx")
        return this.emit({ op: f.ocr ? "scanWord" : "word" });
      if (format === "pdf")
        return this.emit({ op: images && !f.separate ? "imagesPdf" : "pdf" });
      return this.emit({ op: "convert", format });
    }
    if (f.pages) {
      const doc = this.doc(f.pages.source ?? f.things[0], f.raw);
      const ranges = this.ranges(f.pages, doc);
      if (doc!.kind !== "pdf" && !converter(doc!.kind, "pdf"))
        throw new Unsupported("Pages can be exported from PDFs.");
      let source = doc!;
      if (source.kind !== "pdf") {
        this.emit({ op: "pdf" }, [source]);
        source = this.set(this.current)[0]!;
      }
      if (format === "jpeg" || format === "png" || format === "webp")
        return this.emit(
          {
            op: "convert",
            format,
            ...(f.pages.all
              ? {}
              : {
                  pages: spec(
                    ranges.map(([a, b]) => [
                      this.at(a, doc!.pages) ?? a,
                      this.at(b, doc!.pages) ?? b,
                    ]),
                  ),
                }),
          },
          [source],
        );
      if (!f.pages.all) this.emit({ op: "retain", ranges }, [source]);
      source = this.live(source.id)!;
      return this.emit(
        format === "docx"
          ? { op: f.ocr ? "scanWord" : "word" }
          : { op: "convert", format },
        [source],
      );
    }
    const direct = (a: Artifact) =>
      a.kind === format || !!converter(a.kind, format);
    const hop = (a: Artifact) =>
      direct(a) ||
      (a.kind !== "pdf" &&
        !picture(a) &&
        !!converter(a.kind, "pdf") &&
        !!converter("pdf", format));
    if (!this.files.some(hop)) {
      const sources = f.things.length
        ? f.things.flatMap((n) => this.pick(n))
        : this.files;
      const alternatives = [...new Set(Object.values(FORMATS))]
        .filter((target) =>
          sources.every((a) => a.kind !== target && converter(a.kind, target)),
        )
        .slice(0, 4);
      throw new Unsupported(
        `FileGPT can’t turn ${list([...new Set(sources.map((a) => formatName(a.kind)))])} files into ${formatName(format)}.` +
          (alternatives.length
            ? ` Try “convert to ${formatName(alternatives[0]!)}”.`
            : ""),
      );
    }
    if (
      f.single &&
      (format === "pptx" || format === "docx" || format === "xlsx") &&
      f.things.length &&
      f.things.flatMap((n) => this.pick(n)).every((a) => a.kind === format)
    )
      // "Make one presentation out of these two."
      return this.merge({ ...f, do: "merge", format: undefined });
    let files = this.subject(
      f.things,
      hop,
      "converted to " + formatName(format),
    );
    if (
      !f.things.length &&
      !this.current.length &&
      !this.context.focus?.length &&
      format !== "pdf"
    )
      files = this.main(files);
    if (f.single && files.length > 1 && picture(files[0]!) && format !== "pdf")
      throw new Unsupported(
        "I can convert each image separately or combine them into one PDF. I can’t combine them into one raster image.",
      );
    const rest = files.filter(
      (a) =>
        a.kind !== format ||
        (picture(a) && files.every((b) => b.kind === format)),
    );
    if (!rest.length && !f.single) {
      this.notes.push(
        `${list(files.map((a) => a.name))} is already ${formatName(format)}.`,
      );
      throw new Trouble(
        `${list(files.map((a) => a.name))} is already ${formatName(format)}.`,
      );
    }
    if (format === "pdf") {
      if (
        files.every(
          (a) => picture(a) || a.kind === "gif" || a.kind === "bmp",
        ) &&
        !f.separate
      )
        return this.emit({ op: "imagesPdf" }, files);
      if (rest.length) this.emit({ op: "pdf" }, rest);
      const made = files.map((a) => this.live(a.id)!);
      if (f.single && made.length > 1) this.emit({ op: "merge" }, made);
      return;
    }
    const through = rest.filter((a) => !direct(a));
    if (through.length) this.emit({ op: "pdf" }, through);
    const now = rest.map((a) => this.live(a.id)!);
    if (format === "docx" && now.every((a) => a.kind === "pdf"))
      this.emit({ op: f.ocr ? "scanWord" : "word" }, now);
    else this.emit({ op: "convert", format }, now);
  }

  private merge(f: Extract<Frame, { do: "merge" }>) {
    if (!this.knows) {
      if (
        f.format === "pdf" &&
        f.things[0]?.base &&
        NOUNS[f.things[0].base]!.includes("png")
      )
        return this.emit({ op: "imagesPdf" });
      return this.emit({ op: "merge" });
    }
    const mergeable = (a: Artifact) =>
      picture(a) || [...OFFICE, "zip", "gif", "bmp"].includes(a.kind);
    const nouns = f.things.map((n) =>
      n.files.length || n.ordinal !== undefined || n.color || n.hints.length
        ? n
        : {
            ...n,
            all: true,
            pronoun: n.pronoun === "one" ? ("many" as const) : n.pronoun,
          },
    );
    let files = nouns.length
      ? this.subject(nouns, mergeable, "merged")
      : this.files.filter((a) => mergeable(a) && !this.excluded.has(a.id));
    if (
      files.length === 1 &&
      f.things.length === 1 &&
      (f.things[0]!.pronoun || f.things[0]!.files.length)
    )
      files = [...files];
    if (!nouns.length && this.current.length > 1)
      files = this.set(this.current);
    const put = (noun: Noun | undefined, first: boolean) => {
      if (!noun) return;
      const a = this.pick(noun)[0]!;
      files = files.filter((b) => b.id !== a.id);
      if (first) files.unshift(a);
      else files.push(a);
    };
    if (f.named)
      files = [...files].sort((a, b) =>
        a.name.localeCompare(b.name, "en", { numeric: true }),
      );
    put(f.first, true);
    put(f.last, false);
    if (files.length < 2)
      throw new Trouble(
        "Merging needs at least two files. Attach another one.",
      );
    const kinds = new Set(files.map((a) => a.kind));
    // An explicit target is a constraint. A combined PDF cannot stand in
    // for an editable Office file or another requested format.
    if (
      f.format &&
      f.format !== "pdf" &&
      !(kinds.size === 1 &&
        f.format === files[0]!.kind &&
        OFFICE.includes(files[0]!.kind))
    )
      throw new Unsupported(
        "These files can’t be merged into that format. Select matching Office files or ask for a combined PDF.",
      );
    if (
      files.every((a) => picture(a) || a.kind === "gif" || a.kind === "bmp")
    ) {
      this.emit({ op: "imagesPdf" }, files);
      if (f.format !== "pdf")
        this.notes.push("The images become one PDF, one page each.");
      return;
    }
    if (kinds.size === 1 && (!f.format || f.format === [...kinds][0])) {
      const [kind] = kinds;
      if (kind === "zip")
        return this.emit({ op: "tool", id: "zip-merge", params: {} }, files);
      return this.emit({ op: "merge" }, files);
    }
    if (kinds.has("zip"))
      throw new Unsupported(
        "ZIP files can only be merged with other ZIP files.",
      );
    if (
      !f.format &&
      !kinds.has("pdf") &&
      files.every((a) => OFFICE.includes(a.kind))
    ) {
      const slot = "merge-format:" + this.plan.length;
      if (this.context.answers?.[slot] !== "pdf")
        throw new Ask(
          "Combining different Office formats creates a PDF. Should I convert these files and merge them?",
          slot,
          [{ label: "Combine as PDF", value: "pdf" }],
        );
    }
    const rest = files.filter((a) => a.kind !== "pdf");
    if (rest.length) this.emit({ op: "pdf" }, rest);
    this.emit(
      { op: "merge" },
      files.map((a) => this.live(a.id)!),
    );
    this.notes.push("Files of different types are combined as a PDF.");
  }

  private split(f: Extract<Frame, { do: "split" }>): void {
    const pdfs = this.subject(
      f.things,
      (a) => a.kind === "pdf",
      "split. Splitting works on PDFs",
    );
    const total = pdfs[0]?.pages;
    let params: Record<string, unknown>;
    const whole = () => {
      if (!total || pdfs.length !== 1)
        throw new Trouble("Choose one PDF to split that way.");
      return total;
    };
    if (f.every)
      params =
        f.every === 1 ? { mode: "each" } : { mode: "every", every: f.every };
    else if (f.parts) {
      const n = whole(),
        parts = f.parts;
      if (parts > n)
        throw new Trouble(
          `${pdfs[0]!.name} has ${n} pages, so it can’t be split into ${parts} parts.`,
        );
      const size = Math.ceil(n / parts);
      const ranges: string[] = [];
      for (let k = 0, at = 1; k < parts; k++) {
        const end =
          k === parts - 1
            ? n
            : Math.min(
                n,
                at +
                  Math.max(1, Math.floor(n / parts) + (k < n % parts ? 1 : 0)) -
                  1,
              );
        ranges.push(at === end ? String(at) : at + "-" + end);
        at = end + 1;
      }
      void size;
      params = { mode: "ranges", pages: ranges.join(",") };
    } else if (f.at !== undefined) {
      const n = this.at(f.at, total);
      if (!n) throw new Trouble("Give the page number to split at.");
      if (total && n >= total)
        throw new Trouble(
          `${pdfs[0]!.name} has ${total} pages. Split after an earlier page.`,
        );
      params = { mode: "ranges", pages: `1-${n},${n + 1}-${total ?? ""}` };
      this.notes.push(`Page ${n} stays in the first part.`);
    } else if (f.ranges) {
      const n = total;
      params = {
        mode: "ranges",
        pages: f.ranges
          .map(([a, b]) => `${this.at(a, n) ?? a}-${this.at(b, n) ?? b}`)
          .join(","),
      };
      if (n) this.ranges({ ranges: f.ranges, named: true, raw: "" }, pdfs[0]);
    } else {
      const answer = this.context.answers?.["split"];
      if (!answer)
        throw new Ask("How should it be split?", "split", [
          { label: "One file per page", value: "each" },
          ...(total && total > 1 ? [{ label: "Two halves", value: "2" }] : []),
        ]);
      return this.split(
        answer === "each" ? { ...f, every: 1 } : { ...f, parts: 2 },
      );
    }
    this.emit({ op: "tool", id: "pdf-split", params }, pdfs);
  }

  private tool(f: Extract<Frame, { do: "tool" }>) {
    const { tool, params } = f;
    const kind =
      (...kinds: UKind[]) =>
      (a: Artifact) =>
        kinds.includes(a.kind);
    switch (tool) {
      case "pdf-protect":
        if (!params.password)
          throw new Trouble(
            "Which password should open the PDF? Add it in quotes, for example: with password “your password”.",
          );
        return this.emit(
          {
            op: "tool",
            id: tool,
            params: { password: params.password, confirm: params.password },
          },
          this.subject(f.things, kind("pdf"), "password protected here"),
        );
      case "pdf-unlock":
        if (!params.password)
          throw new Trouble(
            "What is the current password? Add it in quotes. It stays on this device.",
          );
        return this.emit(
          { op: "tool", id: tool, params },
          this.subject(f.things, kind("pdf"), "unlocked"),
        );
      case "pdf-watermark":
        if (!params.text)
          throw new Trouble(
            "What should the watermark say? Put the text in quotes.",
          );
        return this.emit(
          { op: "tool", id: tool, params },
          this.subject(f.things, kind("pdf"), "watermarked"),
        );
      case "pdf-page-numbers":
        return this.emit(
          { op: "tool", id: tool, params },
          this.subject(f.things, kind("pdf"), "numbered"),
        );
      case "docx-find-replace":
        return this.emit(
          { op: "tool", id: tool, params },
          this.subject(
            f.things,
            kind("docx"),
            "edited this way. Find and replace works in Word documents",
          ),
        );
      case "comments":
        return this.emit(
          { op: "tool", id: "docx-clean", params: { comments: true } },
          this.subject(f.things, kind("docx"), "cleaned of comments"),
        );
      case "format":
        return this.emit(
          { op: "tool", id: "json-format", params: {} },
          this.subject(f.things, kind("json"), "formatted"),
        );
      case "pdf-to-excel":
        return this.emit(
          { op: "tool", id: tool, params },
          this.subject(f.things, kind("pdf"), "searched for tables"),
        );
      case "clean": {
        // "Remove empty rows" names its rows. "Clean this file" doesn't.
        const rows =
          "empty" in params
            ? { empty: !!params.empty, duplicates: !!params.duplicates }
            : null;
        // "Remove duplicates" from a PDF or presentation means its pages.
        if (
          rows &&
          !rows.empty &&
          this.knows &&
          !/\b(?:rows?|lines?|entries|records)\b/.test(f.raw) &&
          !this.files.some((a) => a.kind === "csv" || a.kind === "xlsx") &&
          this.files.some((a) => DOCS.includes(a.kind))
        )
          return this.found({ ...f, do: "found", find: "duplicate" });
        const files = this.subject(
          f.things,
          rows
            ? (a) => a.kind === "csv" || a.kind === "xlsx"
            : (a) => a.kind === "csv" || OFFICE.includes(a.kind),
          rows ? "cleaned of rows" : "cleaned",
        );
        const csv = files.filter((a) => a.kind === "csv"),
          rest = files.filter((a) => a.kind !== "csv");
        if (csv.length)
          this.emit(
            {
              op: "tool",
              id: "csv-clean",
              params: rows
                ? {
                    trim: false,
                    dropEmpty: rows.empty,
                    dedupe: rows.duplicates,
                  }
                : {},
            },
            csv,
          );
        if (rest.length)
          this.emit(
            rows
              ? { op: "tool", id: "xlsx-remove-rows", params: rows }
              : { op: "metadata" },
            rest,
          );
        if (!this.knows) throw new Trouble("Attach the file to clean first.");
        return;
      }
    }
    throw new Trouble("That isn’t available from an instruction yet.");
  }

  /** "Do the same to the other PDF": the last plan, pointed at different files. */
  private repeat(nouns: Noun[]) {
    const last = this.context.last;
    if (!last)
      throw new Trouble(
        "There is nothing to repeat yet. Describe the change you want.",
      );
    const before = new Set(last.plan.flatMap((s) => s.on ?? []));
    const subjects = last.files.filter(
      (a) =>
        (before.size ? before.has(a.id) : true) &&
        !(last.plan.some((s) => s.op === "place") && picture(a)),
    );
    this.mentioned.push(...subjects.map((a) => a.id));
    const targets = [...new Set(nouns.flatMap((n) => this.pick(n)))];
    if (
      last.plan.some((s) =>
        ["merge", "undo", "redo", "imagesPdf", "zip"].includes(s.op),
      )
    )
      throw new Trouble(
        "That change combined several files, so it can’t be repeated on one. Name the files to use.",
      );
    for (const target of targets)
      for (const { on: _on, ...step } of last.plan) {
        void _on;
        const now = this.live(target.id)!;
        if (step.op === "place") this.emitPlace(step, now);
        else this.emit(step as Step, [now]);
      }
    if (last.plan.length * targets.length > 64)
      throw new Trouble("Repeat this for fewer files at a time.");
  }
}

/** Page numbers from a to b. */
function span(a: Position, b: Position, total: number): number[] {
  const from = typeof a === "number" && a > 0 ? a : indexOf(a, total) + 1;
  const to = typeof b === "number" && b > 0 ? b : indexOf(b, total) + 1;
  if (to < from) throw new Trouble("Check the order of that range.");
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}
function runs(numbers: number[]): Range[] {
  const out: Range[] = [];
  for (const n of numbers) {
    const last = out.at(-1);
    if (last && last[1] === n - 1) last[1] = n;
    else out.push([n, n]);
  }
  return out;
}
const spec = (ranges: readonly (readonly [Position, Position])[]) =>
  ranges.map(([a, b]) => (a === b ? String(a) : a + "-" + b)).join(",");
