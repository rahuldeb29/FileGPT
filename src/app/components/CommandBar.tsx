"use client";
import {
  useState,
  useEffect,
  useId,
  useRef,
  useMemo,
  useDeferredValue,
} from "react";
import { categoryForFile } from "../catalog";
import { ToolIcon } from "./ToolIcon";
import { UniversalDropzone } from "./UniversalDropzone";
import {
  AlertIcon,
  AttachIcon,
  CrossIcon,
  DownloadIcon,
  MentionIcon,
  SettingsIcon,
  StopIcon,
} from "./icons";
import { ingestFiles } from "@/lib/ingest";
import { defaults, type Mode } from "@/lib/playback";
import { parseCommand, type Plan } from "@/core/assistant";
import {
  interpret,
  MAX_INSTRUCTION,
  type Context,
  type Reading,
} from "@/core/language/interpret";
import { describePlan } from "@/core/language/describe";
import type { Outcome } from "@/lib/assistant";
import { WorkflowFailure } from "@/lib/workflowFailure";
import { ProcessingStatus } from "./ProcessingStatus";
import { formatBytes } from "@/core/limits";
import { download } from "@/lib/download";
import { WorkflowPicker } from "./WorkflowPicker";
import {
  rebaseMentions,
  replaceMention,
  type MentionDraft,
} from "./mentionDraft";

export type Ready = Extract<Reading, { status: "ready" }>;
export type Run = (
  plan: Plan,
  text: string,
  reading: Ready,
) => void | Promise<void>;
const NOTHING: Context = { files: [] };

function usePromptExample(examples: string[] | undefined, paused: boolean) {
  const [example, setExample] = useState(examples?.[0]);
  useEffect(() => {
    if (!examples?.length || paused) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer: number;
    let index = 0;
    let length = 0;
    let deleting = false;

    const tick = () => {
      length += deleting ? -1 : 1;
      setExample(examples[index].slice(0, length));
      const complete = length === examples[index].length;
      if (length === 0) {
        index = (index + 1) % examples.length;
        deleting = false;
      } else if (complete) {
        deleting = true;
      }
      timer = window.setTimeout(tick, complete ? 3000 : deleting ? 30 : 65);
    };
    const start = () => {
      window.clearTimeout(timer);
      length = examples[index].length;
      deleting = true;
      setExample(examples[index]);
      if (!motion.matches) timer = window.setTimeout(tick, 3000);
    };
    start();
    motion.addEventListener("change", start);
    return () => {
      window.clearTimeout(timer);
      motion.removeEventListener("change", start);
    };
  }, [examples, paused]);
  return paused ? examples?.[0] : example;
}

export function CommandBar({
  run,
  context = NOTHING,
  settle,
  accept,
  placeholder,
  promptExamples,
  initial = "",
  autoRun = false,
  disabled = false,
  suggestions = [],
  suggestionCategory = "images",
  save,
  references,
  add,
  stop,
  attachments,
  actions,
  controls,
  emptyDropzone,
  draft,
  interpretPlacement = false,
}: {
  run: Run;
  /** The workspace the instruction is read against. */
  context?: Context;
  /** Waits for facts this instruction needs, such as picture colours. */
  settle?: (text: string) => Promise<Context>;
  /** Continues from the last completed step of a workflow that stopped early. */
  accept?: (outcome: Outcome) => void;
  placeholder?: string;
  promptExamples?: string[];
  initial?: string;
  autoRun?: boolean;
  disabled?: boolean;
  suggestions?: string[];
  suggestionCategory?: "images" | "pdf" | "powerpoint";
  references?: [
    MentionDraft,
    React.Dispatch<React.SetStateAction<MentionDraft>>,
  ];
  add?: () => void;
  actions?: React.ReactNode;
  attachments?: React.ReactNode;
  interpretPlacement?: boolean;
  draft?: [string, React.Dispatch<React.SetStateAction<string>>];
  emptyDropzone?: boolean;
  controls?: React.ReactNode;
  stop?: () => void;
  save?: (text: string) => void;
}) {
  const [mode, setMode] = useState<Mode>("Live");
  useEffect(() => {
    const sync = () => setMode(defaults());
    const frame = requestAnimationFrame(sync);
    window.addEventListener("forge-mode", sync);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("forge-mode", sync);
    };
  }, []);
  const localDraft = useState(initial);
  const [text, set] = draft ?? localDraft,
    [done, report] = useState(""),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const placementChoice = useRef<HTMLButtonElement>(null);
  const [stopped, recover] = useState<WorkflowFailure>();
  const recovery = stopped?.outputs ?? [];
  const [reply, ask] = useState<Exclude<Reading, Ready>>();
  const answers = useRef<Record<string, string>>({});
  const form = useRef<HTMLFormElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const [focused, setFocused] = useState(false);
  const example = usePromptExample(promptExamples, focused || !!text);
  useEffect(() => {
    const field = area.current;
    if (!field || CSS.supports("field-sizing", "content")) return;
    const resize = () => {
      field.style.height = "auto";
      field.style.height = field.scrollHeight + "px";
    };
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [text]);
  // The list belongs to the text it was opened for, so any edit reopens or moves it.
  const list = useId();
  const [picker, pickAt] = useState({ text: "", at: 0, closed: false });
  const [cursor, move] = useState(text.length);
  const files = references ? context.files : [];
  const mentions = useMemo(
    () => (references ? rebaseMentions(references[0], text) : []),
    [references, text],
  );
  const current = { text, mentions };
  const bound = new Set(mentions.map((m) => m.id));
  const prefix = text.slice(0, cursor);
  const start = prefix.lastIndexOf("@");
  const part = prefix.match(/(?:^|\s)@"?([^@"\n]*)$/)?.[1].toLowerCase();
  const names =
    part === undefined ||
    mentions.some((m) => start >= m.start && start < m.end)
      ? []
      : files
          .filter(
            (f) => !bound.has(f.id) && f.name.toLowerCase().includes(part),
          )
          .sort(
            (a, b) =>
              Number(b.name.toLowerCase().startsWith(part)) -
              Number(a.name.toLowerCase().startsWith(part)),
          );
  function label(file: (typeof files)[number]) {
    return files.some((f) => f.id !== file.id && f.name === file.name)
      ? file.name + " · " + (files.indexOf(file) + 1)
      : file.name;
  }
  const at = picker.text === text ? Math.min(picker.at, names.length - 1) : 0;
  const choosing = names.length > 0 && !(picker.text === text && picker.closed);
  useEffect(() => {
    if (choosing)
      document.getElementById(list + at)?.scrollIntoView({ block: "nearest" });
  }, [choosing, list, at]);
  function edit(next: MentionDraft, caret: number) {
    set(next.text);
    references?.[1](next);
    move(caret);
    clear();
    area.current?.focus();
    requestAnimationFrame(() => area.current?.setSelectionRange(caret, caret));
  }
  function mention(file: (typeof files)[number]) {
    const next = replaceMention(current, start, cursor, file);
    edit(next, cursor + next.text.length - text.length);
  }
  const submission = useRef(0);
  const sent = useRef(false);
  useEffect(() => {
    if (!autoRun || disabled || sent.current || !initial || text !== initial)
      return;
    sent.current = true;
    form.current?.requestSubmit();
  }, [autoRun, disabled, initial, text]);
  // What the composer understands so far. It is the same reading that a submit would run.
  const typed = useDeferredValue(text);
  const understood = useMemo(() => {
    if (typed !== text || !typed.trim() || !context.files.length) return [];
    const reading = interpret(typed, { ...context, mentions });
    return reading.status === "ready"
      ? describePlan(reading.plan, reading.over ?? context.files)
      : [];
  }, [typed, text, context, mentions]);
  let plan: Plan = [];
  try {
    plan = parseCommand(text);
  } catch {}
  const clear = () => {
    report("");
    fail("");
    recover(undefined);
    ask(undefined);
    answers.current = {};
  };
  async function submit() {
    const id = ++submission.current;
    fail("");
    report("");
    recover(undefined);
    ask(undefined);
    wait(true);
    try {
      const facts = settle ? await settle(text) : context;
      const reading = interpret(text, {
        ...facts,
        mentions,
        answers: { ...facts.answers, ...answers.current },
      });
      if (submission.current !== id) return;
      if (reading.status !== "ready") {
        ask(reading);
        return;
      }
      await run(reading.plan, text, reading);
      if (submission.current !== id) return;
      answers.current = {};
      set((current) => (current === text ? "" : current));
      references?.[1]((last) =>
        last.text === text ? { text: "", mentions: [] } : last,
      );
      if (!stop && !add) report("Applied · " + text);
      else if (reading.notes.length) report(reading.notes.join(" "));
    } catch (e) {
      if (submission.current !== id) return;
      if (e instanceof WorkflowFailure) recover(e);
      fail(e instanceof Error ? e.message : "Cannot run command.");
    } finally {
      if (submission.current === id) wait(false);
    }
  }
  const ambiguous =
    interpretPlacement &&
    plan.some(
      (step) => step.op === "place" && step.mode === "insert" && !step.anchor,
    ) &&
    /\bon\s+(?:the )?(?:page|\d+|\w+ page)/i.test(text);
  const needsChoice =
    ambiguous &&
    plan.length === 1 &&
    plan[0].op === "place" &&
    plan[0].image === "single" &&
    /^(?:add|insert|put)\b/i.test(text.trim());
  function choosePlacement(preposition: "inside" | "as") {
    set(
      text.replace(
        /@"[^"]+"|@\S+|\bon(?=\s+(?:the )?(?:page|\d+|\w+ page))/gi,
        (word) => (word.startsWith("@") ? word : preposition),
      ),
    );
    area.current?.focus();
  }
  return (
    <div className="composer-stack">
      {(add || save) && (
        <WorkflowPicker
          hasDraft={!!text}
          insert={(instruction) => {
            references?.[1]({ text: instruction, mentions: [] });
            set(instruction);
            clear();
            area.current?.focus();
            area.current?.scrollIntoView({ block: "center" });
          }}
        />
      )}
      {emptyDropzone && add && (
        <UniversalDropzone
          title="Drop files here"
          hint="Choose one or more files, or paste them here."
          onChoose={add}
        />
      )}
      <div className="forge-composer">
        {attachments}
        {mentions.length > 0 && (
          <ul className="mention-chips" aria-label="Referenced files">
            {mentions.map((m) => {
              const file = files.find((f) => f.id === m.id);
              const name = file ? label(file) : text.slice(m.start, m.end);
              return (
                <li key={m.id} data-missing={!file}>
                  <button
                    type="button"
                    title={name}
                    aria-label={"Change reference to " + name}
                    onClick={() =>
                      edit(
                        replaceMention(current, m.start, m.end, "edit"),
                        m.start + 1,
                      )
                    }
                  >
                    {file ? "@" : "Removed · "}
                    {name}
                  </button>
                  <button
                    type="button"
                    aria-label={"Remove reference to " + name}
                    onClick={() =>
                      edit(replaceMention(current, m.start, m.end), m.start)
                    }
                  >
                    <CrossIcon size={14} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <form
          ref={form}
          onSubmit={async (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (disabled || busy || stop || !text.trim()) return;
            if (emptyDropzone && add) {
              add();
              return;
            }
            if (needsChoice) {
              placementChoice.current?.focus();
              return;
            }
            await submit();
          }}
        >
          <textarea
            ref={area}
            rows={2}
            data-testid="command"
            aria-keyshortcuts="Enter Shift+Enter"
            enterKeyHint="send"
            aria-label="FileGPT Assistant"
            aria-autocomplete={files.length ? "list" : undefined}
            aria-controls={choosing ? list : undefined}
            aria-activedescendant={choosing ? list + at : undefined}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onSelect={(event) => move(event.currentTarget.selectionStart)}
            placeholder={
              promptExamples
                ? `Try “${example ?? promptExamples[0]}”`
                : (placeholder ?? "What would you like to do with your files?")
            }
            onPaste={(e) => {
              const list = Array.from(e.clipboardData.files);
              if (list.length) {
                e.preventDefault();
                ingestFiles(list, "paste");
              }
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (choosing) {
                const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
                if (step || ["Enter", "Tab", "Escape"].includes(e.key)) {
                  e.preventDefault();
                  if (step)
                    pickAt({
                      text,
                      at: (at + step + names.length) % names.length,
                      closed: false,
                    });
                  else if (e.key === "Escape")
                    pickAt({ text, at, closed: true });
                  else mention(names[at]);
                  return;
                }
              }
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                form.current?.requestSubmit();
              }
            }}
            value={text}
            onChange={({ currentTarget: { value, selectionStart } }) => {
              references?.[1]({
                text: value,
                mentions: rebaseMentions(current, value, selectionStart),
              });
              move(selectionStart);
              set(value);
              clear();
            }}
            maxLength={MAX_INSTRUCTION}
          />
          {choosing && (
            <ul
              id={list}
              role="listbox"
              aria-label="Files"
              className="mention-list"
            >
              {names.map((file, i) => (
                <li
                  key={file.id}
                  id={list + i}
                  role="option"
                  aria-selected={i === at}
                  style={
                    {
                      "--file-tint": `var(--color-cat-${categoryForFile(undefined, file.name) ?? "images"})`,
                    } as React.CSSProperties
                  }
                  onPointerMove={() => {
                    if (i !== at) pickAt({ text, at: i, closed: false });
                  }}
                  // Keep the caret in the text while choosing with a pointer.
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => mention(file)}
                >
                  {label(file)}
                </li>
              ))}
            </ul>
          )}
          <div className="composer-bar">
            {add && (
              <button
                type="button"
                aria-label="Attach files"
                title="Attach files"
                className="attach-button"
                onClick={add}
              >
                <AttachIcon size={17} />
                Attach
              </button>
            )}
            {files.some((file) => !bound.has(file.id)) && (
              <button
                type="button"
                aria-label="Reference file"
                title="Mention a file by name"
                className="forge-icon"
                onClick={() => {
                  const value = text + (text && !/\s$/.test(text) ? " @" : "@");
                  edit({ text: value, mentions }, value.length);
                }}
              >
                <MentionIcon size={18} />
              </button>
            )}
            <button
              type="button"
              aria-label="Assistant settings"
              title="Settings"
              className="forge-icon"
              onClick={() =>
                document
                  .querySelector<HTMLButtonElement>(
                    "header [aria-label=Settings]",
                  )
                  ?.click()
              }
            >
              <SettingsIcon size={18} />
            </button>
            <span className="command-hint">
              <kbd>Enter</kbd> to send, <kbd>Shift Enter</kbd> for a new line
            </span>
            {controls ??
              (add && (
                <select
                  aria-label="Playback speed"
                  title="Live shows each change, Fast shortens it, Instant goes straight to the result"
                  value={mode}
                  onChange={(e) => {
                    const next = e.target.value as Mode;
                    localStorage.setItem("forge.mode", next);
                    window.dispatchEvent(new Event("forge-mode"));
                  }}
                >
                  {["Live", "Fast", "Instant"].map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              ))}
            {stop ? (
              <button
                type="button"
                aria-label="Stop processing"
                title="Stop"
                className="forge-send"
                data-stop
                onClick={() => {
                  submission.current++;
                  wait(false);
                  stop();
                  report(
                    "Processing cancelled. Your original files are unchanged.",
                  );
                }}
              >
                <StopIcon size={22} />
              </button>
            ) : (
              <button
                data-testid="command-run"
                aria-label="Send instruction"
                title="Send"
                disabled={disabled || busy || !text.trim()}
                className="forge-send"
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  fill="none"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden
                >
                  <path d="M12 20V4m-6.5 6.5L12 4l6.5 6.5" />
                </svg>
              </button>
            )}
          </div>
        </form>
      </div>
      {ambiguous && !busy && (
        <div className="interpretation">
          {needsChoice
            ? "How should I add the image?"
            : "Place onto the existing page"}
          {needsChoice && (
            <button
              ref={placementChoice}
              className="mac-btn px-2 py-1"
              onClick={() => choosePlacement("inside")}
            >
              Place onto the existing page
            </button>
          )}
          <button
            className="mac-btn px-2 py-1"
            onClick={() => choosePlacement("as")}
          >
            Insert as a new page
          </button>
        </div>
      )}
      {reply && (
        <div className="reply" role="alert" data-testid="question">
          <p>{reply.message}</p>
          {reply.status === "clarify" && reply.options.length > 0 && (
            <div className="reply-options">
              {reply.options.map((option) => (
                <button
                  type="button"
                  key={option.value}
                  className="mac-btn min-h-9 px-3.5"
                  onClick={() => {
                    answers.current = {
                      ...answers.current,
                      [reply.slot!]: option.value,
                    };
                    void submit();
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {understood.length > 0 && !busy && !stop && !reply && !ambiguous && (
        <ol
          className="understood"
          data-testid="understood"
          aria-label="What FileGPT will do"
        >
          {understood.slice(0, 8).map((step, i) => (
            <li key={i}>{step}</li>
          ))}
          {understood.length > 8 && <li>{understood.length - 8} more steps</li>}
        </ol>
      )}
      {save && (plan.length > 0 || understood.length > 0) && !busy && (
        <button
          type="button"
          className="mt-1 min-h-9 text-sm text-ember-text"
          onClick={() => {
            try {
              save(text);
              fail("");
              report("Workflow saved on this device.");
            } catch {
              fail(
                "Couldn’t save this workflow. Check browser storage permissions and try again.",
              );
            }
          }}
        >
          Save workflow
        </button>
      )}
      {busy && !stop && !interpretPlacement && (
        <ProcessingStatus label="Applying your instruction…" />
      )}
      {done && !error && (
        <p className="mt-2 text-xs text-muted" role="status">
          {done}
        </p>
      )}
      {error && !stopped?.missed && (
        <p role="alert" className="notice mt-2.5 bg-bad-soft text-bad">
          <AlertIcon size={18} />
          {error}
        </p>
      )}
      {recovery.length > 0 && (
        <div className="recovery mt-2.5 flex flex-wrap items-center gap-2 rounded-xl bg-warn-soft p-3.5 text-sm text-warn">
          <strong>
            {stopped?.missed ? "Limit not reached" : "Last completed step"}
          </strong>
          {stopped?.missed ? (
            <p role="alert">{stopped.message}</p>
          ) : (
            <p>
              Your originals are unchanged. Download the last completed step, or
              carry on from it.
            </p>
          )}
          {recovery.map((file, i) => (
            <button
              type="button"
              className="mac-btn flex items-center gap-2 wrap-anywhere px-3 py-2 text-left font-semibold"
              key={i}
              data-testid="recovered-download"
              onClick={() => {
                try {
                  download(file);
                } catch {
                  fail(
                    "Couldn’t start the download. Check your browser’s download settings and try again.",
                  );
                }
              }}
            >
              <DownloadIcon size={17} className="shrink-0" />
              Download {file.name} ({formatBytes(file.size)})
            </button>
          ))}
          {accept && stopped?.outcome && (
            <button
              type="button"
              className="mac-btn px-3 py-2"
              onClick={() => {
                const { outcome } = stopped;
                clear();
                set("");
                accept(outcome!);
              }}
            >
              Use this result
            </button>
          )}
        </div>
      )}
      {(actions || suggestions.length > 0) && (
        <div
          className="command-actions"
          data-testid="suggestions"
          role="group"
          aria-label="Suggested actions"
        >
          {suggestions.map((s, i) => (
            <button
              type="button"
              key={s}
              data-testid={
                interpretPlacement && !i ? "tool-pdf-compose" : undefined
              }
              onClick={() => {
                set(s);
                clear();
                area.current?.focus();
              }}
            >
              <ToolIcon
                size="sm"
                tool={{
                  category: interpretPlacement ? "pdf" : suggestionCategory,
                  glyph: interpretPlacement
                    ? i === 0
                      ? "image"
                      : i === 1
                        ? "edit"
                        : "compress"
                    : "convert",
                }}
              />
              {interpretPlacement
                ? ["Insert image as page", "Place on page", "Compress PDF"][i]
                : s}
            </button>
          ))}
          {actions}
        </div>
      )}
    </div>
  );
}
