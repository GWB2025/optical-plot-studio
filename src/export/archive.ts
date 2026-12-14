import { strToU8, zipSync, type Zippable } from "fflate";
import type { DrawingPath, Project } from "../project";
import { statistics } from "../validation/inspect";
import { fileLimit, importProfile, pointLimit } from "../validation/plotter";
import { serialise, finalPaths } from "./svg";
import { partition, type Options } from "./partition";

export function assignInk(c: Project, paths: DrawingPath[]): DrawingPath[] {
  const colour = c.grid.verticalColour;
  if (!colour) return paths;
  return paths.map((path) =>
    path.family === "vertical" ? { ...path, colour } : path,
  );
}

// This identifier ties the paper, drawing and allocation settings together on each sheet.
function collectionId(c: Project, options: Options): string {
  let hash = 2166136261;
  for (const byte of strToU8(JSON.stringify([c, options])))
    hash = Math.imul(hash ^ byte, 16777619);
  return "OPS-" + (hash >>> 0).toString(16).padStart(8, "0").toUpperCase();
}

export function makePlan(
  project: Project,
  paths: DrawingPath[],
  options: Options,
) {
  const bed = importProfile(project, []);
  if (bed.errors.length) throw Error(bed.errors.join(" "));
  const projectId = collectionId(project, options);
  const passes = partition(project, paths, options);
  if (!passes.length) throw Error("Enable at least one printable stroke.");
  const files = passes.map((pass, i) => {
    const sequence = i + 1;
    const file = "Pass-" + String(sequence).padStart(2, "0") + ".svg";
    const marks = pass.marks;
    const final = finalPaths(project, [...pass.paths, ...marks]);
    const profile = importProfile(project, final);
    const limit = options.mode === "single" ? pointLimit : options.target;
    if (profile.errors.length || profile.points > limit)
      throw Error(
        file +
          " exceeds the available points. Reduce the target and use automatic allocation.",
      );
    const info = {
      projectId,
      sequence,
      passCount: passes.length,
      colour: pass.colour,
      options,
    };
    const svg = serialise(
      project,
      final,
      passes.length > 1 || options.registration ? info : undefined,
    );
    const bytes = strToU8(svg).byteLength;
    if (bytes > fileLimit)
      throw Error(
        file +
          " exceeds 8 MiB. Lower the point target to divide the drawing into smaller passes.",
      );
    return {
      ...pass,
      marks,
      sequence,
      file,
      svg,
      bytes,
      points: profile.points,
      stats: statistics(final),
    };
  });
  const totals = files.reduce(
    (acc, { stats, bytes, points }) => {
      for (const key of [
        "down",
        "up",
        "points",
        "paths",
        "lifts",
        "segments",
      ] as const)
        acc[key] += stats[key];
      acc.importPoints += points;
      acc.bytes += bytes;
      return acc;
    },
    { ...statistics([]), bytes: 0, importPoints: 0 },
  );
  return {
    projectId,
    project: structuredClone(project),
    options: { ...options },
    files,
    totals,
    rotate: bed.rotate,
  };
}
export type Plan = ReturnType<typeof makePlan>;
function instructions(plan: Plan) {
  const { project, projectId, files, options, rotate } = plan;
  const { width, height } = project.paper;
  return (
    [
      "Optical Plot Studio  /  " + projectId,
      project.name +
        "  ·  " +
        width +
        " × " +
        height +
        " mm  ·  " +
        project.pen.profile +
        " " +
        project.pen.width +
        " mm",
      "",
      "Secure the sheet and set the origin once. Leave the sheet fixed until every pass is complete.",
      "Open each numbered SVG in SVG Plotter in the order below. Use Actual size and Outline paths.",
      rotate
        ? "Set the page to " +
          height +
          " × " +
          width +
          " mm and rotate EVERY pass by 90°."
        : "Choose the same " +
          width +
          " × " +
          height +
          " mm page for every pass.",
      "Keep the same scale, rotation and home position. Fitting each pass to the page can shift the lines.",
      "Allow the ink to dry before drawing the next pass. Change pens only when the indicated colour changes.",
      options.registration
        ? "The small crosses are part of each pass. Check that they coincide in the margins."
        : "Registration crosses are off.",
      "",
      ...files.map(
        (f) =>
          f.file +
          "   " +
          f.label +
          "   " +
          f.colour +
          "   " +
          f.stats.paths +
          " strokes   " +
          f.points +
          " estimated import points",
      ),
      "",
      "Open project.json or any numbered SVG in Optical Plot Studio to edit the complete design.",
      "The PNG shows the assembled artwork. The manifest lists the plotting order and measurements.",
    ].join("\n") + "\n"
  );
}

export function encodeArchive(plan: Plan, preview: Uint8Array): Uint8Array {
  const { projectId, project, options, files, totals, rotate } = plan;
  const passes = files.map((f) => ({
    file: f.file,
    sequence: f.sequence,
    label: f.label,
    colour: f.colour,
    strokes: f.stats.paths,
    artworkStrokes: f.paths.length,
    registrationStrokes: f.marks.length,
    points: f.points,
    bytes: f.bytes,
    penDownMm: f.stats.down,
    penUpMm: f.stats.up,
    pathIds: f.paths.map((line) => line.id),
  }));
  const manifest = {
    projectId,
    paper: project.paper,
    options,
    rotationDegrees: rotate ? 90 : 0,
    units: "mm",
    pointLimit,
    totals,
    passes,
  };
  const entries: Zippable = {};
  for (const f of files) entries[f.file] = strToU8(f.svg);
  entries["project.json"] = strToU8(JSON.stringify(project, null, 2) + "\n");
  entries["manifest.json"] = strToU8(JSON.stringify(manifest, null, 2) + "\n");
  entries["Plotting-Instructions.txt"] = strToU8(instructions(plan));
  entries["preview.png"] = [preview, { level: 0 }];
  return zipSync(entries, { level: 5 });
}

export async function previewPng(plan: Plan): Promise<Uint8Array> {
  const { paper, pen } = plan.project;
  const scale = 2400 / Math.max(paper.width, paper.height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(paper.width * scale);
  canvas.height = Math.round(paper.height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw Error("Cannot prepare a preview in this browser.");
  context.fillStyle = "white";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.scale(scale, scale);
  context.lineWidth = pen.width;
  context.lineJoin = "round";
  context.lineCap = "round";
  for (const pass of plan.files) {
    context.strokeStyle = pass.colour;
    for (const line of [...pass.paths, ...pass.marks]) {
      context.beginPath();
      context.moveTo(line.points[0].x, line.points[0].y);
      for (let i = 1; i < line.points.length; i++)
        context.lineTo(line.points[i].x, line.points[i].y);
      context.stroke();
    }
  }
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (data) =>
        data ? resolve(data) : reject(Error("Could not encode the preview.")),
      "image/png",
    ),
  );
  return new Uint8Array(await blob.arrayBuffer());
}
