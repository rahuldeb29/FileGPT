import { test, expect } from "@playwright/test";
import sharp from "sharp";
import { hash } from "../../src/worker/rust-mask.json";

test("cancel a pending cutout, then retry the same attachment in a new worker",async ({page})=>{
  test.setTimeout(180000);
  await page.addInitScript(()=>{
    localStorage.setItem("forge.mode","Instant");
    sessionStorage.setItem("filegpt.maskTrial","rust");
  });
  const model = "/models/u2netp";
  let resume!:()=>void;
  const hold = new Promise<void>(resolve => {resume=resolve;});
  await page.route("**"+model, async route=>{
    await hold;
    await route.abort().catch(()=>{});
  },{times:1});
  await page.goto("/");
  await page.waitForSelector("html[data-drop-ready]",{state:"attached"});
  const buffer = await sharp(Buffer.from(
    '<svg width="600" height="500" xmlns="http://www.w3.org/2000/svg"><rect width="600" height="500" fill="#eee"/><rect x="190" y="135" width="210" height="275" fill="#183765" rx="48"/><rect x="235" y="55" width="120" height="100" fill="#292829" rx="16"/><circle cx="295" cy="278" r="60" fill="#ff642f"/></svg>'
  )).png().toBuffer();
  await page.getByTestId("file-input").setInputFiles({name:"retry.png",mimeType:"image/png",buffer});
  await expect(page.getByTestId("file-dims")).toHaveText("600×500");
  const run=async()=>{
    await page.getByTestId("command").fill("Remove the background from this image");
    await page.getByTestId("command").press("Enter");
  };
  const loading=page.waitForRequest(r=>r.url().endsWith(model));
  try {
    await run();
    await loading;
    const worker=page.workers().find(w=>w.url().includes("cutout.worker.js"))!;
    const stopped=worker.waitForEvent("close");
    await page.getByRole("button",{name:"Stop processing"}).click();
    await stopped;
    await expect(page.getByTestId("assistant-download")).toHaveCount(0);
  } finally {
    resume();
  }
  await run();
  await expect(page.getByTestId("job")).toHaveAttribute("data-phase","completed",{timeout:90000});
  const [file]=await Promise.all([page.waitForEvent("download"),page.getByTestId("assistant-download").click()]);
  const pixels=await sharp(await file.path()).raw().toBuffer();
  expect(pixels[3]).toBeLessThan(30);
  expect(pixels[(250*600+300)*4+3]).toBeGreaterThan(220);
});

test("local ONNX exports the same transparent subject with Rust and JS pixels", async ({ page }) => {
  test.setTimeout(180_000);
  const svg = '<svg width="600" height="500" xmlns="http://www.w3.org/2000/svg"><rect width="600" height="500" fill="#eee"/><rect x="190" y="135" width="210" height="275" fill="#183765" rx="48"/><rect x="235" y="55" width="120" height="100" fill="#292829" rx="16"/><circle cx="295" cy="278" r="60" fill="#ff642f"/></svg>';
  const path = "/rust/mask-" + hash + ".wasm";
  let requests = 0;
  let cache = "";
  page.on("response", r => {
    if (r.url().endsWith(path)) cache = r.headers()["cache-control"];
  });
  page.on("request", (r) => { if (r.url().endsWith(path)) requests++; });
  await page.addInitScript(() => {
    localStorage.setItem("forge.mode", "Instant");
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
      this.addEventListener("message", ({ data }) => {
        if (data?.outputs && typeof data.rustMask === "boolean") {
          Reflect.set(window, "rustMask", data.rustMask);
          Reflect.set(window, "cutoutTimings", data.timings);
        }
      });
      return Reflect.apply(post, this, args);
    };
  });
  await page.goto("/");
  await page.waitForSelector("html[data-drop-ready]", {state:"attached"});
  const buffer = await sharp(Buffer.from(svg)).png().toBuffer();
  await page.getByTestId("file-input").setInputFiles({name:"bottle.png",mimeType:"image/png",buffer});
  await expect(page.getByTestId("file-dims")).toHaveText("600×500");
  expect(requests).toBe(0);
  let reference: Buffer | undefined;
  for (const trial of ["baseline", "rust", "rust"]) {
    if (reference) {
      await page.getByRole("button",{name:"Undo result", exact:true}).click();
      await expect(page.getByTestId("assistant-download")).toHaveCount(0);
    }
    await page.evaluate((value) => {
      Reflect.deleteProperty(window, "rustMask");
      sessionStorage.setItem("filegpt.maskTrial", value);
    }, trial);
    const command = page.getByTestId("command");
    await command.fill("Remove the background from this image");
    await command.press("Enter");
    await expect(page.getByTestId("job")).toHaveAttribute("data-phase","completed",{timeout:90000});
    expect(await page.evaluate(() => Reflect.get(window,"rustMask"))).toBe(trial === "rust");
    const timings = await page.evaluate(() => Reflect.get(window, "cutoutTimings"));
    expect(timings.inferenceMs).toBeGreaterThan(0);
    for (const key of ["decodeMs", "preprocessMs", "postprocessMs", "encodeMs", "validateMs"])
      expect(timings[key]).toBeGreaterThanOrEqual(0);
    console.log(trial, timings);
    const [download] = await Promise.all([page.waitForEvent("download"),page.getByTestId("assistant-download").click()]);
    const image = sharp(await download.path());
    expect(await image.metadata()).toMatchObject({width:600,height:500,format:"png",channels:4});
    const pixels = await image.raw().toBuffer();
    expect(pixels[3]).toBeLessThan(30);
    expect(pixels[(250*600+300)*4+3]).toBeGreaterThan(220);
    if (reference) expect(reference.equals(pixels)).toBe(true);
    reference = pixels;
    expect(requests).toBe(trial === "rust" ? 1 : 0);
    if (trial === "rust") expect(cache).toContain("immutable");
  }
  // Use the assistant's normal export path to check that alpha survives the
  // real WebP encoder. The lossy RGB channels need not match the PNG.
  const command = page.getByTestId("command");
  await page.getByRole("button",{name:"Undo result", exact:true}).click();
  await expect(page.getByTestId("assistant-download")).toHaveCount(0);
  await command.fill("Remove the background from this image then export as WebP");
  await command.press("Enter");
  const job = page.getByTestId("job").last();
  await expect(job).toHaveAttribute("data-phase", "completed");
  const [webp] = await Promise.all([
    page.waitForEvent("download"),
    job.getByTestId("assistant-download").click(),
  ]);
  const output = sharp(await webp.path());
  expect(await output.metadata()).toMatchObject({width:600,height:500,format:"webp",channels:4});
  const alpha = await output.extractChannel("alpha").raw().toBuffer();
  expect(alpha.equals(reference!.filter((_, i) => i % 4 === 3))).toBe(true);
});
