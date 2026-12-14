import { analyse, statistics } from "../validation/inspect";

import { criticalStrength } from "../generators/sphere";
import type { Project } from "../project";

const num = (n: number) => n.toLocaleString("en-GB");
function block(title: string, items: [string, string][], note = "") {
  const rows = items
    .map(
      ([key, value]) => "<div><dt>" + key + "</dt><dd>" + value + "</dd></div>",
    )
    .join("");
  return (
    '<section class="block"><h3 class="eyebrow">' +
    title +
    "</h3><dl>" +
    rows +
    "</dl>" +
    (note ? '<p class="reportnote">' + note + "</p>" : "") +
    "</section>"
  );
}
export function inspector(
  c: Project,
  a: ReturnType<typeof analyse>,
  s: ReturnType<typeof statistics>,

  bytes: number,
) {
  const warnings = a.warnings;
  const warn = warnings.length > 0;
  const state = warn ? "Review before plotting" : "Within analytical limits";
  const notes = warnings.map((m) => "<p>" + m + "</p>").join("");
  const reserve =
    a.reserve === null
      ? "—"
      : (a.reserve >= 0 ? "+" : "") + a.reserve.toFixed(1) + "%";
  return (
    '<section class="block"><div class="status ' +
    (warn ? "warn" : "") +
    '"><strong>' +
    state +
    "</strong>" +
    notes +
    "</div>" +
    '<h3 class="eyebrow">Predicted spacing reserve</h3><strong class="reserve">' +
    reserve +
    "</strong>" +
    '<span class="tagline">Relative to the selected pen spacing</span>' +
    (a.reserve !== null && a.reserve < 0 && a.derivative > 0
      ? '<div class="fieldbuttons"><button id="increase">Increase spacing</button>' +
        (a.maxStrength === null
          ? ""
          : '<button id="reduce">Reduce distortion</button>') +
        "</div>"
      : "") +
    "</section>" +
    block(
      "Pen compatibility",
      [
        ["Effective width", a.effective.toFixed(3) + " mm"],
        ["Recommended spacing¹", a.recommended.toFixed(3) + " mm"],
        [
          "Predicted minimum¹",
          a.spacing === null ? "—" : a.spacing.toFixed(3) + " mm",
        ],
        ["Minimum radial scale", a.derivative.toFixed(3)],
        ["Max. outward strength for pen", a.maxStrength?.toFixed(3) ?? "—"],
        ["Folding strength", criticalStrength(c.sphere.exponent).toFixed(3)],
      ],
      "¹ Both spacings are centre to centre. Paper and ink affect the physical result.",
    ) +
    block(
      "Drawing",
      [
        ["Strokes", num(s.paths)],
        ["SVG vertices", num(s.points)],
        ["Pen-down distance", (s.down / 1000).toFixed(3) + " m"],
        ["Inter-stroke travel", (s.up / 1000).toFixed(3) + " m"],
        ["Pen lifts", num(s.lifts)],
        ["SVG files", (bytes / 1024).toFixed(1) + " KiB"],
      ],
      "Totals include every exported pass. Travel excludes homing and movement between files.",
    )
  );
}
