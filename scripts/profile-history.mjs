// Run today's deterministic harnesses against the actual historic engine
// source. No checkout and no changes to the installed package tree.
// node scripts/profile-history.mjs 0664cc3 pdf 1 10 split
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve, relative, sep } from "node:path";
import { unzipSync } from "fflate";
import { build } from "esbuild";
import assert from "node:assert/strict";

const [ref, kind, ...args] = process.argv.slice(2);
const scripts = { pdf: "pdf-resources", office: "office-duplicates", data: "tables" };
assert(["ef819f3","0664cc3"].includes(ref));
assert(Object.hasOwn(scripts,kind));
const git = (...argv) => execFileSync("git",argv,{maxBuffer:64*1024*1024});
const source = unzipSync(git("archive","--format=zip",ref,"src"));
const dir = resolve(".model-cache","history");
mkdirSync(dir,{recursive:true});
const output = resolve(dir,ref+"-"+kind+".cjs");
// Keep fixture readers, dependencies, byte checks and the Node codec fixed.
// Only the algorithm under measurement and its local dependencies come
// from the snapshot. The previous Office pass encoded all 20 parts.
const entry = resolve("scripts/profile-"+scripts[kind]+".ts");
const loaded = new Set();
const result = await build({
  entryPoints:[entry],bundle:true,platform:"node",format:"cjs",
  packages:"external",write:false,
  alias:{"@":resolve("src")},
  plugins:[{name:"snapshot",setup(b) {
    b.onResolve({filter:/worker\/rustCompression$/},() => ({
      path:resolve("src/worker/rustCompression.ts"),external:true,
    }));
    b.onResolve({filter:/engines-helpers$/},() => ({
      path:resolve("tests/unit/engines-helpers.ts"),external:true,
    }));
    b.onLoad({filter:/\.(ts|tsx|json)$/},({path})=>{
      const key=relative(process.cwd(),path).split(sep).join("/");
      if (!key.startsWith("src/")) return;
      // The newer adapter is imported by the harness but never called
      // during the historical Office measurement.
      if (/^src\/worker\/rust/.test(key)) return;
      assert(source[key], "Absent from "+ref+": "+key);
      loaded.add(key);
      return {contents:source[key],loader:key.split(".").pop()};
    });
  }}],
});
const target = {pdf:"pdf",office:"officeCompress",data:"data"}[kind];
assert(loaded.has("src/engines/"+target+".ts"));
console.log({ref:git("rev-parse",ref).toString().trim(),kind,files:loaded.size});
writeFileSync(output,result.outputFiles[0].contents);
execFileSync(process.execPath,["--expose-gc","--import","tsx",output,...args],{stdio:"inherit"});
