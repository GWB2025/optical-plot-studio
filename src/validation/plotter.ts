import { distance } from "../core/geometry";
import type { DrawingPath, Project } from "../project";

export const pointLimit = 250000;
export const fileLimit = 8 * 1024 * 1024;
/** SVG Plotter aa5324f, assets/svg-import.js. Identity SVG CTM has Frobenius norm sqrt(2). */
export function resampleCount(length: number) {
  return Math.max(1, Math.ceil((length * Math.SQRT2) / 0.2)) + 1;
}

export function importProfile(c: Project, paths: readonly DrawingPath[]) {
  const { width, height } = c.paper;
  const fits = width <= 210 && height <= 297;
  const rotate = !fits && width <= 297 && height <= 210;
  const errors: string[] = [];
  if (!fits && !rotate)
    errors.push(
      "The paper exceeds the 210 × 297 mm T-A4 bed in both orientations.",
    );
  let points = 0;
  for (const line of paths) {
    let length = 0;
    for (let i = 1; i < line.points.length; i++)
      length += distance(line.points[i - 1], line.points[i]);
    points += resampleCount(length);
  }
  if (points > pointLimit)
    errors.push(
      "Estimated import exceeds 250,000 points. Increase grid spacing or reduce the drawing area.",
    );
  return { points, rotate, errors };
}
