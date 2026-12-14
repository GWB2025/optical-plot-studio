import { isPenColour, type DrawingPath, type Project } from "../project";
import { distance } from "../core/geometry";
import {
  importProfile,
  pointLimit,
  resampleCount,
} from "../validation/plotter";

export type Mode = "single" | "automatic" | "family" | "colour" | "region";
export interface Options {
  mode: Mode;
  target: number;
  registration: boolean;
}

/** Accept saved preferences or a pass metadata record, independently of the artwork. */
export function readOptions(
  data: string | null | undefined,
): Options | undefined {
  if (!data) return;
  try {
    const saved = JSON.parse(data);
    const opts = saved?.options ?? saved;
    if (
      opts &&
      ["automatic", "single", "family", "colour", "region"].includes(
        opts.mode,
      ) &&
      Number.isInteger(opts.target) &&
      opts.target >= 50000 &&
      opts.target <= pointLimit &&
      typeof opts.registration === "boolean"
    )
      return {
        mode: opts.mode,
        target: opts.target,
        registration: opts.registration,
      };
  } catch {
    // Interrupted storage writes and invalid metadata leave the drawing usable.
  }
}

export interface Pass {
  paths: DrawingPath[];
  label: string;
  points: number;
  colour: string;
  marks: DrawingPath[];
}

interface Stroke {
  path: DrawingPath;
  cost: number;
}

function registrationMarks({
  width,
  height,
  margin,
}: Project["paper"]): DrawingPath[] {
  if (margin < 5)
    throw Error(
      "Increase the margin to at least 5 mm or turn off registration marks.",
    );
  // Crosses lie entirely in the two opposite corner margins.
  const inset = margin / 2;
  const centres = [
    [inset, inset],
    [width - inset, height - inset],
  ];
  return centres.flatMap(([x, y], corner) =>
    [
      [1.5, 0],
      [0, 1.5],
    ].map(([dx, dy], axis) => {
      const index = corner * 2 + axis;
      const points = [-1, 1].map((sign) => ({
        x: Number((x + sign * dx).toFixed(3)),
        y: Number((y + sign * dy).toFixed(3)),
      }));
      return {
        id: "registration-" + index,
        family: "registration",
        sourceIndex: index,
        points,
      };
    }),
  );
}

/** Split only where an entire path cannot fit. Both fragments include the
 * existing boundary vertex, so every original segment is drawn exactly once. */
function splitStroke(path: DrawingPath, limit: number): Stroke[] {
  const result: Stroke[] = [];
  let start = 0;
  let length = 0;
  function append(end: number) {
    const complete = start === 0 && end === path.points.length - 1;
    const part = complete
      ? path
      : {
          ...path,
          id: path.id + "::part-" + (result.length + 1),
          closed: false,
          points: path.points.slice(start, end + 1),
        };
    result.push({ path: part, cost: resampleCount(length) });
  }
  for (let i = 1; i < path.points.length; i++) {
    const segment = distance(path.points[i - 1], path.points[i]);
    if (!Number.isFinite(segment) || resampleCount(segment) > limit)
      throw Error(
        "A segment exceeds the point allowance. Check the paper dimensions and stroke coordinates.",
      );
    if (resampleCount(length + segment) > limit) {
      append(i - 1);
      start = i - 1;
      length = 0;
    }
    length += segment;
  }
  if (length === 0) throw Error("Remove the empty stroke before exporting.");
  append(path.points.length - 1);
  return result;
}

/** Cutting at the last fitting stroke minimises the number of contiguous
 * passes. Search for the smallest peak load still achieving that count. */
function balancedLimit(strokes: Stroke[], limit: number): number {
  function passesNeeded(capacity: number) {
    let count = 1;
    let used = 0;
    for (const { cost } of strokes) {
      if (used + cost > capacity) {
        count++;
        used = 0;
      }
      used += cost;
    }
    return count;
  }
  const count = passesNeeded(limit);
  if (count === 1) return limit;
  const total = strokes.reduce((sum, s) => sum + s.cost, 0);
  let lower = strokes.reduce(
    (max, s) => Math.max(max, s.cost),
    Math.ceil(total / count),
  );
  let upper = limit;
  while (lower < upper) {
    const mid = Math.floor((lower + upper) / 2);
    if (passesNeeded(mid) <= count) upper = mid;
    else lower = mid + 1;
  }
  return lower;
}

function groupLabel(
  path: DrawingPath,
  mode: Mode,
  colour: string,
  height: number,
): string {
  if (mode === "colour") return colour;
  if (mode === "family")
    return path.family.charAt(0).toUpperCase() + path.family.slice(1);
  if (mode === "region") {
    // Use the centre of the stroke's bounds. Strokes that cross the
    // horizontal centreline stay intact, with exact ties in the lower half.
    let top = Infinity,
      bottom = -Infinity;
    for (const { y } of path.points) {
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    return top + bottom < height ? "Upper half" : "Lower half";
  }
  return "Artwork";
}

export function partition(
  project: Project,
  paths: readonly DrawingPath[],
  options: Options,
): Pass[] {
  const { mode, registration } = options;
  const target = mode === "single" ? pointLimit : options.target;
  if (!Number.isInteger(target) || target < 50000 || target > pointLimit)
    throw Error(
      "Choose a whole-number target between 50,000 and 250,000 points.",
    );
  if (!paths.length)
    throw Error("Enable at least one stroke before exporting.");
  const marks = registration ? registrationMarks(project.paper) : [];
  const profile = importProfile(project, marks);
  if (profile.errors.length) throw Error(profile.errors[0]);
  const capacity = target - profile.points;
  const groups = new Map<
    string,
    { label: string; colour: string; strokes: Stroke[] }
  >();
  for (const path of paths) {
    const ink = path.colour ?? project.pen.colour;
    if (!isPenColour(ink))
      throw Error("Choose a valid six-digit ink colour for each stroke.");
    const colour = ink.toLowerCase();
    const label = groupLabel(path, mode, colour, project.paper.height);
    const key = colour + " " + (mode === "family" ? path.family : label);
    let group = groups.get(key);
    if (!group) {
      group = { label, colour, strokes: [] };
      groups.set(key, group);
    }
    for (const stroke of splitStroke(path, capacity))
      group.strokes.push(stroke);
  }
  if (mode === "single" && groups.size > 1)
    throw Error("Choose Colour or Automatic export to separate the pens.");
  const result: Pass[] = [];
  for (const { label, colour, strokes } of groups.values()) {
    const limit = balancedLimit(strokes, capacity);
    let current: Pass | undefined;
    for (const { path, cost } of strokes) {
      if (!current || current.points + cost > limit + profile.points) {
        if (mode === "single" && result.length)
          throw Error(
            "The drawing needs more than one pass. Choose Automatic export or increase grid spacing.",
          );
        current = {
          label,
          colour,
          paths: [],
          marks: marks.map((mark) => ({ ...mark, colour })),
          points: profile.points,
        };
        result.push(current);
      }
      current.paths.push(path);
      current.points += cost;
    }
  }
  return result;
}
