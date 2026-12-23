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
    <article className="client">
      <div className="min-w-0">
        <h2>{name}</h2>
        <p>{detail}</p>
        <button
          className="mac-btn min-h-9 px-3.5"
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
      <pre tabIndex={0} aria-label={`${name} setup`}>
        <code>{config}</code>
      </pre>
    </article>
  );
}
