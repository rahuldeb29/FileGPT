/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require("playwright"),
  sharp = require("sharp"),
  assert = require("node:assert/strict");
(async () => {
  const b = await chromium.launch();
  try {
    const p = await b.newPage();
    p.on("pageerror", (e) => console.error(e.message.slice(0, 120)));
    let loads = 0;
    p.on("request", (r) => {
      if (r.url().endsWith("/models/u2netp")) loads++;
    });
    await p.goto(
      (process.env.FILEFORGE_URL ?? "http://localhost:3000") +
        "/tools/remove-background",
    );
    const t = (id) => p.getByTestId(id);
    const svg = require("fs")
      .readFileSync("scripts/test-background.ts", "utf8")
      .match(/<svg.*<\/svg>/)[0];
    for (const kind of ["jpeg", "png", "webp"]) {
      await t("file-input").setInputFiles({
        name: "sample." + kind,
        mimeType: "image/" + kind,
        buffer: await sharp(Buffer.from(svg)).toFormat(kind).toBuffer(),
      });
      await p.getByAltText("Original image").waitFor();
      if (kind === "jpeg") {
        await p.route("**/models/u2netp", (r) => r.abort(), { times: 1 });
        await t("run").click();
        await t("job-error").waitFor();
        await p.getByAltText("Original image").waitFor();
      }
      await t("run").click();
      await p
        .getByAltText("Cutout", { exact: true })
        .waitFor({ timeout: 90000 });
      const [d] = await Promise.all([
        p.waitForEvent("download"),
        t("download").click(),
      ]);
      const { data, info } = await sharp(await d.path())
        .raw()
        .toBuffer({ resolveWithObject: true });
      assert.equal(info.channels, 4);
      assert.equal(info.width, 600);
      assert.equal(info.height, 500);
      assert(data[3] < 30 && data[(250 * 600 + 300) * 4 + 3] > 220);
      console.log(kind, "passed", loads);
      if (kind === "jpeg") {
        await t("doc-workbench").screenshot({
          path: ".model-cache/desktop.png",
        });
        await p.setViewportSize({ width: 390, height: 844 });
        await t("doc-workbench").screenshot({
          path: ".model-cache/mobile.png",
        });
      }
      await t("result-adjust").click();
      await p
        .getByRole("button", { name: "Start over", exact: true })
        .first()
        .click();
    }
    assert.equal(loads, 2);
  } finally {
    await b.close();
  }
})();
