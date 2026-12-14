import {
  paperBounds,
  type Bounds,
  type DrawingPath,
  type Point,
  type Project,
} from "../project";
import { chordError, clipPolyline, distance, lerp } from "../core/geometry";
import { sphericalDistortion, type Distortion } from "./sphere";
import { corners, grids } from "./grid";

export const previewPointLimit = 350_000;
export const exportPointLimit = 1_500_000;

export function sampleLine(
  a: Point,
  b: Point,
  sphere: Project["sphere"],
  quality: Project["sampling"],
): Point[] {
  return sampleDistortion(a, b, sphericalDistortion(sphere), quality);
}

function sampleDistortion(
  a: Point,
  b: Point,
  distortion: Distortion,
  quality: Project["sampling"],
): Point[] {
  const result = [distortion.map(a)];
  function refine(
    start: Point,
    end: Point,
    left: Point,
    right: Point,
    depth: number,
  ) {
    const midpoint = lerp(start, end, 0.5),
      mappedMid = distortion.map(midpoint);
    // Extra interleaved probes catch inflections between the three main probes.
    const fits =
      distance(left, right) <= quality.maximumSegmentLength &&
      distance(start, end) <= quality.maximumSegmentLength &&
      [1 / 8, 1 / 4, 3 / 8, 1 / 2, 5 / 8, 3 / 4, 7 / 8].every(
        (t) =>
          chordError(
            t === 0.5 ? mappedMid : distortion.map(lerp(start, end, t)),
            left,
            right,
          ) <=
          quality.tolerance * 0.95,
      );
    if (fits) {
      result.push(right);
      return;
    }
    if (depth >= quality.maximumDepth)
      throw Error("Sampling depth exceeded. Choose a coarser quality.");
    refine(start, midpoint, left, mappedMid, depth + 1);
    refine(midpoint, end, mappedMid, right, depth + 1);
  }

  for (const { start, end, affected } of distortion.segments(a, b)) {
    if (!affected) result.push(end);
    else refine(start, end, distortion.map(start), distortion.map(end), 0);
  }
  return result;
}

function onBorder(points: Point[], bounds: Bounds) {
  return (["x", "y"] as const).some((axis) => {
    const limits =
      axis === "x" ? [bounds.minX, bounds.maxX] : [bounds.minY, bounds.maxY];
    return limits.some((v) =>
      points.every((p) => Math.abs(p[axis] - v) < 1e-8),
    );
  });
}

export function buildDrawing(
  project: Project,
  { purpose }: { purpose: "preview" | "export" } = { purpose: "export" },
): DrawingPath[] {
  const { paper, grid, sphere, sampling } = project;
  const bounds = paperBounds(paper);
  const distortion = sphericalDistortion(sphere);
  const sources = grids[grid.geometry].generate(
    project,
    distortion.sourceBounds(bounds),
  );
  const paths: DrawingPath[] = [];
  const maxVertices =
    purpose === "preview" ? previewPointLimit : exportPointLimit;
  let totalPoints = grid.borderEnabled ? 5 : 0;
  for (const source of sources) {
    const { start, end, family, sourceIndex, sourceCurveId } = source;
    const samples = sampleDistortion(start, end, distortion, sampling);
    for (const [fragment, points] of clipPolyline(samples, bounds).entries()) {
      if (grid.borderEnabled && onBorder(points, bounds)) continue;
      totalPoints += points.length;
      if (totalPoints > maxVertices) {
        const name = purpose === "preview" ? "Preview" : "Export";
        throw Error(
          name +
            " capacity exceeded. Increase the spacing or select Draft quality.",
        );
      }
      if (sourceIndex % 2 !== 0) points.reverse();
      paths.push({
        id: sourceCurveId + "-" + fragment,
        sourceCurveId,
        family,
        sourceIndex,
        points,
      });
    }
  }
  if (grid.borderEnabled) {
    const outline = corners(bounds);
    paths.push({
      id: "border",
      family: "border",
      sourceIndex: 0,
      sourceCurveId: "border-0",
      points: [...outline, outline[0]],
      closed: true,
    });
  }
  return paths;
}
