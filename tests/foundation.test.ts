import { describe, expect, it } from "vitest";
import { buildDrawing, previewPointLimit } from "../src/generators/drawing";
import { classic, qualities, type DrawingPath } from "../src/project";
import { checkProject, statistics } from "../src/validation/inspect";
import { importProfile } from "../src/validation/plotter";
import { finalPaths, serialise, recover } from "../src/export/svg";
import legacy from "./fixtures/Classic-Sphere-v1.json";

function fixture(format: string, spacing: number) {
  const settings = structuredClone(legacy);
  if (format === "A4") {
    Object.assign(settings.paper, { format, width: 210, height: 297 });
    Object.assign(settings.sphere, {
      centre: { x: 105, y: 148.5 },
      radius: 41 * (190 / 85),
    });
  }
  settings.grid.spacingX = settings.grid.spacingY = spacing;
  return recover(JSON.stringify(settings));
}

// Captured from the original v0.1 generator after rounding for export.
const referenceDrawings = [
  {
    format: "A6",
    pitch: 1.75,
    paths: 122,
    vertices: 5534,
    resampled: 89432,
    mm: 12620.591630260076,
    hash: "7f58a244ef7ee920f661719dd7b967204a58d7ce7461c14e4b029909f0af8d5f",
  },
  {
    format: "A4",
    pitch: 1.75,
    paths: 268,
    vertices: 26374,
    resampled: 432583,
    mm: 61121.35496530353,
    hash: "1721ee3d99b94e14cf54801a14f559b54f4e8fbb251884fdd4a697d6cac9ae8b",
  },
  {
    format: "A4",
    pitch: 3.1,
    paths: 150,
    vertices: 14910,
    resampled: 242135,
    mm: 34212.52241709547,
    hash: "229dfaa9f7d2d390326720b001b95130b6086dca60a3182aae97b4622b29e404",
  },
];
describe("project migration and reference drawings", () => {
  it("migrates v1 projects while preserving the drawing algorithm", () => {
    const v2 = fixture("A6", 1.75);
    expect(v2.schemaVersion).toBe(2);
    expect(v2.grid.geometry).toBe("rectangular");
    expect(v2).toEqual(classic);
    expect(recover(JSON.stringify(v2))).toEqual(v2);
  });
  it.each(referenceDrawings)("reproduces $format at $pitch mm", async (ref) => {
    const c = fixture(ref.format, ref.pitch);
    const lines = finalPaths(c, buildDrawing(c));
    const stats = statistics(lines);
    expect(stats.paths).toBe(ref.paths);
    expect(stats.points).toBe(ref.vertices);
    expect(stats.down).toBeCloseTo(ref.mm, 6);
    expect(importProfile(c, lines).points).toBe(ref.resampled);
    const geometry = JSON.stringify(
      lines.map((p) => [p.id, p.family, p.sourceIndex, p.points]),
    );
    const bytes = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(geometry),
    );
    expect(
      Array.from(new Uint8Array(bytes), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join(""),
    ).toBe(ref.hash);
    expect(
      lines.every((p) => p.sourceCurveId === p.family + "-" + p.sourceIndex),
    ).toBe(true);
  });
  it("rejects a future project version", () =>
    expect(() =>
      recover(JSON.stringify({ ...classic, schemaVersion: 30 })),
    ).toThrow(/version/));
  it("rejects an unknown geometry", () =>
    expect(() =>
      recover(
        JSON.stringify({
          ...classic,
          grid: { ...classic.grid, geometry: "hexagonal" },
        }),
      ),
    ).toThrow(/geometry/));
  it("validates optional secondary ink", () => {
    const c = structuredClone(classic);
    c.grid.verticalColour = "#3456ab";
    expect(checkProject(c)).toEqual([]);
    c.grid.verticalColour = "currentColor";
    expect(checkProject(c).length).toBeGreaterThan(0);
  });
  it("keeps a dense A4 drawing exportable above the display budget", () => {
    const c = fixture("A4", 0.2);
    c.sampling = { quality: "fine", ...qualities.fine };
    expect(() => buildDrawing(c, { purpose: "preview" })).toThrow(
      /preview capacity/i,
    );
    expect(
      statistics(buildDrawing(c, { purpose: "export" })).points,
    ).toBeGreaterThan(previewPointLimit);
  }, 20000);
});
describe("pass serialisation", () => {
  const stroke: DrawingPath = {
    family: "diagonal",
    sourceIndex: 0,
    id: "test",
    points: [
      { x: 12, y: 11 },
      { x: 22, y: 17 },
    ],
  };
  it("keeps every stroke in order including interleaved families and the selected colour", () => {
    const svg = serialise(classic, [
      stroke,
      {
        ...stroke,
        family: "vertical",
        colour: "#aaee22",
        points: [
          { x: 21, y: 25 },
          { x: 35, y: 25 },
        ],
      },
      {
        ...stroke,
        points: [
          { x: 19, y: 16 },
          { x: 78, y: 71 },
        ],
      },
    ]);
    expect(svg.match(/<path /g)).toHaveLength(3);
    expect(svg).toContain('stroke="#aaee22"');
    expect(svg).toMatch(/M12,11[^]*M21,25[^]*M19,16/);
    const ids = [...svg.matchAll(/<g id="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toEqual(ids.length);
  });
  it("rejects malformed path colour attributes", () => {
    expect(() =>
      serialise(classic, [{ ...stroke, colour: 'black" onclick="alert(1)' }]),
    ).toThrow(/colour/);
  });
  it("serialises pass metadata separately from the editable project", () => {
    const svg = serialise(classic, [stroke], {
      label: "One & <two>",
      sequence: 1,
    });
    expect(svg).toContain('<metadata id="optical-plot-project">');
    expect(svg).toContain(
      '<metadata id="optical-plot-pass">{"label":"One &amp; &lt;two&gt;","sequence":1}</metadata>',
    );
  });
  it("permits registration only inside the physical page", () => {
    const mark = {
      ...stroke,
      family: "registration",
      points: [
        { x: 1, y: 2 },
        { x: 4, y: 2 },
      ],
    };
    expect(serialise(classic, [stroke, mark])).toContain("M1,2 L4,2");
    expect(() => serialise(classic, [{ ...mark, family: "diagonal" }])).toThrow(
      /drawing area/,
    );
    mark.points[0].x = -1;
    expect(() => serialise(classic, [mark])).toThrow(/drawing area/);
  });
});
