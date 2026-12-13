"use client";
import { useState, useEffect, useRef } from "react";
import { parseCommand, type Plan } from "@/core/assistant";

export function CommandBar({
  run,
  initial = "",
  autoRun = false,
  disabled = false,
  suggestions = [],
  save,
}: {
  run: (plan: Plan, text: string) => void | Promise<void>;
  initial?: string;
  autoRun?: boolean;
  disabled?: boolean;
  suggestions?: string[];
  save?: (text: string) => void;
}) {
  const [text, set] = useState(initial),
    [done, report] = useState(""),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const form = useRef<HTMLFormElement>(null);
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
    <div className="mx-auto my-3 w-full rounded-xl border border-line bg-surface p-2">
      <form
        ref={form}
        className="flex items-center gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          fail("");
          wait(true);
          try {
            await run(parseCommand(text), text);
            report("Applied · " + text);
          } catch (e) {
            fail(e instanceof Error ? e.message : "Cannot run command.");
          } finally {
            wait(false);
          }
        }}
      >
        <span className="hidden pl-2 text-sm font-semibold text-ember-text sm:inline">
          Assistant
        </span>
        <input
          data-testid="command"
          aria-label="FileGPT Assistant"
          placeholder="Describe a file task"
          className="min-w-0 flex-1 rounded-lg bg-paper px-3 py-3 text-sm"
          value={text}
          onChange={(e) => {
            set(e.target.value);
            report("");
            fail("");
          }}
          maxLength={500}
        />
        <button
          data-testid="command-run"
          disabled={disabled || busy || !text.trim()}
          className="rounded-lg bg-ink px-5 py-3 text-sm font-semibold text-surface disabled:opacity-50"
        >
          {busy ? "Working…" : "Run"}
        </button>
      </form>
      {plan.length > 0 && (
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
