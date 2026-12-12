import { nativeOps } from "@/core/docs/native";
export function McpManifest() {
  return (
    <details
      className="rounded-2xl border border-line bg-surface p-5"
      data-testid="mcp-manifest"
    >
      <summary className="cursor-pointer font-semibold">
        Explore {nativeOps.length} local operations
      </summary>
      <ul className="mt-4 max-h-96 divide-y divide-line overflow-auto">
        {nativeOps.map((o) => (
          <li
            key={o.id}
            className="flex flex-wrap justify-between gap-2 py-2 text-sm"
          >
            <code className="text-ember-text">{o.id}</code>
            <span>
              {o.name} · {o.accepts.join(", ") || "any"}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}
