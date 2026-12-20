import {test,expect,type Page,type TestInfo} from "@playwright/test";
import {PDFDocument,PDFName,StandardFonts,PDFRawStream,decodePDFRawStream,rgb,degrees} from "pdf-lib";
import {readFile} from "node:fs/promises";
import sharp from "sharp";

const resume="tests/fixtures-resume.pdf";
const button=(p:Page,name:string)=>p.getByRole("button",{name,exact:true});
const region=(p:Page,name:string)=>button(p,"Edit "+name);
const input=(p:Page)=>p.getByLabel("Edit text",{exact:true});
async function open(p:Page,file:string|Uint8Array){
 await p.goto("/tools/edit-pdf");
 await p.getByTestId("file-input").setInputFiles(typeof file==="string"?file:{name:"example.pdf",mimeType:"application/pdf",buffer:Buffer.from(file)});
}
async function pixels(p:Page){
 const data=await p.locator("[data-pdf-page] canvas").evaluate(e=>(e as HTMLCanvasElement).toDataURL());
 return Buffer.from(data.split(",")[1],"base64");
}
async function save(p:Page,info:TestInfo){
 const [d]=await Promise.all([p.waitForEvent("download"),button(p,"Save PDF").click()]);
 const path=info.outputPath("actual.pdf");await d.saveAs(path);return readFile(path);
}
async function change(p:Page,from:string,to:string){
 await region(p,from).click();
 const box=input(p);
 await expect(box).toHaveValue(from);
 await expect(box).toHaveJSProperty("spellcheck",false);
 await expect(box).toHaveAttribute("autocapitalize","none");
 await box.fill(to);await box.press("Enter");
 await expect(region(p,to)).toBeVisible({timeout:15000});
}
function streams(doc:PDFDocument){
 return doc.context.enumerateIndirectObjects().flatMap(([,obj])=>obj instanceof PDFRawStream&&!obj.dict.has(PDFName.of("Subtype"))?[Buffer.from(decodePDFRawStream(obj).decode()).toString("latin1")]:[]).filter(s=>s.includes("BT")).join("\n");
}
async function extracted(bytes:Uint8Array){
 const pdf=await import("pdfjs-dist/legacy/build/pdf.mjs");
 const src=await pdf.getDocument({data:new Uint8Array(bytes),fontExtraProperties:true}).promise;
 try{
 const page=await src.getPage(1);await page.getOperatorList();
 return (await page.getTextContent()).items.flatMap(t=>"str" in t&&t.str.trim()?[{text:t.str,tm:t.transform,width:t.width,name:String(page.commonObjs.get(t.fontName).name)}]:[]);
 }finally{await src.loadingTask.destroy();}
}
async function zoom(p:Page,percent:number){
 for(let i=100;i!==percent;i+=percent>100?25:-25)await button(p,percent>100?"Zoom in":"Zoom out").click();
}
for(const percent of [75,100,150,200]){
test("LaTeX heading "+percent+"%",async({page},info)=>{
 await open(page,resume);
 await expect(region(page,"Agartala")).toBeVisible();
 await zoom(page,percent);
 await expect(region(page,"Agartala")).toBeVisible();
 const source=await pixels(page);
 await region(page,"Agartala").click();
 await expect(page.getByTestId("detected-font")).toContainText("LMRoman12-Bold");
 await expect(input(page)).toHaveCSS("font-family",/ForgePDF/);
 await expect(input(page)).toHaveJSProperty("spellcheck",false);
 await expect(input(page)).toHaveCSS("padding-left","0px");
 await input(page).fill("Tripura");
 if(percent===150)await input(page).blur();else await input(page).press("Enter");
 await expect(region(page,"Tripura")).toBeVisible();
 const preview=await pixels(page);
 expect(preview.equals(source)).toBe(false);
 if(percent===100){
 await page.locator("[data-pdf-page]").screenshot({path:info.outputPath("after.png")});
 await button(page,"Undo").click();await expect(region(page,"Agartala")).toBeVisible();
 expect((await pixels(page)).equals(source)).toBe(true);
 await button(page,"Redo").click();await expect(region(page,"Tripura")).toBeVisible();
 }
 const bytes=await save(page,info);
 const before=await extracted(await readFile(resume)),after=await extracted(bytes);
 const heading=after.find(t=>t.text==="Tripura")!;
 expect(heading.name).toMatch(/LMRoman12-Bold/);
 for(const [i,v] of heading.tm.entries())expect(v).toBeCloseTo(before[0].tm[i],4);
 expect(after.some(t=>t.text==="Agartala")).toBe(false);
 expect(after.find(t=>t.text==="Java")?.tm).toEqual(before.find(t=>t.text==="Java")?.tm);
 const orig=await sharp(source).removeAlpha().raw().toBuffer({resolveWithObject:true});
 const out=await sharp(preview).removeAlpha().raw().toBuffer();
 let outside=0;
 for(let i=0;i<out.length;i++)if(out[i]!==orig.data[i]){
 const x=(Math.floor(i/3)%orig.info.width)*612/orig.info.width,y=Math.floor(i/(3*orig.info.width))*792/orig.info.height;
 if(x<105||x>191||y<117||y>146)outside++;
 }
 expect(outside).toBe(0);
 await page.reload();await open(page,bytes);
 await expect(region(page,"Tripura")).toBeVisible();await zoom(page,percent);
 await expect(region(page,"Tripura")).toBeVisible();
 expect((await pixels(page)).equals(preview)).toBe(true);
 if(percent===200){
 await change(page,"Tripura","Agartala");
 await change(page,"Software Developer","Backend Engineer");
 await change(page,"Java","TypeScript");
 await change(page,"Local work in Agartala continued last year.","Local work in Tripura continued last year.");
 const changed=await extracted(await save(page,info));
 expect(changed.find(t=>t.text==="Backend Engineer")?.name).toContain("LMRoman12-Italic");
 expect(changed.find(t=>t.text==="TypeScript")?.name).toContain("LMRoman12-Regular");
 expect(changed.find(t=>t.text==="Agartala")?.name).toContain("LMRoman12-Bold");
 expect(changed.find(t=>t.text==="2024–2026")?.tm).toEqual(before.find(t=>t.text==="2024–2026")?.tm);
 expect(changed.some(t=>t.text.includes("work in Tripura"))).toBe(true);
 }
});
}
test("Typography spacing, link and table guard",async({page},info)=>{
 const doc=await PDFDocument.create(),p=doc.addPage([560,410]);
 const font=doc.embedStandardFont(StandardFonts.TimesRomanBold);
 const pdf=await import("pdf-lib");
 p.setFont(font);
 p.pushOperators(pdf.pushGraphicsState(),pdf.setCharacterSpacing(.65),pdf.setWordSpacing(1.2),pdf.setCharacterSqueeze(95));
 p.drawText("Blue Ink",{x:48,y:326,font,size:16,color:rgb(.2,.4,.6)});
 p.pushOperators(pdf.popGraphicsState());
 p.drawText("Tripura",{x:48,y:290,font,size:16});
 p.drawText("2024",{x:454,y:290,size:16});
 p.drawText("Agartala",{x:48,y:251,font,size:17});
 p.node.addAnnot(doc.context.register(doc.context.obj({Type:"Annot",Subtype:"Link",Rect:[45,247,145,271],A:{S:"URI",URI:pdf.PDFString.of("https://example.org/")}})));
 p.drawText("Java",{x:48,y:210,size:15});
 p.drawLine({start:{x:99,y:200},end:{x:99,y:232},thickness:1});
 p.drawText("Fixed",{x:135,y:210,size:15});
 p.drawText("Angle",{x:318,y:72,size:14,rotate:degrees(35)});
 await open(page,await doc.save());
 await change(page,"Blue Ink","Deep Ink");
 await change(page,"Tripura","Agartala City");
 await change(page,"Agartala","Tripura");
 await change(page,"Angle","Tilt");
 await region(page,"Java").click();await input(page).fill("Java Extended Course");await input(page).press("Enter");
 await expect(page.getByTestId("pdf-editor").getByRole("alert")).toContainText(/free|wide/);
 await input(page).press("Escape");
 const bytes=await save(page,info);
 const result=await PDFDocument.load(bytes);
 expect(result.getPage(0).node.Annots()?.size()).toBe(1);
 const body=streams(result);
 expect(body).toMatch(/0\.65 Tc/);expect(body).toMatch(/1\.2 Tw/);expect(body).toMatch(/95 Tz/);
 const runs=await extracted(bytes);
 expect(runs.some(r=>r.text==="Deep Ink")).toBe(true);
 expect(runs.find(r=>r.text==="Tripura")?.tm.slice(4)).toEqual([48,251]);
 expect(runs.find(r=>r.text==="Tilt")?.tm[1]).toBeCloseTo(14*Math.sin(35*Math.PI/180),3);
 expect(runs.some(r=>r.text==="Fixed")).toBe(true);
});
