import { expect, it } from "vitest";
import { DOC_OPS } from "@/core/docs/ops";
import { BUILT_IN_OPERATIONS } from "@/core/registry/operations";
import { interpret } from "@/core/language/interpret";
import { BY_HAND, EXAMPLES } from "@/core/language/examples";
import { compileWorkflow, type Artifact } from "@/core/workflow";

const ids = [...DOC_OPS, ...BUILT_IN_OPERATIONS].map((o) => o.id);

it("accounts for every registered tool", () => {
  const listed = [...Object.keys(EXAMPLES), ...Object.keys(BY_HAND)];
  expect(listed.sort()).toEqual([...ids].sort());
});

it.each(Object.entries(EXAMPLES))("%s is reached by its phrase", (id, e) => {
  const files: Artifact[] = e.files.map((kind, i) => ({
    id: "f" + i,
    name: `file${i + 1}.${kind}`,
    kind,
    ...(kind === "pdf" || kind === "pptx" ? { pages: 8 } : {}),
  }));
  const reading = interpret(e.say, { files, focus: files.map((f) => f.id) });
  expect(reading.status === "ready" ? "ready" : reading.message).toBe("ready");
  if (reading.status !== "ready") return;
  const reached = compileWorkflow(files, reading.plan)
    .flatMap((stage) => stage.tasks)
    .map((t) => (t.engine === "keep" ? "keep" : t.id));
  expect(reached).toContain(id);
});
