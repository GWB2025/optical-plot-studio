import { describe, expect, it } from "vitest";
import {
  clipPolyline,
  clipSegment,
  distance,
  chordError,
} from "../src/core/geometry";
import {
  transform,
  derivativeMinimum,
  criticalStrength,
  radialDerivative,
} from "../src/generators/sphere";
import { classic, paperBounds } from "../src/project";
import { buildDrawing, sampleLine } from "../src/generators/drawing";
import { analyse, checkProject, statistics } from "../src/validation/inspect";
import { serialise } from "../src/export/svg";

const project = () => structuredClone(classic);
const bounds = { minX: 0, minY: 0, maxX: 10, maxY: 10 };
const p = (x: number, y: number) => ({ x, y });
const lens = { ...classic.sphere, centre: p(0, 0), radius: 10, strength: 0.8 };
describe("millimetre geometry", () => {
  it("measures a 3–4–5 triangle", () =>
    expect(distance(p(0, 0), p(3, 4))).toBe(5));
  it("measures deviation from a finite chord", () =>
    expect(chordError(p(4, 4), p(0, 0), p(3, 0))).toBeCloseTo(Math.sqrt(17)));
  it.each([
    [
      [-5, 5],
      [15, 5],
      [
        [0, 5],
        [10, 5],
      ],
    ],
    [
      [5, -5],
      [5, 15],
      [
        [5, 0],
        [5, 10],
      ],
    ],
    [
      [-5, -5],
      [15, 15],
      [
        [0, 0],
        [10, 10],
      ],
    ],
    [
      [0, 0],
      [0, 10],
      [
        [0, 0],
        [0, 10],
      ],
    ],
    [[-5, 11], [15, 11], null],
    [[-1, 1], [1, -1], null],
  ] as const)("clips %j to %j", (a, b, result) => {
    const points = clipSegment(p(a[0], a[1]), p(b[0], b[1]), bounds);
    expect(points).toEqual(result && result.map(([x, y]) => p(x, y)));
  });
  it("splits an excursion into separately drawn paths", () => {
    expect(
      clipPolyline([p(2, 2), p(12, 2), p(12, 8), p(2, 8)], bounds),
    ).toEqual([
      [p(2, 2), p(10, 2)],
      [p(10, 8), p(2, 8)],
    ]);
  });
});
describe("radial map", () => {
  it.each([
    [0, 0, 0, 0],
    [3, 4, 4.35, 5.8],
    [5, 0, 7.25, 0],
    [-5, 0, -7.25, 0],
    [10, 0, 10, 0],
    [12, 0, 12, 0],
  ])("maps (%s,%s)", (x, y, a, b) => {
    const result = transform(p(x, y), lens);
    expect(result.x).toBeCloseTo(a, 10);
    expect(result.y).toBeCloseTo(b, 10);
  });
  it("compresses the centre of a concave bowl", () =>
    expect(transform(p(5, 0), { ...lens, strength: -0.8 }).x).toBeCloseTo(
      2.75,
    ));
  it.each([
    [0, 2, 1],
    [0.78, 2, 0.376],
    [1.25, 2, 0],
    [1.5, 2, -0.2],
    [-0.6, 2, 0.4],
  ])("minimum for A=%s, p=%s", (a, e, want) =>
    expect(derivativeMinimum(a, e)).toBeCloseTo(want, 10),
  );
  it("calculates the folding boundary", () =>
    expect(criticalStrength(2)).toBeCloseTo(1.25));
  it.each([1.1, 1.7, 2, 4, 10])(
    "matches a numerical sweep for exponent %s",
    (exponent) => {
      let min = 1;
      for (let i = 0; i <= 20000; i++)
        min = Math.min(min, radialDerivative(i / 20000, 0.78, exponent));
      expect(derivativeMinimum(0.78, exponent)).toBeCloseTo(min, 6);
    },
  );
});
describe("grid and adaptive sampling", () => {
  it("retains each source identity and produces deterministic geometry", () => {
    const drawing = buildDrawing(project());
    expect(drawing.filter((line) => line.family === "horizontal")).toHaveLength(
      73,
    );
    expect(drawing.filter((line) => line.family === "vertical")).toHaveLength(
      49,
    );
    expect(new Set(drawing.map((line) => line.id)).size).toBe(122);
    expect(buildDrawing(project())).toEqual(drawing);
  });
  it("keeps an undistorted grid compact and matches its analytical length", () => {
    const config = project();
    config.sphere.strength = 0;
    const s = statistics(buildDrawing(config));
    expect(s.points).toBe(244);
    expect(s.down).toBeCloseTo(12477, 9);
    expect(s.lifts).toBe(121);
  });
  it("uses two points outside the radius", () =>
    expect(
      sampleLine(p(-20, 12), p(20, 12), lens, classic.sampling),
    ).toHaveLength(2));
  it("independently checks 501 positions on a curve crossing the lens", () => {
    const vertices = sampleLine(p(-30, 3), p(17, 3), lens, classic.sampling);
    for (let i = 0; i <= 500; i++) {
      const mapped = transform(p(-30 + (47 * i) / 500, 3), lens);
      const error = Math.min(
        ...vertices.slice(1).map((v, j) => chordError(mapped, vertices[j], v)),
      );
      expect(error).toBeLessThanOrEqual(classic.sampling.tolerance);
    }
  });
  it("reports exhausted recursion", () =>
    expect(() =>
      sampleLine(p(-12, 3), p(12, 3), lens, {
        ...classic.sampling,
        maximumDepth: 0,
      }),
    ).toThrow(/sampling/i));
  it.each([0, 15, 45, 90, -51])(
    "clips a rotated, offset partial sphere at %s degrees",
    (angle) => {
      const c = project();
      c.grid.rotationDegrees = angle;
      c.grid.offsetX = 2;
      c.sphere.centre.x = 5;
      c.sphere.allowPartialSphere = true;
      const box = paperBounds(c.paper),
        lines = buildDrawing(c);
      expect(lines.length).toBeGreaterThan(50);
      for (const { points } of lines)
        for (const v of points) {
          expect(
            v.x >= box.minX - 1e-8 &&
              v.x <= box.maxX + 1e-8 &&
              v.y >= box.minY - 1e-8 &&
              v.y <= box.maxY + 1e-8,
          ).toBe(true);
        }
    },
  );
});
describe("plotter analysis and export", () => {
  it("calculates EF reserve and strength recommendation", () => {
    const a = analyse(project());
    expect(a.spacing).toBeCloseTo(0.658, 8);
    expect(a.recommended).toBeCloseTo(0.54);
    expect(a.reserve).toBeCloseTo(21.85185, 4);
    expect(a.maxStrength).toBeCloseTo(0.8642857);
    expect(a.warnings).toEqual([]);
  });
  it("warns when the Fine nib is selected", () => {
    const c = project();
    c.pen.width = 0.46;
    expect(analyse(c).warnings.length).toBeGreaterThan(0);
  });
  it("uses spacing perpendicular to the sole enabled family", () => {
    const c = project();
    c.grid.verticalEnabled = false;
    c.grid.spacingX = 0.2;
    expect(analyse(c).spacing).toBeCloseTo(0.658);
  });
  it("withholds spacing predictions for artistic folding", () => {
    const c = project();
    c.sphere.strength = 1.5;
    c.sphere.preventFolding = false;
    expect(analyse(c).spacing).toBeNull();
  });
  it.each([
    "radius",
    "spacing",
    "margin",
    "nan",
    "empty",
    "fold",
    "quality",
    "version",
    "colour",
  ])("rejects invalid %s", (kind) => {
    const c = project();
    if (kind === "radius") c.sphere.radius = 0;
    if (kind === "spacing") c.grid.spacingX = 0;
    if (kind === "margin") c.paper.height = 19;
    if (kind === "nan") c.sphere.strength = NaN;
    if (kind === "empty")
      c.grid.horizontalEnabled = c.grid.verticalEnabled = false;
    if (kind === "fold") c.sphere.strength = 1.25;
    if (kind === "quality") c.sampling.tolerance = 0;
    if (kind === "version") Object.assign(c, { schemaVersion: 3 });
    if (kind === "colour") c.pen.colour = "invalid";
    expect(checkProject(c).length).toBeGreaterThan(0);
  });
  it("produces isolated physical paths, escaped metadata and reproducible bytes", () => {
    const c = project();
    c.name = "Trial <A> & B";
    const lines = buildDrawing(c);
    const svg = serialise(c, lines);
    expect(svg).toContain('width="105mm" height="148mm" viewBox="0 0 105 148"');
    expect(svg.match(/<path /g)).toHaveLength(122);
    expect(svg).toContain("&amp;");
    expect(svg).toBe(serialise(c, buildDrawing(c)));
    expect(svg).not.toMatch(/<image|<script|<circle/);
  });
});
