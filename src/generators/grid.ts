import type { Bounds, Point, Project } from "../project";
import { clipSegment, distance } from "../core/geometry";

export interface SourceLine {
  family: string;
  sourceIndex: number;
  sourceCurveId: string;
  start: Point;
  end: Point;
}
export interface GridGenerator {
  generate(project: Project, region: Bounds): Iterable<SourceLine>;
}

export function corners(box: Bounds): Point[] {
  return [
    { x: box.minX, y: box.minY },
    { x: box.maxX, y: box.minY },
    { x: box.maxX, y: box.maxY },
    { x: box.minX, y: box.maxY },
  ];
}

function* parallelLines(
  region: Bounds,
  origin: Point,
  kind: string,
  normal: Point,
  tangent: Point,
  spacing: number,
): Generator<SourceLine> {
  const vertices = corners(region);
  const projections = vertices.map(
    (p) => (p.x - origin.x) * normal.x + (p.y - origin.y) * normal.y,
  );
  const extent = Math.max(...vertices.map((p) => distance(p, origin))) + 1;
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
    yield {
      family: kind,
      sourceIndex: index,
      sourceCurveId: kind + "-" + index,
      start: line[0],
      end: line[1],
    };
  }
}

export const grids: Record<Project["grid"]["geometry"], GridGenerator> = {
  rectangular: {
    *generate({ paper, grid }, region) {
      const origin = {
        x: paper.width / 2 + grid.offsetX,
        y: paper.height / 2 + grid.offsetY,
      };
      const angle = (grid.rotationDegrees * Math.PI) / 180;
      const horizontal = { x: Math.cos(angle), y: Math.sin(angle) };
      const vertical = { x: -horizontal.y, y: horizontal.x };
      if (grid.horizontalEnabled)
        yield* parallelLines(
          region,
          origin,
          "horizontal",
          vertical,
          horizontal,
          grid.spacingY,
        );
      if (grid.verticalEnabled)
        yield* parallelLines(
          region,
          origin,
          "vertical",
          horizontal,
          vertical,
          grid.spacingX,
        );
    },
  },
};
