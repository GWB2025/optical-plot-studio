import type { Bounds, Point } from "../project";

export const distance = (a: Point, b: Point) =>
  Math.hypot(b.x - a.x, b.y - a.y);
export const lerp = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});
export const clamp = (n: number, low: number, high: number) =>
  Math.min(high, Math.max(low, n));

export function chordError(point: Point, start: Point, end: Point): number {
  const dx = end.x - start.x,
    dy = end.y - start.y,
    lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return distance(point, start);
  const fraction =
    ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared;
  return distance(point, lerp(start, end, clamp(fraction, 0, 1)));
}

/** Liang–Barsky parametric clipping. Ignore isolated tangencies. */
export function clipSegment(
  a: Point,
  b: Point,
  box: Bounds,
): [Point, Point] | null {
  let enter = 0,
    leave = 1;
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const edges = [
    [-dx, a.x - box.minX],
    [dx, box.maxX - a.x],
    [-dy, a.y - box.minY],
    [dy, box.maxY - a.y],
  ];
  for (const [direction, extent] of edges) {
    if (Math.abs(direction) < 1e-13) {
      if (extent < -1e-10) return null;
      continue;
    }
    const cut = extent / direction;
    if (direction < 0) enter = Math.max(enter, cut);
    else leave = Math.min(leave, cut);
    if (leave <= enter) return null;
  }
  const start = lerp(a, b, enter),
    end = lerp(a, b, leave);
  return distance(start, end) > 1e-9 ? [start, end] : null;
}

export function clipPolyline(points: readonly Point[], box: Bounds): Point[][] {
  const fragments: Point[][] = [];
  let current: Point[] | undefined;
  for (let i = 1; i < points.length; i++) {
    const segment = clipSegment(points[i - 1], points[i], box);
    if (!segment) {
      current = undefined;
      continue;
    }
    const [a, b] = segment;
    if (!current || distance(current[current.length - 1], a) > 1e-8) {
      current = [a];
      fragments.push(current);
    }
    current.push(b);
  }
  return fragments;
}
