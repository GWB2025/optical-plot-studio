import assert from "node:assert/strict";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";

const executablePath = process.env.CHROME_PATH;
const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage({
  viewport: { width: 1440, height: 1000 },
  acceptDownloads: true,
});
page.setDefaultTimeout(12000);
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));
const dir = resolve("test-results");
await mkdir(dir, { recursive: true });
async function settle() {
  await page.evaluate(
    () =>
      new Promise((ok) =>
        requestAnimationFrame(() => requestAnimationFrame(ok)),
      ),
  );
}
async function setNumber(selector, value) {
  await page.locator(selector).fill(String(value));
  await page.locator(selector).press("Tab");
  await settle();
}
async function toggleSection(name) {
  const summary = page
    .locator("summary")
    .filter({ hasText: new RegExp("^" + name + "$") });
  if (!(await summary.evaluate((el) => el.parentElement.open)))
    await summary.click();
}
async function saveExport(selector, filename) {
  const pending = page.waitForEvent("download");
  await page.locator(selector).click();
  const download = await pending;
  await download.saveAs(resolve(dir, filename));
  return readFile(resolve(dir, filename), "utf8");
}
try {
  await page.goto(
    process.env.STUDIO_URL ||
      pathToFileURL(resolve("dist/Optical-Plot-Studio.html")).href,
  );
  await page.waitForSelector("#ink path", { state: "attached" });
  assert.ok(await page.locator("#sheet").isVisible());
  assert.equal(await page.locator("#ink path").count(), 122);
  assert.match(await page.locator("#report").textContent(), /0\.658 mm/);
  await page.screenshot({ path: resolve(dir, "desktop.png") });
  const svg = await saveExport("#export", "Classic-Sphere-A6-EF.svg");
  const json = JSON.parse(
    await saveExport("#save", "Classic-Sphere-A6-EF.json"),
  );
  assert.equal(json.sphere.radius, 41);
  const input = page.locator("#file");
  await setNumber("#sphere-strength", 0.4);
  assert.match(await page.locator("#report").textContent(), /1\.190 mm/);
  await page.locator("#undo").click();
  await settle();
  assert.equal(await page.locator("#sphere-strength").inputValue(), "0.78");
  await page.locator("#redo").click();
  await settle();
  assert.equal(await page.locator("#sphere-strength").inputValue(), "0.4");
  await page.reload();
  await page.waitForSelector("#ink path", { state: "attached" });
  assert.ok(await page.locator("#sheet").isVisible());
  assert.equal(await page.locator("#sphere-strength").inputValue(), "0.4");
  await page.locator("#reset").click();
  await toggleSection("Pen");
  await page.selectOption("#pen-profile", "F");
  await settle();
  assert.match(
    await page.locator("#report").textContent(),
    /Review before plotting/,
  );
  await page.locator("#reduce").click();
  await settle();
  assert.equal(await page.locator("#grid-spacingX").inputValue(), "1.75");
  assert.match(
    await page.locator("#report").textContent(),
    /Within analytical limits/,
  );
  await page.locator("#undo").click();
  await settle();
  await page.locator("#increase").click();
  await settle();
  assert.match(
    await page.locator("#report").textContent(),
    /Within analytical limits/,
  );
  await input.setInputFiles(resolve(dir, "Classic-Sphere-A6-EF.svg"));
  await settle();
  assert.equal(await saveExport("#export", "roundtrip.svg"), svg);
  await page.locator("#guides").click();
  await settle();
  assert.equal(await page.locator("#handle-radius").count(), 1);
  assert.ok(!svg.includes("handle-radius"));
  await page.locator("#handle-radius").scrollIntoViewIfNeeded();
  const handle = await page.locator("#handle-radius").boundingBox();
  await page.mouse.move(
    handle.x + handle.width / 2,
    handle.y + handle.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(handle.x - 34, handle.y + handle.height / 2, {
    steps: 4,
  });
  await page.mouse.up();
  await settle();
  assert.ok(Number(await page.locator("#sphere-radius").inputValue()) < 40);
  await page.locator("#reset").click();
  await page.locator("#grid-horizontalEnabled").uncheck();
  await page.locator("#grid-verticalEnabled").uncheck();
  await settle();
  assert.equal(await page.locator("#export").isDisabled(), true);
  assert.match(
    await page.locator("#report").textContent(),
    /Enable a grid family/,
  );
  await page.locator("#reset").click();
  await toggleSection("Paper");
  await page.selectOption("#paper-format", "A5");
  await settle();
  assert.equal(
    await page.locator("#sheet").getAttribute("viewBox"),
    "0 0 148 210",
  );
  for (const name of [
    "Gentle Bulge",
    "Strong Lens",
    "Concave Bowl",
    "Concentrated Lens",
    "Fine Mesh",
    "Classic Sphere",
  ]) {
    await page.selectOption("#preset", name);
    await settle();
    assert.ok((await page.locator("#ink path").count()) > 0);
  }
  // An invalid input must leave the existing drawing and settings intact.
  await input.setInputFiles({
    name: "invalid.json",
    mimeType: "application/json",
    buffer: Buffer.from("{}"),
  });
  await settle();
  assert.match(await page.locator("#notice").textContent(), /incomplete/);
  await page.locator("#reset").click();
  await settle();
  if (process.env.TA4_IMPORTER) {
    await page.addScriptTag({ path: process.env.TA4_IMPORTER });
    const result = await page.evaluate((svg) => {
      const parsed = window.SVGImport.extractPaths(svg),
        placed = window.SVGImport.placePaths(parsed, {
          mode: "actual",
          width: 105,
          height: 148,
        });
      return {
        paths: placed.length,
        points: placed.reduce((n, p) => n + p.length, 0),
        width: parsed.width,
        height: parsed.height,
        first: placed[0][0],
        last: placed.at(-1).at(-1),
        colours: [...new Set(parsed.colours)],
      };
    }, svg);
    assert.equal(result.paths, 122);
    assert.equal(result.width, 105);
    assert.equal(result.height, 148);
    assert.deepEqual(result.colours, ["#000000"]);
    console.log("T-A4 actual-size import", JSON.stringify(result));
    await writeFile(
      resolve(dir, "import-results.json"),
      JSON.stringify(result, null, 2),
    );
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await settle();
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.screenshot({ path: resolve(dir, "mobile.png") });
  assert.deepEqual(pageErrors, []);
  console.log("Browser checks passed.");
} catch (error) {
  await page.screenshot({ path: resolve(dir, "failure.png") });
  console.error("Page errors", pageErrors);
  throw error;
} finally {
  await browser.close();
}
