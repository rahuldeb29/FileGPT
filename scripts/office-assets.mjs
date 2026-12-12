import { mkdirSync, copyFileSync } from "node:fs";
const font = "node_modules/@fontsource/noto-sans/";
mkdirSync("public/fonts", { recursive: true });
copyFileSync(font + "LICENSE", "public/fonts/LICENSE");
for (const f of ["latin-ext", "cyrillic", "greek"])
  copyFileSync(
    font + "files/noto-sans-" + f + "-400-normal.woff",
    "public/fonts/" + f + ".woff",
  );
