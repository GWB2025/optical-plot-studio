import { it, expect } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import { classic } from "../src/project";
import { buildDrawing } from "../src/generators/drawing";
import { finalPaths, pathData } from "../src/export/svg";
import { makePlan, encodeArchive, assignInk } from "../src/export/archive";

function a4() {
  const project = structuredClone(classic);
  Object.assign(project.paper, { format: "A4", width: 210, height: 297 });
  project.sphere.radius = 41 * (190 / 85);
  project.sphere.centre = { x: 105, y: 148.5 };
  return project;
}
const config = a4(),
  paths = finalPaths(config, buildDrawing(config));
const family = { mode: "family" as const, target: 250000, registration: false };
it("builds a self-contained collection whose two files restore the original geometry", () => {
  const plan = makePlan(config, paths, family);
  const bytes = encodeArchive(plan, new Uint8Array([137, 80, 78, 71]));
  const zip = unzipSync(bytes);
  const details = JSON.parse(strFromU8(zip["manifest.json"]));
  expect(details.passes.map((p: { points: number }) => p.points)).toEqual([
    216393, 216190,
  ]);
  expect(details.passes.map((p: { strokes: number }) => p.strokes)).toEqual([
    159, 109,
  ]);
  expect(details.paper).toEqual(config.paper);
  expect(JSON.parse(strFromU8(zip["project.json"]))).toEqual(config);
  expect(strFromU8(zip["Plotting-Instructions.txt"])).toMatch(/Actual size/);
  expect(zip["preview.png"].length).toBe(4);
  const lines: string[] = [];
  for (const item of plan.files) {
    const text = strFromU8(zip[item.file]);
    expect(text).toContain('viewBox="0 0 210 297"');
    expect(text).toContain(details.projectId);
    expect(text).toContain("optical-plot-project");
    expect(new TextEncoder().encode(text).length).toBe(item.bytes);
    lines.push(
      ...Array.from(text.matchAll(/<path [^>]*\bd="([^"]+)"/g), (m) => m[1]),
    );
  }
  expect(lines.sort()).toEqual(
    paths.map((line) => pathData(line.points)).sort(),
  );
  expect(plan.totals.down).toBeCloseTo(61121.355, 2);
});
it("includes marks only when requested, counting them on each pass", () => {
  const plan = makePlan(config, paths, { ...family, registration: true });
  expect(plan.files.every((f) => f.marks.length === 4)).toBe(true);
  expect(plan.totals.paths).toBe(276);
  expect(plan.files[0].points).toBeGreaterThan(216393);
  expect(plan.files[0].svg).toContain("registration");
});
it("keeps a single A6 drawing compact and importable", () => {
  const plan = makePlan(classic, finalPaths(classic, buildDrawing(classic)), {
    mode: "automatic",
    target: 200000,
    registration: false,
  });
  expect(plan.files).toHaveLength(1);
  expect(plan.files[0].points).toBe(89432);
  expect(plan.files[0].svg).not.toContain("optical-plot-pass");
});
it("matches a vertical pen with its own pass and retains the original colour for horizontal lines", () => {
  const two = structuredClone(config);
  two.grid.verticalColour = "#be4112";
  const plan = makePlan(two, assignInk(two, paths), {
    ...family,
    mode: "colour",
  });
  expect(plan.files.map((f) => f.colour).sort()).toEqual([
    "#000000",
    "#be4112",
  ]);
  expect(plan.files.find((f) => f.colour === "#be4112")?.svg).toContain(
    'stroke="#be4112"',
  );
  expect(config.grid.verticalColour).toBeUndefined();
});
it("prevents oversize sheets even if the path count would fit", () => {
  const large = structuredClone(config);
  large.paper.width = 300;
  expect(() => makePlan(large, paths, family)).toThrow(/bed|paper/i);
});
it("reports separate colour and automatic pass identities", () => {
  expect(makePlan(config, paths, family).projectId).not.toEqual(
    makePlan(config, paths, { ...family, mode: "automatic" }).projectId,
  );
});
