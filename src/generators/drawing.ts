import {
  paperBounds,
  type Bounds,
  type DrawingPath,
  type Point,
  type Project,
} from "../project";
import {
  chordError,
  clipPolyline,
  clipSegment,
  distance,
  lerp,
} from "../core/geometry";
import { transform } from "./sphere";

function circleCuts(a: Point, b: Point, sphere: Project["sphere"]): number[] {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const x = a.x - sphere.centre.x,
    y = a.y - sphere.centre.y;
  const squared = dx * dx + dy * dy;
  const dot = x * dx + y * dy;
  const discriminant =
    dot * dot - squared * (x * x + y * y - sphere.radius ** 2);
  if (discriminant <= 0 || squared === 0) return [0, 1];
  const root = Math.sqrt(discriminant);
  return [
    0,
    ...[(-dot - root) / squared, (-dot + root) / squared].filter(
      (t) => t > 1e-12 && t < 1 - 1e-12,
    ),
    1,
  ];
}

export function sampleLine(
  a: Point,
  b: Point,
  sphere: Project["sphere"],
  quality: Project["sampling"],
): Point[] {
  if (sphere.strength === 0) return [a, b];
  const result = [transform(a, sphere)];
  function refine(
    start: Point,
    end: Point,
    left: Point,
    right: Point,
    depth: number,
  ) {
    const midpoint = lerp(start, end, 0.5),
      mappedMid = transform(midpoint, sphere);
    // Extra interleaved probes catch inflections between the three main probes.
    const fits =
      distance(left, right) <= quality.maximumSegmentLength &&
      distance(start, end) <= quality.maximumSegmentLength &&
      [1 / 8, 1 / 4, 3 / 8, 1 / 2, 5 / 8, 3 / 4, 7 / 8].every(
        (t) =>
          chordError(
            t === 0.5 ? mappedMid : transform(lerp(start, end, t), sphere),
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
  const cuts = circleCuts(a, b, sphere);
  for (let i = 1; i < cuts.length; i++) {
    const start = lerp(a, b, cuts[i - 1]),
      end = lerp(a, b, cuts[i]);
    if (distance(lerp(start, end, 0.5), sphere.centre) >= sphere.radius)
      result.push(end);
    else
      refine(start, end, transform(start, sphere), transform(end, sphere), 0);
  }
  return result;
}

function corners(box: Bounds): Point[] {
  return [
    { x: box.minX, y: box.minY },
    { x: box.maxX, y: box.minY },
    { x: box.maxX, y: box.maxY },
    { x: box.minX, y: box.maxY },
  ];
}
export function buildDrawing(project: Project): DrawingPath[] {
  const { paper, grid, sphere, sampling } = project,
    bounds = paperBounds(paper);
  // Points move only inside the source disk, including when a partial lens is folded.
  const region = {
    minX: Math.min(bounds.minX, sphere.centre.x - sphere.radius),
    maxX: Math.max(bounds.maxX, sphere.centre.x + sphere.radius),
    minY: Math.min(bounds.minY, sphere.centre.y - sphere.radius),
    maxY: Math.max(bounds.maxY, sphere.centre.y + sphere.radius),
  };
  const origin = {
    x: paper.width / 2 + grid.offsetX,
    y: paper.height / 2 + grid.offsetY,
  };
  const angle = (grid.rotationDegrees * Math.PI) / 180,
    cos = Math.cos(angle),
    sin = Math.sin(angle);
  const paths: DrawingPath[] = [];
  let totalPoints = 0;
  function family(
    kind: "horizontal" | "vertical",
    normal: Point,
    tangent: Point,
    spacing: number,
  ) {
    const projections = corners(region).map(
      (p) => (p.x - origin.x) * normal.x + (p.y - origin.y) * normal.y,
    );
    const extent =
      Math.max(...corners(region).map((p) => distance(p, origin))) + 1;
    const first = Math.ceil(Math.min(...projections) / spacing - 1e-10);
    const last = Math.floor(Math.max(...projections) / spacing + 1e-10);
    for (let index = first; index <= last; index++) {
      const x = origin.x + index * spacing * normal.x,
        y = origin.y + index * spacing * normal.y;
      const line = clipSegment(
        { x: x - extent * tangent.x, y: y - extent * tangent.y },
        { x: x + extent * tangent.x, y: y + extent * tangent.y },
        region,
      );
      if (!line) continue;
      const samples = sampleLine(line[0], line[1], sphere, sampling);
      for (const [fragment, points] of clipPolyline(
        samples,
        bounds,
      ).entries()) {
        // A rectangular border owns any straight grid line coinciding with its edge.
        if (
          grid.borderEnabled &&
          (["x", "y"] as const).some((axis) => {
            const limits =
              axis === "x"
                ? [bounds.minX, bounds.maxX]
                : [bounds.minY, bounds.maxY];
            return limits.some((v) =>
              points.every((p) => Math.abs(p[axis] - v) < 1e-8),
            );
          })
        )
          continue;
        totalPoints += points.length;
        if (totalPoints > 350000)
          throw Error(
            "Preview capacity exceeded. Increase the spacing or select Draft quality.",
          );
        if (index % 2 !== 0) points.reverse();
        paths.push({
          id: kind + "-" + index + "-" + fragment,
          family: kind,
          sourceIndex: index,
          points,
        });
      }
    }
  }
  if (grid.horizontalEnabled)
    family(
      "horizontal",
      { x: -sin, y: cos },
      { x: cos, y: sin },
      grid.spacingY,
    );
  if (grid.verticalEnabled)
    family("vertical", { x: cos, y: sin }, { x: -sin, y: cos }, grid.spacingX);
  if (grid.borderEnabled) {
    const outline = corners(bounds);
    paths.push({
      id: "border",
      family: "border",
      sourceIndex: 0,
      points: [...outline, outline[0]],
    });
  }
  return paths;
}
