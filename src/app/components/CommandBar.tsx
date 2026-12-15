"use client";
import { useState, useEffect, useRef } from "react";
import { Sliders } from "./Navbar";
import { ingestFiles } from "@/lib/ingest";
import { parseCommand, type Plan } from "@/core/assistant";

export function CommandBar({
  run,
  placeholder,
  initial = "",
  autoRun = false,
  disabled = false,
  suggestions = [],
  save,
  files = [],
  add,
  stop,
}: {
  run: (plan: Plan, text: string) => void | Promise<void>;
  placeholder?: string;
  initial?: string;
  autoRun?: boolean;
  disabled?: boolean;
  suggestions?: string[];
  files?: string[];
  add?: () => void;
  stop?: () => void;
  save?: (text: string) => void;
}) {
  const [text, set] = useState(initial),
    [done, report] = useState(""),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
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
  return (
    <div className="forge-composer">
      <form
        ref={form}
        onSubmit={async (e) => {
          e.preventDefault();
          if (disabled || busy || stop || !text.trim()) return;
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
          aria-label="FileForge Assistant"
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
                set(text + "@");
                area.current?.focus();
              }}
            >
              @
            </button>
          )}
          <span className="flex-1" />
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
      {plan.length > 0 && !busy && (
        <div
          className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted"
          data-testid="plan"
        >
          {plan.map((p, i) => (
            <span key={i} className="rounded-md bg-paper px-2 py-1">
              {i + 1}. {p.op}{" "}
              {Object.entries(p)
                .filter(([k, v]) => k !== "op" && v !== undefined)
                .map(([k, v]) =>
                  k === "targetKB"
                    ? "under " + v + " KB"
                    : k === "width"
                      ? v + " px wide"
                      : k + " " + v,
                )
                .join(" · ")}
            </span>
          ))}
          {save && <button onClick={() => save(text)}>Save workflow</button>}
        </div>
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
      <div className="flex flex-wrap gap-2">
        {suggestions.map((s) => (
          <button
            type="button"
            key={s}
            className="mt-2 rounded-full border border-line px-3 py-1 text-xs text-ink-soft hover:border-ember"
            onClick={() => set(s)}
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}
