// Explicit local command for trusted files only. No browser upload or HTTP endpoint.
import {stat,readFile,writeFile,realpath} from "node:fs/promises";
import {basename,dirname,join} from "node:path";
import {sniffUniversal} from "@/core/docs/kinds";
import {officePdf} from "../mcp/office";
async function main(){
 const [file,settings]=process.argv.slice(2);
 if(!file)throw Error("Pass the path to a trusted Office document.");
 const path=await realpath(file);
 const meta=await stat(path);
 if(!meta.isFile()||meta.size>50000000)throw Error("Choose a file up to 50 MB.");
 const name=basename(path);
 const bytes=new Uint8Array(await readFile(path));
 const output=await officePdf({name,bytes,kind:sniffUniversal(bytes,name)},settings?JSON.parse(settings):{});
 await writeFile(join(dirname(path),output.name),output.bytes,{flag:"wx",mode:0o600});
 console.log("Saved a validated PDF alongside the source.");
}
main().catch(e=>{
 console.error(e?.code==="EEXIST"?"The PDF already exists. No files were overwritten.":"Export failed. Close Office and check the format, permissions and print options. Use trusted local OOXML without external links or active content.");
 process.exitCode=1;
});
