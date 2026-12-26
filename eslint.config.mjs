import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    // Playwright trace bundles include copies of application and third-party JS.
    "test-results/**",
    ".model-cache/**",
    "public/qpdf/**",
    "public/ocr/**",
    "public/media-core/**",
    "public/mask-core/**",
    "public/pdf-core/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
