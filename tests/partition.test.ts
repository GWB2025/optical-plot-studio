import { describe, expect, it } from "vitest";
import { finalPaths } from "../src/export/svg";
import { buildDrawing } from "../src/generators/drawing";
import { importProfile, pointLimit } from "../src/validation/plotter";
import { classic, type DrawingPath } from "../src/project";
import { partition, readOptions, type Options } from "../src/export/partition";

const automatic: Options = {
  mode: "automatic",
  target: 200000,
  registration: false,
};
const byFamily: Options = {
  mode: "family",
  target: pointLimit,
  registration: false,
};
const a4 = structuredClone(classic);
Object.assign(a4.paper, { format: "A4", width: 210, height: 297 });
Object.assign(a4.sphere, {
  radius: 41 * (190 / 85),
  centre: { x: 105, y: 148.5 },
});
const a4Paths = finalPaths(a4, buildDrawing(a4));
const a6Paths = finalPaths(classic, buildDrawing(classic));

function horizontal(id: string, y: number, colour?: string): DrawingPath {
  return {
    id,
    family: "horizontal",
    sourceIndex: y,
    colour,
    points: [
      { x: 10, y },
      { x: 95, y },
    ],
  };
}
function longStroke(segments: number): DrawingPath {
  return {
    ...horizontal("long", 25),
    points: Array.from({ length: segments + 1 }, (_, i) => ({
      x: i % 2 === 0 ? 10 : 95,
      y: 25 + i * 0.01,
    })),
  };
}

describe("the reference drawings", () => {
  it("retains the A6 stroke order and count in one automatic pass", () => {
    const passes = partition(classic, a6Paths, automatic);
    expect(passes).toHaveLength(1);
    expect(passes[0].paths).toEqual(a6Paths);
    expect(passes[0].points).toBe(89432);
    expect(passes[0].marks).toEqual([]);
  });
  it("keeps all full-density A4 strokes in order across three balanced passes", () => {
    const passes = partition(a4, a4Paths, automatic);
    expect(passes).toHaveLength(3);
    expect(passes.flatMap((p) => p.paths)).toEqual(a4Paths);
    const costs = passes.map((p) => p.points);
    expect(costs.reduce((a, b) => a + b, 0)).toBe(432583);
    expect(Math.max(...costs)).toBeLessThan(147000);
    expect(Math.min(...costs)).toBeGreaterThan(140000);
  });
  it("allocates horizontal and vertical A4 families in separate files", () => {
    const passes = partition(a4, a4Paths, byFamily);
    expect(passes.map((p) => p.paths.length)).toEqual([159, 109]);
    expect(passes.map((p) => p.points)).toEqual([216393, 216190]);
    expect(passes[0].label).toMatch(/horizontal/i);
    expect(passes[1].label).toMatch(/vertical/i);
    expect(passes.flatMap((p) => p.paths)).toEqual(a4Paths);
  });
  it("honours a reduced target within each family", () => {
    const passes = partition(a4, a4Paths, { ...byFamily, target: 200000 });
    expect(passes).toHaveLength(4);
    for (const pass of passes) {
      expect(pass.points).toBeLessThanOrEqual(200000);
      expect(new Set(pass.paths.map((p) => p.family)).size).toBe(1);
    }
  });
  it("keeps the 3.10 mm drawing in a single file in single mode", () => {
    const reduced = structuredClone(a4);
    reduced.grid.spacingX = reduced.grid.spacingY = 3.1;
    const paths = finalPaths(reduced, buildDrawing(reduced));
    const passes = partition(reduced, paths, { ...automatic, mode: "single" });
    expect(passes.map((p) => p.points)).toEqual([242135]);
  });
  it("directs an oversized single file to the multi-pass workflow", () => {
    expect(() =>
      partition(a4, a4Paths, { ...automatic, mode: "single" }),
    ).toThrow(/automatic/i);
  });
  it("retains an independent border family", () => {
    const config = structuredClone(classic);
    config.grid.borderEnabled = true;
    const passes = partition(
      config,
      finalPaths(config, buildDrawing(config)),
      byFamily,
    );
    expect(passes.map((p) => p.paths[0].family)).toEqual([
      "horizontal",
      "vertical",
      "border",
    ]);
  });
});

describe("colour and region grouping", () => {
  const coloured = [
    horizontal("a", 20),
    horizontal("b", 40, "#ffaa00"),
    horizontal("c", 60, "#FFAA00"),
    horizontal("d", 80, "#000000"),
  ];
  it("collects equivalent hex colours and uses the project ink by default", () => {
    const passes = partition(classic, coloured, {
      ...automatic,
      mode: "colour",
    });
    expect(passes.map((p) => p.colour)).toEqual(["#000000", "#ffaa00"]);
    expect(passes.map((p) => p.paths.map((path) => path.id))).toEqual([
      ["a", "d"],
      ["b", "c"],
    ]);
  });
  it("retains pen separation when automatically balancing", () => {
    const passes = partition(classic, coloured, automatic);
    expect(passes.map((p) => p.paths.length)).toEqual([2, 2]);
  });
  it("uses the pen of each pass for its registration marks", () => {
    const passes = partition(classic, coloured, {
      ...automatic,
      registration: true,
    });
    for (const pass of passes) {
      expect(pass.marks.every((mark) => mark.colour === pass.colour)).toBe(
        true,
      );
    }
  });
  it("reports a pen change when a single pass contains more than one ink", () => {
    expect(() =>
      partition(classic, coloured, { ...automatic, mode: "single" }),
    ).toThrow(/colour/i);
  });
  it("groups across the horizontal centre by bounds without cutting through a stroke", () => {
    const crossing = {
      ...horizontal("cross", 10),
      points: [
        { x: 45, y: 10 },
        { x: 45, y: 138 },
      ],
    };
    const paths = [horizontal("lower", 90), horizontal("upper", 20), crossing];
    const passes = partition(classic, paths, { ...automatic, mode: "region" });
    expect(passes).toHaveLength(2);
    const upper = passes.find((p) => p.paths[0].id === "upper");
    expect(upper?.paths).toEqual([paths[1]]);
    expect(passes.flatMap((p) => p.paths)).toContainEqual(crossing);
  });
});

describe("registration and subdivision", () => {
  it("repeats the same two crosses in the margins and budgets their cost", () => {
    const passes = partition(a4, a4Paths, { ...byFamily, registration: true });
    expect(passes).toHaveLength(2);
    expect(passes[0].marks).toHaveLength(4);
    expect(passes[0].marks).toEqual(passes[1].marks);
    for (const pass of passes) {
      expect(pass.points).toBe(
        importProfile(a4, [...pass.paths, ...pass.marks]).points,
      );
      expect(pass.points).toBeGreaterThan(importProfile(a4, pass.paths).points);
      for (const mark of pass.marks)
        for (const { x, y } of mark.points) {
          expect(x > 0 && x < 210 && y > 0 && y < 297).toBe(true);
          expect((x < 10 && y < 10) || (x > 200 && y > 287)).toBe(true);
        }
    }
  });
  it("repartitions if only the marks push the drawing past its target", () => {
    const exact = { ...automatic, target: 89432 };
    expect(partition(classic, a6Paths, exact)).toHaveLength(1);
    expect(
      partition(classic, a6Paths, { ...exact, registration: true }),
    ).toHaveLength(2);
  });
  it("rejects marks when the margin cannot contain them", () => {
    const config = structuredClone(classic);
    config.paper.margin = 1;
    expect(() =>
      partition(config, a6Paths, { ...automatic, registration: true }),
    ).toThrow(/margin/i);
  });
  it("splits a long path on original vertices and retains each segment exactly once", () => {
    const stroke = longStroke(220);
    stroke.closed = true;
    stroke.points.push(stroke.points[0]);
    const passes = partition(classic, [stroke], {
      ...automatic,
      target: 50000,
      registration: true,
    });
    expect(passes).toHaveLength(3);
    const fragments = passes.flatMap((p) => p.paths);
    expect(fragments.map((f) => f.id)).toEqual([
      "long::part-1",
      "long::part-2",
      "long::part-3",
    ]);
    expect(fragments.flatMap((p, i) => p.points.slice(i ? 1 : 0))).toEqual(
      stroke.points,
    );
    for (const [index, fragment] of fragments.entries()) {
      expect(fragment.sourceIndex).toBe(stroke.sourceIndex);
      expect(fragment.closed).toBe(false);
      if (index)
        expect(fragment.points[0]).toEqual(fragments[index - 1].points.at(-1));
    }
    for (const pass of passes) {
      expect(pass.points).toBe(
        importProfile(classic, [...pass.paths, ...pass.marks]).points,
      );
      expect(pass.points).toBeLessThanOrEqual(50000);
    }
  });
  it("leaves fitting strokes intact even when crossing a pass boundary would balance the load", () => {
    const paths = [
      longStroke(80),
      horizontal("normal", 80),
      { ...longStroke(25), id: "extra" },
    ];
    const passes = partition(classic, paths, { ...automatic, target: 50000 });
    expect(passes).toHaveLength(2);
    expect(passes.flatMap((p) => p.paths)).toEqual(paths);
  });
});

describe("input limits", () => {
  it.each([0, 49999, 200000.5, 250001, NaN, Infinity])(
    "rejects unsupported target %s",
    (target) => {
      expect(() =>
        partition(classic, a6Paths, { ...automatic, target }),
      ).toThrow(/target/i);
    },
  );
  it("rejects an empty drawing", () => {
    expect(() => partition(classic, [], automatic)).toThrow(/stroke/i);
  });
  it("reports an oversized sheet even if paths are to be divided", () => {
    const config = structuredClone(classic);
    config.paper.width = 400;
    expect(() => partition(config, a6Paths, automatic)).toThrow(/bed/i);
  });
});

describe("remembered plot passes", () => {
  it("round-trips a two-pass choice and its registration crosses", () => {
    const value = { ...byFamily, registration: true, target: 230000 };
    expect(readOptions(JSON.stringify(value))).toEqual(value);
    expect(
      readOptions(JSON.stringify({ sequence: 1, options: value })),
    ).toEqual(value);
    expect(readOptions(JSON.stringify(automatic))).toEqual(automatic);
  });
  it("ignores damaged or unsupported settings without losing the drawing", () => {
    for (const entry of [
      null,
      "",
      "{",
      "null",
      "[]",
      ...[
        { mode: "unknown" },
        { target: 50000.5 },
        { target: 49999 },
        { target: 250001 },
        { registration: "false" },
        { target: "250000" },
      ].map((patch) => JSON.stringify({ ...byFamily, ...patch })),
    ])
      expect(readOptions(entry)).toBeUndefined();
  });
});
