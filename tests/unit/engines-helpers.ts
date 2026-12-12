import { readFileSync } from "node:fs";
import { join } from "node:path";
export { nodePlatform } from "../../mcp/platform";
import { sniffUniversal } from "@/core/docs/kinds";
import type { RunInput } from "@/engines/run";

export const fixture = (name: string): RunInput => {
  const bytes = new Uint8Array(
    readFileSync(join(__dirname, "..", "fixtures", "docs", name)),
  );
  return { name, bytes, kind: sniffUniversal(bytes, name) };
};
