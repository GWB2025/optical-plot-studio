import {
  isPenColour,
  migrateProject,
  paperBounds,
  type DrawingPath,
  type Point,
  type Project,
} from "../project";
import { distance } from "../core/geometry";
import { checkProject } from "../validation/inspect";

export const pathData = (points: readonly Point[]) =>
  points.map((v, i) => (i ? "L" : "M") + v.x + "," + v.y).join(" ");
const xmlText = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** Quantise once so the inspector and preview use exactly the coordinates sent to the plotter. */
export function finalPaths(
  c: Project,
  paths: readonly DrawingPath[],
): DrawingPath[] {
  const area = paperBounds(c.paper),
    page = paperBounds({ ...c.paper, margin: 0 }),
    result: DrawingPath[] = [];
  for (const path of paths) {
    const box = path.family === "registration" ? page : area;
    if (path.colour !== undefined && !isPenColour(path.colour))
      throw Error("Choose a valid stroke colour.");
    const points: Point[] = [];
    for (const source of path.points) {
      const x = Number(source.x.toFixed(3)),
        y = Number(source.y.toFixed(3));
      if (
        !Number.isFinite(x + y) ||
        x < box.minX - 0.000501 ||
        x > box.maxX + 0.000501 ||
        y < box.minY - 0.000501 ||
        y > box.maxY + 0.000501
      )
        throw Error("A stroke exceeds the specified drawing area.");
      const point = { x, y };
      if (
        !points.length ||
        distance(points[points.length - 1], point) >= 0.00099999
      )
        points.push(point);
    }
    if (points.length >= 2) result.push({ ...path, points });
  }
  if (!result.length)
    throw Error("The clipped drawing has no printable strokes.");
  return result;
}
/** Only group adjacent strokes. Reordering can change the plotted travel between strokes. */
function groupedPaths(
  paths: readonly DrawingPath[],
  defaultColour: string,
): string {
  const entries: string[] = [];
  const groupIds = new Set<string>();
  let previous: string | undefined;
  for (const path of paths) {
    if (previous !== path.family) {
      if (previous !== undefined) entries.push("</g>");
      const baseId = path.family.replace(/[^a-zA-Z0-9._-]/g, "-") || "family";
      let id = baseId;
      if (groupIds.has(id)) id += "-" + groupIds.size;
      while (groupIds.has(id)) id += "-";
      groupIds.add(id);
      entries.push('<g id="' + id + '">');
      previous = path.family;
    }
    const stroke =
      path.colour && path.colour !== defaultColour
        ? ' stroke="' + path.colour + '"'
        : "";
    entries.push('<path d="' + pathData(path.points) + '"' + stroke + "/>");
  }
  entries.push("</g>");
  return entries.join("\n");
}
export function serialise(
  c: Project,
  raw: readonly DrawingPath[],
  passInfo?: Record<string, unknown>,
): string {
  const errors = checkProject(c);
  if (errors.length) throw Error(errors[0]);
  const paths = finalPaths(c, raw),
    { width, height } = c.paper;
  const groups = groupedPaths(paths, c.pen.colour);
  const passMetadata =
    passInfo === undefined
      ? ""
      : '<metadata id="optical-plot-pass">' +
        xmlText(JSON.stringify(passInfo)) +
        "</metadata>\n";
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    width +
    'mm" height="' +
    height +
    'mm" viewBox="0 0 ' +
    width +
    " " +
    height +
    '">\n' +
    "<title>" +
    xmlText(c.name) +
    '</title>\n<metadata id="optical-plot-project">' +
    xmlText(JSON.stringify(c)) +
    "</metadata>\n" +
    passMetadata +
    '<g fill="none" stroke="' +
    c.pen.colour +
    '" stroke-width="' +
    c.pen.width +
    '" stroke-linecap="round" stroke-linejoin="round">\n' +
    groups +
    "\n</g>\n</svg>\n"
  );
}
export function recover(text: string): Project {
  let json = text.trim();
  if (json.startsWith("<")) {
    const doc = new DOMParser().parseFromString(json, "image/svg+xml");
    const data = doc.querySelector("metadata#optical-plot-project");
    if (
      doc.querySelector("parsererror") ||
      doc.documentElement.localName !== "svg" ||
      !data?.textContent
    )
      throw Error(
        "Choose an SVG exported by Optical Plot Studio, or an Optical Plot Studio project file.",
      );
    json = data.textContent;
  }
  const value = migrateProject(JSON.parse(json));
  const errors = checkProject(value);
  if (errors.length) throw Error(errors.join(" "));
  return value as Project;
}
