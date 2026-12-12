import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
    coverage: {
      provider: "v8",
      include: ["src/core/**/*.ts", "src/lib/**/*.ts"],
      reporter: ["text-summary", "text"],
      thresholds: { lines: 80, functions: 80, branches: 75, statements: 80 },
    },
  },
});
