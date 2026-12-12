"use client";
import { useState } from "react";
export function MCPIntegrationCard({
  name,
  detail,
  config,
}: {
  name: string;
  detail: string;
  config: string;
}) {
  const [copy, setCopy] = useState("Copy setup");
  return (
    <article className="min-w-0 rounded-2xl border border-line bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold text-ink">{name}</h2>
        <button
          className="rounded-lg bg-ember px-3 py-2 text-sm font-semibold text-white"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(config);
              setCopy("Copied");
            } catch {
              setCopy("Select the text below");
            }
          }}
        >
          {copy}
        </button>
      </div>
      <p className="mt-3 text-sm leading-relaxed text-muted">{detail}</p>
      <pre className="mt-4 overflow-x-auto rounded-xl bg-paper p-4 text-sm text-ink">
        <code>{config}</code>
      </pre>
    </article>
  );
}
