"use client";
import { useState, useEffect, useRef } from "react";
import { ToolIcon } from "./ToolIcon";
import { Sliders } from "./Navbar";
import { ingestFiles } from "@/lib/ingest";
import { defaults, type Mode } from "@/lib/playback";
import { parseCommand, type Plan } from "@/core/assistant";

export function CommandBar({
  run,
  placeholder,
  initial = "",
  autoRun = false,
  disabled = false,
  suggestions = [],
  suggestionCategory = "images",
  save,
  files = [],
  add,
  stop,
  attachments,
  actions,
  controls,
  emptyDropzone,
  draft,
  interpretPlacement = false,
}: {
  run: (plan: Plan, text: string) => void | Promise<void>;
  placeholder?: string;
  initial?: string;
  autoRun?: boolean;
  disabled?: boolean;
  suggestions?: string[];
  suggestionCategory?: "images" | "pdf" | "powerpoint";
  files?: string[];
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
  const form = useRef<HTMLFormElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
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
  const mention = text.match(/@([^@\n]*)$/)?.[1];
  const submission = useRef(0);
  const sent = useRef(false);
  useEffect(() => {
    if (!autoRun || disabled || sent.current || !initial || text !== initial)
      return;
    sent.current = true;
    form.current?.requestSubmit();
  }, [autoRun, disabled, initial, text]);
  let plan: Plan = [];
  try {
    plan = parseCommand(text);
  } catch {}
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
      <div
        className="forge-composer"
        data-testid={emptyDropzone ? "dropzone" : undefined}
      >
        {attachments}
        <form
          ref={form}
          onSubmit={async (e) => {
            e.preventDefault();
            if (disabled || busy || stop || !text.trim()) return;
            if (needsChoice) {
              placementChoice.current?.focus();
              return;
            }
            const id = ++submission.current;
            fail("");
            wait(true);
            try {
              await run(parseCommand(text), text);
              if (submission.current !== id) return;
              set((current) => (current === text ? "" : current));
              if (!stop && !add) report("Applied · " + text);
            } catch (e) {
              if (submission.current !== id) return;
              fail(e instanceof Error ? e.message : "Cannot run command.");
            } finally {
              if (submission.current === id) wait(false);
            }
          }}
        >
          <textarea
            ref={area}
            rows={1}
            data-testid="command"
            aria-label="FileGPT Assistant"
            placeholder={
              placeholder ?? "What would you like to do with your files?"
            }
            onPaste={(e) => {
              const list = Array.from(e.clipboardData.files);
              if (list.length) {
                e.preventDefault();
                ingestFiles(list, "paste");
              }
            }}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                form.current?.requestSubmit();
              }
            }}
            value={text}
            onChange={(e) => {
              set(e.target.value);
              report("");
              fail("");
            }}
            maxLength={500}
          />
          {mention !== undefined &&
            files
              .filter((n) => n.toLowerCase().startsWith(mention.toLowerCase()))
              .map((name, i) => (
                <button
                  type="button"
                  className="mac-btn m-1 px-3 py-1 text-sm break-all"
                  key={i}
                  onClick={() => {
                    set(
                      text.slice(0, text.lastIndexOf("@")) +
                        "@" +
                        (name.includes(" ") ? JSON.stringify(name) : name) +
                        " ",
                    );
                    area.current?.focus();
                  }}
                >
                  @{name}
                </button>
              ))}
          <div className="flex items-center gap-1">
            {add && (
              <button
                type="button"
                aria-label="Attach files"
                data-testid={emptyDropzone ? "select-files" : undefined}
                title="Attach files"
                className="forge-icon text-2xl"
                onClick={add}
              >
                +
              </button>
            )}
            <button
              type="button"
              aria-label="Assistant settings"
              className="forge-icon"
              onClick={() =>
                document
                  .querySelector<HTMLButtonElement>(
                    "header [aria-label=Settings]",
                  )
                  ?.click()
              }
            >
              <Sliders />
            </button>
            {!!files.length && (
              <button
                type="button"
                aria-label="Reference file"
                className="forge-icon text-lg"
                onClick={() => {
                  set(text + (text && !/\s$/.test(text) ? " @" : "@"));
                  area.current?.focus();
                }}
              >
                @
              </button>
            )}
            <span className="flex-1" />
            {controls ??
              (add && (
                <select
                  aria-label="Playback speed"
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
                className="forge-send"
                onClick={() => {
                  submission.current++;
                  wait(false);
                  stop();
                }}
              >
                ■
              </button>
            ) : (
              <button
                data-testid="command-run"
                aria-label="Send instruction"
                disabled={disabled || busy || !text.trim()}
                className="forge-send"
              >
                <svg
                  width="21"
                  height="21"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth="2"
                  fill="none"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 21V3m-7 7 7-7 7 7" />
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
      {save && plan.length > 0 && !busy && (
        <button className="mt-1 text-xs text-muted" onClick={() => save(text)}>
          Save workflow
        </button>
      )}
      {done && !error && (
        <p className="mt-2 text-xs text-muted" role="status">
          {done}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-bad">
          {error}
        </p>
      )}
      {(actions || suggestions.length > 0) && (
        <div className="command-actions" data-testid="suggestions">
          {suggestions.map((s, i) => (
            <button
              type="button"
              key={s}
              data-testid={
                interpretPlacement && !i ? "tool-pdf-compose" : undefined
              }
              onClick={() => {
                set(s);
                fail("");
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
