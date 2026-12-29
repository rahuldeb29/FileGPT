/** The instruction entry point shared by every workspace, the MCP server and the tests. */
import { interpret } from "./language/interpret";
import type { Plan } from "./plan";

export { planSchema, type Plan } from "./plan";
export { organize } from "./organizer/arrange";

/** Reads an instruction without knowing any files. Anything uncertain is an error. */
export function parseCommand(text: string): Plan {
  const reading = interpret(text, { files: [], syntaxOnly: true });
  if (reading.status === "ready") return reading.plan;
  throw Error(reading.message);
}
