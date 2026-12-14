import { classic, nibs, paperSizes, qualities, type Project } from "../project";
import { clamp } from "../core/geometry";
import { criticalStrength } from "../generators/sphere";

type Value = number | string | boolean;
type Kind = "range" | "select" | "checkbox" | "colour";
interface Field {
  key: string;
  label: string;
  kind: Kind;
  min?: number;
  max?: number;
  step?: number;
  choices?: string[];
}
const range = (
  key: string,
  label: string,
  min: number,
  max: number,
  step: number,
): Field => ({ key, label, min, max, step, kind: "range" });
const select = (key: string, label: string, choices: string[]): Field => ({
  key,
  label,
  choices,
  kind: "select",
});
const toggle = (key: string, label: string): Field => ({
  key,
  label,
  kind: "checkbox",
});
const sections: Record<string, Field[]> = {
  Sphere: [
    range("sphere.strength", "Distortion strength", -0.95, 2, 0.01),
    range("sphere.radius", "Radius (mm)", 5, 150, 0.1),
    range("sphere.exponent", "Fall-off exponent", 1.1, 10, 0.1),
  ],
  Grid: [
    range("grid.spacingX", "Column spacing (mm)", 0.2, 10, 0.05),
    range("grid.spacingY", "Row spacing (mm)", 0.2, 10, 0.05),
    toggle("grid.linked", "Link both spacings"),
    range("grid.rotationDegrees", "Rotation (°)", -90, 90, 0.5),
    toggle("grid.horizontalEnabled", "Horizontal lines"),
    toggle("grid.verticalEnabled", "Vertical lines"),
    toggle("grid.borderEnabled", "Draw outer border"),
    range("grid.offsetX", "Horizontal offset (mm)", -5, 5, 0.1),
    range("grid.offsetY", "Vertical offset (mm)", -5, 5, 0.1),
  ],
  Paper: [
    select("paper.format", "Paper size", [
      ...Object.keys(paperSizes),
      "Custom",
    ]),
    select("paper.orientation", "Orientation", ["portrait", "landscape"]),
    range("paper.width", "Width (mm)", 20, 420, 0.1),
    range("paper.height", "Height (mm)", 20, 420, 0.1),
    range("paper.margin", "Margin (mm)", 0, 30, 0.1),
    toggle("sphere.autoFit", "Scale sphere with paper"),
  ],
  Pen: [
    select("pen.profile", "Nib profile", [...Object.keys(nibs), "Custom"]),
    range("pen.width", "Nib width (mm)", 0.05, 2, 0.005),
    range("pen.inkSpread", "Spread per side (mm)", 0, 0.3, 0.005),
    range("pen.spacingMultiplier", "Spacing multiplier", 1, 3, 0.05),
    { key: "pen.colour", label: "Ink colour", kind: "colour" },
  ],
  "Position and folding": [
    range("sphere.centre.x", "Centre x (mm)", 0, 420, 0.1),
    range("sphere.centre.y", "Centre y (mm)", 0, 420, 0.1),
    toggle("sphere.allowPartialSphere", "Allow partial sphere"),
    toggle("sphere.preventFolding", "Prevent grid folding"),
  ],
  Sampling: [
    select("sampling.quality", "Curve quality", Object.keys(qualities)),
  ],
};
function slot(c: Project, key: string): [Record<string, Value>, string] {
  const parts = key.split("."),
    last = parts.pop()!;
  let parent: unknown = c;
  for (const part of parts) parent = (parent as Record<string, unknown>)[part];
  return [parent as Record<string, Value>, last];
}
export function setField(c: Project, key: string, value: Value) {
  const before = { ...c.paper },
    [parent, name] = slot(c, key);
  parent[name] = value;
  const { paper, sphere, grid, pen } = c;
  if (key === "paper.format" && paper.format !== "Custom") {
    const [short, long] = paperSizes[paper.format];
    [paper.width, paper.height] =
      paper.orientation === "portrait" ? [short, long] : [long, short];
  }
  if (key === "paper.orientation")
    [paper.width, paper.height] = [paper.height, paper.width];
  if (key === "paper.width" || key === "paper.height") {
    paper.format = "Custom";
    paper.orientation = paper.width <= paper.height ? "portrait" : "landscape";
  }
  if (key.startsWith("paper.") && sphere.autoFit) {
    const inner = (p: Project["paper"]) =>
      Math.min(p.width, p.height) - 2 * p.margin;
    if (inner(paper) > 0 && inner(before) > 0) {
      sphere.radius = clamp(
        (sphere.radius * inner(paper)) / inner(before),
        5,
        150,
      );
      sphere.centre = {
        x: (sphere.centre.x * paper.width) / before.width,
        y: (sphere.centre.y * paper.height) / before.height,
      };
      fitPosition(c);
    }
  }
  if (key === "sphere.allowPartialSphere" && !value) fitPosition(c);
  if (
    grid.linked &&
    ["grid.spacingY", "grid.spacingX", "grid.linked"].includes(key)
  ) {
    if (key === "grid.spacingY") grid.spacingX = grid.spacingY;
    else grid.spacingY = grid.spacingX;
  }
  if (key === "sampling.quality")
    Object.assign(c.sampling, qualities[c.sampling.quality]);
  if (key === "pen.profile" && pen.profile !== "Custom")
    pen.width = nibs[pen.profile];
  if (key === "pen.width") pen.profile = "Custom";
  if (sphere.preventFolding && key.startsWith("sphere."))
    sphere.strength = Math.min(sphere.strength, safeStrength(c));
}
export function safeStrength(c: Project) {
  return Math.min(
    2,
    Math.ceil(criticalStrength(c.sphere.exponent) * 100 - 1e-8) / 100 - 0.01,
  );
}
export function fitPosition(c: Project) {
  const { sphere, paper } = c;
  if (sphere.allowPartialSphere) {
    sphere.centre.x = clamp(sphere.centre.x, 0, paper.width);
    sphere.centre.y = clamp(sphere.centre.y, 0, paper.height);
    return;
  }
  const max = Math.min(paper.width, paper.height) / 2 - paper.margin;
  if (max < 5) return;
  sphere.radius = clamp(sphere.radius, 5, max);
  const pad = sphere.radius + paper.margin;
  sphere.centre.x = clamp(sphere.centre.x, pad, paper.width - pad);
  sphere.centre.y = clamp(sphere.centre.y, pad, paper.height - pad);
}
export function limits(
  c: Project,
  f: Pick<Field, "key" | "min" | "max">,
): [number, number] {
  const { sphere, paper } = c,
    { x, y } = sphere.centre;
  if (f.key === "sphere.strength" && sphere.preventFolding)
    return [-0.95, safeStrength(c)];
  if (f.key === "sphere.radius" && !sphere.allowPartialSphere)
    return [
      5,
      Math.max(
        5,
        Math.min(
          150,
          Math.min(x, y, paper.width - x, paper.height - y) - paper.margin,
        ),
      ),
    ];
  if (f.key.startsWith("sphere.centre.")) {
    const pad = sphere.allowPartialSphere ? 0 : paper.margin + sphere.radius;
    return [
      pad,
      Math.max(pad, (f.key.endsWith(".x") ? paper.width : paper.height) - pad),
    ];
  }
  return [f.min!, f.max!];
}
export function mountControls(
  container: HTMLElement,
  onInput: (key: string, value: Value, commit: boolean) => void,
) {
  const sync: ((c: Project) => void)[] = [];
  for (const [title, fields] of Object.entries(sections)) {
    const details = document.createElement("details");
    details.open = ["Sphere", "Grid"].includes(title);
    const summary = document.createElement("summary");
    summary.textContent = title;
    details.append(summary);
    const list = document.createElement("div");
    list.className = "fieldlist";
    details.append(list);
    container.append(details);
    for (const field of fields) {
      const id = field.key.replaceAll(".", "-"),
        row = document.createElement("div");
      row.className = "control";
      list.append(row);
      if (field.kind === "range") {
        row.innerHTML =
          '<div class="rowHead"><label for="' +
          id +
          '">' +
          field.label +
          '</label><input class="numeric" type="number" id="' +
          id +
          '"></div><input type="range" aria-label="' +
          field.label +
          ' slider">';
        const [number, slider] = row.querySelectorAll("input");
        const apply = (input: HTMLInputElement, commit: boolean) => {
          if (!Number.isFinite(input.valueAsNumber)) {
            onInput(field.key, Number(slotValue(field.key)), true);
            return;
          }
          onInput(
            field.key,
            clamp(input.valueAsNumber, Number(input.min), Number(input.max)),
            commit,
          );
        };
        number.onchange = () => apply(number, true);
        slider.oninput = () => apply(slider, false);
        slider.onchange = () => apply(slider, true);
        sync.push((c) => {
          const v = Number(slotValue(field.key)),
            [a, b] = limits(c, field);
          for (const el of [number, slider]) {
            el.min = String(a);
            el.max = String(b);
            el.step = String(field.step);
            el.value = String(Number(v.toFixed(4)));
          }
        });
      } else {
        const html =
          field.kind === "select"
            ? '<select id="' +
              id +
              '">' +
              field.choices!.map((c) => "<option>" + c + "</option>").join("") +
              "</select>"
            : '<input id="' +
              id +
              '" type="' +
              (field.kind === "checkbox" ? "checkbox" : "color") +
              '">';
        row.innerHTML =
          '<label class="' +
          (field.kind === "select" ? "" : "checkline") +
          '" for="' +
          id +
          '">' +
          field.label +
          html +
          "</label>";
        const input = row.querySelector("input,select") as
          | HTMLInputElement
          | HTMLSelectElement;
        input.onchange = () =>
          onInput(
            field.key,
            field.kind === "checkbox"
              ? (input as HTMLInputElement).checked
              : input.value,
            true,
          );
        sync.push(() => {
          const v = slotValue(field.key);
          if (field.kind === "checkbox")
            (input as HTMLInputElement).checked = Boolean(v);
          else input.value = String(v);
        });
      }
    }
    if (title === "Sphere") {
      const buttons = document.createElement("div");
      buttons.className = "fieldbuttons";
      buttons.innerHTML =
        '<button id="centre">Centre sphere</button><button id="maxradius">Fit radius</button>';
      list.append(buttons);
    }
  }
  let current = classic;
  function slotValue(key: string) {
    const [parent, name] = slot(current, key);
    return parent[name];
  }
  return (c: Project) => {
    current = c;
    for (const fn of sync) fn(c);
  };
}
