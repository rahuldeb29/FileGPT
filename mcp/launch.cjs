/* eslint-disable @typescript-eslint/no-require-imports */
// Clients may start from any working directory. Resolve tsconfig from FileForge.
process.chdir(require("node:path").resolve(__dirname, ".."));
require("tsx/cjs");
require("./server.ts");
