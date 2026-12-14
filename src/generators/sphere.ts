import type { Bounds, Point, Project } from "../project";
import { distance, lerp } from "../core/geometry";
export function transform(point: Point, sphere: Project["sphere"]): Point {
  const dx = point.x - sphere.centre.x,
    dy = point.y - sphere.centre.y;
  const q = 1 - (dx * dx + dy * dy) / sphere.radius ** 2;
  if (q <= 0 || sphere.strength === 0) return point;
  const factor = 1 + sphere.strength * q ** sphere.exponent;
  return { x: sphere.centre.x + dx * factor, y: sphere.centre.y + dy * factor };
}
export function radialDerivative(
  rho: number,
  strength: number,
  exponent: number,
) {
  const t = rho * rho;
  return t >= 1
    ? 1
    : 1 + strength * (1 - t) ** (exponent - 1) * (1 - (2 * exponent + 1) * t);
}
export function criticalStrength(exponent: number) {
  return 0.5 / ((2 * exponent - 2) / (2 * exponent + 1)) ** (exponent - 1);
}
export function derivativeMinimum(strength: number, exponent: number) {
  return strength < 0
    ? 1 + strength
    : 1 - strength / criticalStrength(exponent);
}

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

export interface Distortion {
  sourceBounds(bounds: Bounds): Bounds;
  map(point: Point): Point;
  segments(
    a: Point,
    b: Point,
  ): Iterable<{ start: Point; end: Point; affected: boolean }>;
}

export function sphericalDistortion(sphere: Project["sphere"]): Distortion {
  return {
    // A partial or folded disk may bring geometry from outside the paper into the plot.
    sourceBounds: (bounds) => ({
      minX: Math.min(bounds.minX, sphere.centre.x - sphere.radius),
      maxX: Math.max(bounds.maxX, sphere.centre.x + sphere.radius),
      minY: Math.min(bounds.minY, sphere.centre.y - sphere.radius),
      maxY: Math.max(bounds.maxY, sphere.centre.y + sphere.radius),
    }),
    map: (point) => transform(point, sphere),
    *segments(a, b) {
      if (sphere.strength === 0) {
        yield { start: a, end: b, affected: false };
        return;
      }
      const cuts = circleCuts(a, b, sphere);
      for (let i = 1; i < cuts.length; i++) {
        const start = lerp(a, b, cuts[i - 1]),
          end = lerp(a, b, cuts[i]);
        // Each interval between consecutive circle intersections lies wholly inside or outside.
        const affected =
          distance(lerp(start, end, 0.5), sphere.centre) < sphere.radius;
        yield { start, end, affected };
      }
    },
  };
}
