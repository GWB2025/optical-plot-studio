import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";

const output = resolve("test-results");
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  headless: true,
});
const page = await browser.newPage({
  acceptDownloads: true,
  viewport: { width: 1440, height: 1080 },
});
const failures = [];
const report = {};
page.setDefaultTimeout(15000);
page.on("pageerror", (error) => failures.push(error.message));

// Compare all the plotted coordinates including multiplicity, independently of
// pass order. Compact digests keep a failed test from dumping 26,374 vertices.
function fingerprint(paths) {
  return createHash("sha256")
    .update(JSON.stringify([...paths].sort()))
    .digest("hex");
}
async function drawing() {
  return page
    .locator("#ink path")
    .evaluateAll((paths) => paths.map((p) => p.getAttribute("d")));
}
async function selectMode(mode) {
  await page.selectOption("#export-mode", mode);
  await page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
}
async function expectPasses(count) {
  await page.waitForFunction(
    (n) =>
      document.querySelectorAll("#pass-list [data-pass]").length === n &&
      !document.querySelector("#export").disabled,
    count,
  );
}
async function download(name) {
  const [file] = await Promise.all([
    page.waitForEvent("download", { timeout: 30000 }),
    page.click("#export"),
  ]);
  assert.equal(extname(file.suggestedFilename()).toLowerCase(), extname(name));
  const path = resolve(output, name);
  await file.saveAs(path);
  return path;
}

async function inspectPass(svg, expectedMarks) {
  return page.evaluate(
    ({ svg, expectedMarks }) => {
      const document = new DOMParser().parseFromString(svg, "image/svg+xml");
      const root = document.documentElement;
      if (
        root.localName !== "svg" ||
        document.querySelector("parsererror") ||
        root.getAttribute("viewBox") !== "0 0 210 297" ||
        root.getAttribute("width") !== "210mm" ||
        root.getAttribute("height") !== "297mm"
      )
        throw Error("Missing or inconsistent A4 print coordinates");
      const marks = [],
        paths = [],
        colours = new Set();
      for (const node of document.querySelectorAll("path")) {
        const d = node.getAttribute("d");
        if (node.closest("#registration")) marks.push(d);
        else {
          paths.push(d);
          colours.add(
            node.closest("[stroke]")?.getAttribute("stroke")?.toLowerCase(),
          );
        }
      }
      if (marks.length !== expectedMarks)
        throw Error(
          "Unexpected number of registration strokes: " + marks.length,
        );
      if (colours.size !== 1)
        throw Error("Multiple pen colours share a plotting pass");
      const [colour] = colours;
      if (!window.SVGImport) return { paths, marks, colour };
      const parsed = window.SVGImport.extractPaths(svg);
      if (parsed.colours.some((value) => value !== colour))
        throw Error("Incorrect pen colour after import");
      const placed = window.SVGImport.placePaths(parsed, {
        mode: "actual",
        width: 210,
        height: 297,
      });
      if (placed.length !== paths.length + marks.length)
        throw Error("Importer lost or joined paths");
      if (
        placed.some((line) =>
          line.some(
            ([x, y]) =>
              !Number.isFinite(x + y) || x < 0 || y < 0 || x > 210 || y > 297,
          ),
        )
      )
        throw Error("Imported point falls outside the A4 bed");
      const points = placed.reduce((sum, line) => sum + line.length, 0);
      return { paths, marks, points, colour };
    },
    { svg, expectedMarks },
  );
}

async function verifyArchive(
  name,
  reference,
  count,
  limit,
  registered = false,
) {
  await expectPasses(count);
  const archive = await download(name);
  // Read the ZIP with an independent implementation of the file format.
  const files = execFileSync("unzip", ["-Z", "-1", archive], {
    encoding: "utf8",
  })
    .trim()
    .split(/\r?\n/);
  const read = (entry) =>
    execFileSync("unzip", ["-p", archive, entry], {
      maxBuffer: 8 * 1024 * 1024,
    });
  const manifest = JSON.parse(read("manifest.json"));
  const project = JSON.parse(read("project.json"));
  assert.equal(project.paper.format, "A4");
  assert.equal(project.paper.orientation, "portrait");
  assert.equal(project.grid.spacingX, 1.75);
  assert.equal(project.grid.spacingY, 1.75);
  assert.equal(project.pen.width, 0.36);
  assert.equal(manifest.passes.length, count);
  assert.equal(new Set(files).size, files.length);
  assert.deepEqual(
    files.filter((f) => f.endsWith(".svg")).sort(),
    manifest.passes.map((p) => p.file).sort(),
  );
  assert.equal(
    read("preview.png").subarray(0, 8).toString("hex"),
    "89504e470d0a1a0a",
  );
  assert.match(read("Plotting-Instructions.txt").toString(), /actual size/i);
  const combined = [],
    summary = [];
  let priorMarks, firstPass;
  for (const pass of manifest.passes) {
    const buffer = read(pass.file);
    firstPass ??= { name: pass.file, mimeType: "image/svg+xml", buffer };
    assert.ok(buffer.length > 0 && buffer.length <= 8 * 1024 * 1024);
    assert.ok(
      Number.isInteger(pass.points) && pass.points > 0 && pass.points <= limit,
    );
    const { paths, marks, points, colour } = await inspectPass(
      buffer.toString("utf8"),
      registered ? 4 : 0,
    );
    assert.ok(paths.length > 0);
    if (priorMarks) assert.deepEqual(marks, priorMarks);
    priorMarks = marks;
    if (process.env.TA4_IMPORTER) {
      assert.ok(
        points > 0 && points <= limit,
        "T-A4 resampling exceeded the selected limit",
      );
      // getTotalLength() uses browser-specific float arithmetic.
      assert.ok(
        Math.abs(pass.points - points) <= 2,
        "Manifest and actual importer disagree",
      );
    }
    combined.push(...paths);
    summary.push({
      file: pass.file,
      colour,
      paths: paths.length,
      marks: marks.length,
      estimate: pass.points,
      imported: points,
    });
  }
  assert.equal(combined.length, 268);
  assert.equal(
    fingerprint(combined),
    fingerprint(reference),
    "Passes must reconstruct the complete preview",
  );
  console.log(name, summary);
  report[name] = summary;
  return firstPass;
}

try {
  await page.goto(
    process.env.STUDIO_URL ||
      pathToFileURL(resolve("dist/Optical-Plot-Studio.html")).href,
  );
  await page.waitForSelector("#ink path", { state: "attached" });
  if (process.env.TA4_IMPORTER)
    await page.addScriptTag({ path: process.env.TA4_IMPORTER });
  const a6Geometry = fingerprint(await drawing());
  assert.equal(await page.inputValue("#export-mode"), "automatic");
  assert.equal(await page.inputValue("#export-target"), "200000");
  await download("A6-Single.svg");
  const paper = page.locator("summary").filter({ hasText: /^Paper$/ });
  if (!(await paper.evaluate((el) => el.parentElement.open)))
    await paper.click();
  await page.selectOption("#paper-format", "A4");
  await expectPasses(3);
  const reference = await drawing();
  assert.equal(reference.length, 268);
  await verifyArchive("A4-Automatic.zip", reference, 3, 200000);
  await selectMode("single");
  assert.ok(await page.isDisabled("#export"));
  await selectMode("family");
  assert.equal(await page.inputValue("#export-target"), "250000");
  const pass = await verifyArchive("A4-Family.zip", reference, 2, 250000);
  const exportButton = page.locator("#export");
  await exportButton.hover();
  const contrast = await exportButton.evaluate((button) => {
    const style = getComputedStyle(button);
    function luminance(rgb) {
      const [r, g, b] = rgb.match(/\d+/g).map((channel) => {
        const value = Number(channel) / 255;
        return value <= 0.04045
          ? value / 12.92
          : ((value + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
    const fg = luminance(style.color),
      bg = luminance(style.backgroundColor);
    return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
  });
  assert.ok(contrast >= 4.5, "Export label must stay legible on hover");
  assert.deepEqual(
    report["A4-Family.zip"].map((p) => p.paths).sort((a, b) => a - b),
    [109, 159],
  );
  await page.screenshot({
    path: resolve(output, "A4-family.png"),
    fullPage: true,
  });
  await page.check("#registration");
  await verifyArchive("A4-Registration.zip", reference, 2, 250000, true);
  await page.uncheck("#registration");
  await selectMode("region");
  assert.ok(await page.isEnabled("#export"));
  assert.ok((await page.locator("#pass-list [data-pass]").count()) >= 2);
  await selectMode("colour");
  await page.check("#two-inks");
  assert.equal(await page.inputValue("#vertical-colour"), "#a74127");
  await page.fill("#export-target", "250000");
  await page.press("#export-target", "Tab");
  await verifyArchive("A4-Colour.zip", reference, 2, 250000);
  const byColour = Object.fromEntries(
    report["A4-Colour.zip"].map((p) => [p.colour, p.paths]),
  );
  assert.deepEqual(byColour, { "#000000": 159, "#a74127": 109 });
  // A single pass must recover the whole project, even when the editor
  // currently holds a different sheet size.
  const legacy = await readFile(
    "tests/fixtures/Classic-Sphere-v1.json",
    "utf8",
  );
  const legacySvg =
    '<svg xmlns="http://www.w3.org/2000/svg"><metadata id="optical-plot-project">' +
    legacy +
    "</metadata></svg>";
  await page.setInputFiles("#file", {
    name: "legacy.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from(legacySvg),
  });
  await page.waitForFunction(
    () => document.querySelectorAll("#ink path").length === 122,
  );
  assert.equal(
    fingerprint(await drawing()),
    a6Geometry,
    "v1 SVG recovery changed A6 geometry",
  );
  assert.equal(await page.inputValue("#paper-format"), "A6");
  await page.setInputFiles("#file", pass);
  await page.waitForFunction(
    () => document.querySelectorAll("#ink path").length === 268,
  );
  assert.equal(fingerprint(await drawing()), fingerprint(reference));
  await page.click("#reset");
  await page.click("#a4-sphere");
  await expectPasses(2);
  assert.equal(await page.inputValue("#export-mode"), "family");
  await page.waitForFunction(
    () => document.querySelectorAll("#ink path").length === 268,
  );
  assert.equal(fingerprint(await drawing()), fingerprint(reference));
  await page.check("#registration");
  await page.fill("#export-target", "230000");
  await page.press("#export-target", "Tab");
  await expectPasses(2);
  await page.reload();
  await expectPasses(2);
  assert.equal(await page.inputValue("#export-mode"), "family");
  assert.equal(await page.inputValue("#export-target"), "230000");
  assert.equal(await page.isChecked("#registration"), true);
  assert.equal(await page.locator("#ink path").count(), 272);
  await page.click("#a4-sphere");
  await page.reload();
  await expectPasses(2);
  assert.equal(await page.isChecked("#registration"), false);
  assert.equal(await page.inputValue("#export-target"), "250000");
  assert.equal(fingerprint(await drawing()), fingerprint(reference));
  assert.deepEqual(failures, []);
  await writeFile(
    resolve(output, "A4-import-report.json"),
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log("Multi-pass export checks passed.");
} catch (error) {
  await page.screenshot({
    path: resolve(output, "multipass-failure.png"),
    fullPage: true,
  });
  console.error("Browser errors", failures);
  console.error(
    "Export state",
    await page.locator("#pass-list").allTextContents(),
  );
  throw error;
} finally {
  await browser.close();
}
