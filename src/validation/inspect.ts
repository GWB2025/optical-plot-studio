import {
  classic,
  isPenColour,
  nibs,
  paperSizes,
  qualities,
  type DrawingPath,
  type Project,
} from "../project";
import { distance } from "../core/geometry";
import { criticalStrength, derivativeMinimum } from "../generators/sphere";

function matchesShape(sample: unknown, value: unknown): boolean {
  if (typeof sample === "number")
    return typeof value === "number" && Number.isFinite(value);
  if (typeof sample !== "object" || sample === null)
    return typeof value === typeof sample;
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return Object.entries(sample).every(
    ([key, s]) =>
      Object.hasOwn(value, key) &&
      matchesShape(s, (value as Record<string, unknown>)[key]),
  );
}
export function checkProject(value: unknown): string[] {
  if (!matchesShape(classic, value))
    return ["Project settings are incomplete or contain a non-finite value."];
  const c = value as Project,
    { paper, grid, sphere, pen, sampling } = c;
  const errors: string[] = [];
  const range = (v: number, a: number, b: number) => v >= a && v <= b;
  if (
    c.schemaVersion !== classic.schemaVersion ||
    c.algorithmVersion !== 1 ||
    c.design !== "invisible-sphere"
  )
    errors.push("Unsupported project version or design.");
  if (grid.geometry !== "rectangular")
    errors.push("Unsupported grid geometry.");
  if (grid.verticalColour !== undefined && !isPenColour(grid.verticalColour))
    errors.push("Choose a valid vertical stroke colour.");
  if (
    !(Object.hasOwn(paperSizes, paper.format) || paper.format === "Custom") ||
    !["portrait", "landscape"].includes(paper.orientation) ||
    !range(paper.width, 20, 420) ||
    !range(paper.height, 20, 420) ||
    !range(paper.margin, 0, 30) ||
    2 * paper.margin >= Math.min(paper.width, paper.height)
  )
    errors.push("Choose a paper size with space inside the margins.");
  if (
    !range(grid.spacingX, 0.2, 10) ||
    !range(grid.spacingY, 0.2, 10) ||
    !range(grid.rotationDegrees, -90, 90) ||
    !range(grid.offsetX, -5, 5) ||
    !range(grid.offsetY, -5, 5)
  )
    errors.push(
      "Grid spacing, angle or offset is outside the controls’ range.",
    );
  if (!grid.horizontalEnabled && !grid.verticalEnabled && !grid.borderEnabled)
    errors.push("Enable a grid family or the border.");
  if (
    !range(sphere.radius, 5, 150) ||
    !range(sphere.strength, -0.95, 2) ||
    !range(sphere.exponent, 1.1, 10) ||
    !range(sphere.centre.x, 0, paper.width) ||
    !range(sphere.centre.y, 0, paper.height)
  )
    errors.push("Check the sphere radius, strength, exponent and centre.");
  const reach =
    Math.min(
      sphere.centre.x,
      paper.width - sphere.centre.x,
      sphere.centre.y,
      paper.height - sphere.centre.y,
    ) - paper.margin;
  if (!sphere.allowPartialSphere && reach + 1e-8 < sphere.radius)
    errors.push("Fit the sphere inside the margins or enable Partial sphere.");
  if (
    sphere.preventFolding &&
    derivativeMinimum(sphere.strength, sphere.exponent) <= 1e-10
  )
    errors.push("Reduce strength to keep the grid from folding.");
  if (
    !range(pen.width, 0.05, 2) ||
    !range(pen.inkSpread, 0, 0.3) ||
    !range(pen.spacingMultiplier, 1, 3) ||
    !(Object.hasOwn(nibs, pen.profile) || pen.profile === "Custom") ||
    !isPenColour(pen.colour)
  )
    errors.push("Choose a valid pen width, colour and spacing factor.");
  if (
    !Object.hasOwn(qualities, sampling.quality) ||
    !range(sampling.tolerance, 0.01, 0.05) ||
    !range(sampling.maximumSegmentLength, 1, 4) ||
    !Number.isInteger(sampling.maximumDepth) ||
    !range(sampling.maximumDepth, 1, 24)
  )
    errors.push("Choose a supported sampling quality.");
  return errors;
}

export function analyse(c: Project) {
  const { pen, grid, sphere } = c,
    derivative = derivativeMinimum(sphere.strength, sphere.exponent);
  const effective = pen.width + 2 * pen.inkSpread,
    recommended = effective * pen.spacingMultiplier;
  const intervals: number[] = [];
  if (grid.horizontalEnabled) intervals.push(grid.spacingY);
  if (grid.verticalEnabled) intervals.push(grid.spacingX);
  const pitch = Math.min(...intervals);
  const spacing =
    derivative > 1e-10 && intervals.length ? pitch * derivative : null;
  const reserve = spacing === null ? null : 100 * (spacing / recommended - 1);
  const maxStrength =
    intervals.length && pitch >= recommended
      ? criticalStrength(sphere.exponent) * (1 - recommended / pitch)
      : null;
  const warnings: string[] = [];
  if (derivative <= 1e-10)
    warnings.push(
      "Grid folds or becomes singular. Closely overlapping strokes are possible.",
    );
  else if (derivative < 0.1)
    warnings.push("Severe radial compression around the lens.");
  if (reserve !== null && reserve < 0)
    warnings.push("Predicted separation is below the pen recommendation.");
  return {
    derivative,
    spacing,
    reserve,
    effective,
    recommended,
    maxStrength,
    warnings,
  };
}
export function statistics(paths: readonly DrawingPath[]) {
  let down = 0,
    up = 0,
    points = 0;
  for (const [i, line] of paths.entries()) {
    points += line.points.length;
    if (i) up += distance(paths[i - 1].points.at(-1)!, line.points[0]);
    for (let j = 1; j < line.points.length; j++)
      down += distance(line.points[j - 1], line.points[j]);
  }
  return {
    down,
    up,
    points,
    paths: paths.length,
    lifts: Math.max(0, paths.length - 1),
    segments: points - paths.length,
  };
}
