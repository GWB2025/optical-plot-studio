import {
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
  const box = paperBounds(c.paper),
    result: DrawingPath[] = [];
  for (const path of paths) {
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
export function serialise(c: Project, raw: readonly DrawingPath[]): string {
  const errors = checkProject(c);
  if (errors.length) throw Error(errors[0]);
  const paths = finalPaths(c, raw),
    { width, height } = c.paper;
  const groups = ["horizontal", "vertical", "border"]
    .map((family) => {
      const members = paths.filter((p) => p.family === family);
      if (!members.length) return "";
      return (
        '<g id="' +
        family +
        '">\n' +
        members
          .map((p) => '<path d="' + pathData(p.points) + '"/>')
          .join("\n") +
        "\n</g>"
      );
    })
    .filter(Boolean)
    .join("\n");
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
  const value: unknown = JSON.parse(json);
  const errors = checkProject(value);
  if (errors.length) throw Error(errors.join(" "));
  return value as Project;
}
