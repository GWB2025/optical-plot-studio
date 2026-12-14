import { expect, it } from "vitest";
import { importProfile } from "../src/validation/plotter";
import { classic } from "../src/project";
const line = {
  family: "horizontal" as const,
  sourceIndex: 0,
  id: "line",
  points: [
    { x: 10, y: 10 },
    { x: 110, y: 10 },
  ],
};
it("estimates resampled points from the importer transform and 0.2 step", () => {
  expect(importProfile(classic, [line]).points).toBe(
    Math.ceil((100 * Math.SQRT2) / 0.2) + 1,
  );
});
it("blocks a drawing beyond the importer capacity", () => {
  expect(
    importProfile(classic, Array(400).fill(line)).errors.length,
  ).toBeGreaterThan(0);
});
it("accepts A4 landscape with a quarter-turn instruction", () => {
  const config = structuredClone(classic);
  Object.assign(config.paper, {
    width: 297,
    height: 210,
    orientation: "landscape",
  });
  const result = importProfile(config, [line]);
  expect(result.errors).toEqual([]);
  expect(result.rotate).toBe(true);
});
