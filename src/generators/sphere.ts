import type { Point, Project } from "../project";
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
