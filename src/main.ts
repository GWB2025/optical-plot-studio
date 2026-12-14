import "./style.css";
import "./ui/passes.css";
import {
  assignInk,
  makePlan,
  encodeArchive,
  previewPng,
  type Plan,
} from "./export/archive";
import {
  bindPassControls,
  clearPasses,
  configure,
  settings,
  showPasses,
} from "./ui/passes";
import { previewPointLimit } from "./generators/drawing";
import {
  classic,
  presets,
  type Project,
  type DrawingPath,
  type Point,
} from "./project";
import { mountControls, setField, limits, fitPosition } from "./ui/controls";
import { buildDrawing } from "./generators/drawing";
import { analyse, checkProject, statistics } from "./validation/inspect";
import { fileLimit } from "./validation/plotter";
import { inspector } from "./ui/inspector";
import { finalPaths, pathData, recover } from "./export/svg";
import { clamp, distance } from "./core/geometry";

const get = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const btn = (id: string) => get<HTMLButtonElement>(id);
const sheet = document.querySelector<SVGSVGElement>("#sheet")!;
const storageKey = "optical-plot-studio.project.v2";
const ns = "http://www.w3.org/2000/svg";
const copy = (p: Project) => structuredClone(p);
let project = copy(classic);
try {
  const saved =
    localStorage.getItem(storageKey) ??
    localStorage.getItem("optical-plot-studio.project.v1");
  if (saved) project = recover(saved);
} catch {
  /* A fresh sheet works without storage. */
}
let committed = JSON.stringify(project);
let undo: string[] = [],
  redo: string[] = [];
let plan: Plan | undefined;
let activePass = -1;
let exporting = false;
let zoom = 1,
  guides = false,
  pan = { x: 0, y: 0 },
  spaceDown = false;
let queued = 0,
  geometryKey = "",
  cached: DrawingPath[] = [];
let noticeTimer: number;
const message = (text: string) => {
  window.clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => (get("notice").textContent = ""), 5500);
  get("notice").textContent = text;
};
const sync = mountControls(get("controls"), (key, value, commit) => {
  setField(project, key, value);
  update(commit);
});
const twoInks = get<HTMLInputElement>("two-inks");
const secondColour = get<HTMLInputElement>("vertical-colour");
twoInks.onchange = () => {
  if (twoInks.checked) project.grid.verticalColour = secondColour.value;
  else delete project.grid.verticalColour;
  update();
};
secondColour.onchange = () => {
  project.grid.verticalColour = secondColour.value;
  update();
};
bindPassControls(() => update(false));
function storeValid() {
  if (checkProject(project).length === 0)
    try {
      localStorage.setItem(storageKey, JSON.stringify(project));
    } catch {
      /* File downloads still work. */
    }
}
function update(commit = true) {
  const next = JSON.stringify(project);
  if (commit && next !== committed) {
    undo.push(committed);
    if (undo.length > 50) undo.shift();
    redo = [];
    committed = next;
    storeValid();
  }
  sync(project);
  twoInks.checked = Boolean(project.grid.verticalColour);
  get("vertical-label").hidden = !twoInks.checked;
  if (project.grid.verticalColour)
    secondColour.value = project.grid.verticalColour;
  activePass = -1;
  const preset = get<HTMLSelectElement>("preset");
  const { paper, sphere, grid } = project;
  const span = Math.min(paper.width, paper.height) - 2 * paper.margin;
  const selected = Object.entries(presets).find(
    ([, [r, a, p, s]]) =>
      Math.abs(sphere.radius - clamp((r * span) / 85, 5, 150)) < 1e-7 &&
      sphere.strength === a &&
      sphere.exponent === p &&
      grid.spacingX === s &&
      grid.spacingY === s &&
      Math.abs(sphere.centre.x - paper.width / 2) < 1e-7 &&
      Math.abs(sphere.centre.y - paper.height / 2) < 1e-7,
  );
  preset.value = selected?.[0] ?? "";
  btn("undo").disabled = !undo.length;
  btn("redo").disabled = !redo.length;
  btn("export").disabled = true;
  plan = undefined;
  if (!queued) queued = requestAnimationFrame(render);
}
function fitPreview() {
  const board = get("board"),
    factor =
      Math.min(
        (board.clientWidth - 40) / project.paper.width,
        (board.clientHeight - 35) / project.paper.height,
      ) * zoom;
  sheet.style.width = project.paper.width * factor + "px";
  sheet.style.height = project.paper.height * factor + "px";
  sheet.style.transform = "translate(" + pan.x + "px," + pan.y + "px)";
}
function overlay() {
  const group = document.getElementById("overlay")!;
  group.replaceChildren();
  if (!guides) return;
  const { paper, sphere } = project,
    { x, y } = sphere.centre;
  function guide(tag: string, attrs: Record<string, string | number>) {
    const element = document.createElementNS(ns, tag);
    for (const [key, v] of Object.entries(attrs))
      element.setAttribute(key, String(v));
    group.append(element);
  }
  const style = {
    fill: "none",
    stroke: "#ad5a2f",
    "stroke-width": 0.3,
    "stroke-dasharray": "1.5 1",
  };
  guide("rect", {
    ...style,
    x: paper.margin,
    y: paper.margin,
    width: Math.max(0, paper.width - 2 * paper.margin),
    height: Math.max(0, paper.height - 2 * paper.margin),
  });
  guide("circle", { ...style, cx: x, cy: y, r: sphere.radius });
  for (const [px, id] of [
    [x, "handle-centre"],
    [x + sphere.radius, "handle-radius"],
  ] as const)
    guide("circle", {
      cx: px,
      cy: y,
      r: 1.4,
      fill: "#fcf8e9",
      stroke: "#a4512a",
      "stroke-width": 0.55,
      id,
    });
}
function showErrors(errors: string[]) {
  const box = document.createElement("div");
  box.className = "block";
  const status = document.createElement("div");
  status.className = "status err";
  const title = document.createElement("strong");
  title.textContent = "Export blocked";
  status.append(title);
  for (const error of errors) {
    const note = document.createElement("p");
    note.textContent = error;
    status.append(note);
  }
  box.append(status);
  get("report").replaceChildren(box);
  clearPasses("");
  get("view-label").hidden = true;
  document.getElementById("ink")!.replaceChildren();
  btn("export").disabled = true;
  plan = undefined;
}
// The SVG preview is bounded independently from the export. Every stroke
// keeps its endpoints. The full rounded geometry always drives the files.
function drawPreview() {
  const ink = document.getElementById("ink")!;
  const chosen = plan?.files[activePass];
  const paths = chosen?.paths ?? cached;
  const marks = chosen?.marks ?? plan?.files[0]?.marks ?? [];
  const vertices = paths.reduce((n, line) => n + line.points.length, 0);
  const stride = Math.max(1, Math.ceil(vertices / previewPointLimit));
  const key = JSON.stringify([
    geometryKey,
    activePass,
    plan?.projectId,
    marks.length,
  ]);
  if (ink.getAttribute("data-key") !== key || !ink.childNodes.length) {
    const fragment = document.createDocumentFragment();
    for (const line of [...paths, ...marks]) {
      const path = document.createElementNS(ns, "path");
      const sample =
        stride === 1
          ? line.points
          : line.points.filter(
              (_, i) => i % stride === 0 || i === line.points.length - 1,
            );
      path.setAttribute("d", pathData(sample));
      if (line.colour) path.setAttribute("stroke", line.colour);
      fragment.append(path);
    }
    ink.replaceChildren(fragment);
    ink.setAttribute("data-key", key);
  }
  ink.setAttribute("stroke", project.pen.colour);
  const width = project.pen.width + 2 * project.pen.inkSpread;
  ink.setAttribute(
    "stroke-width",
    String(get<HTMLInputElement>("simulate").checked ? width : 0.09),
  );
  const label = get("view-label");
  label.hidden = !chosen && stride === 1;
  label.textContent = [
    chosen ? "Pass " + chosen.sequence + " · " + chosen.label : "",
    stride > 1 ? "Reduced preview · full detail in export" : "",
  ]
    .filter(Boolean)
    .join(" · ");
  if (plan)
    showPasses(plan, activePass, (index) => {
      activePass = index;
      drawPreview();
    });
}
function refreshButton() {
  const count = plan?.files.length ?? 0;
  btn("export").disabled = exporting || count === 0;
  btn("export").textContent = exporting
    ? "Preparing files…"
    : count > 1
      ? "Export " + count + " passes · ZIP"
      : "Export SVG ↗";
}
function render() {
  if (queued) cancelAnimationFrame(queued);
  queued = 0;
  const { paper, pen, sphere, grid, sampling } = project;
  sheet.setAttribute("viewBox", "0 0 " + paper.width + " " + paper.height);
  get("paper").setAttribute("width", String(paper.width));
  get("paper").setAttribute("height", String(paper.height));
  fitPreview();
  overlay();
  get("paper-caption").textContent =
    paper.format +
    " · " +
    Number(paper.width.toFixed(2)) +
    " × " +
    Number(paper.height.toFixed(2)) +
    " mm";
  get("pen-caption").textContent = pen.profile + " · " + pen.width + " mm";
  const errors = checkProject(project);
  btn("save").disabled = errors.length > 0;
  if (errors.length) {
    showErrors(errors);
    return;
  }
  try {
    const key = JSON.stringify([paper, grid, sphere, sampling]);
    if (key !== geometryKey) {
      cached = assignInk(
        project,
        finalPaths(project, buildDrawing(project, { purpose: "export" })),
      );
      geometryKey = key;
    }
    const analysis = analyse(project);
    try {
      plan = makePlan(project, cached, settings());
    } catch (error) {
      plan = undefined;
      clearPasses(
        error instanceof Error
          ? error.message
          : "Choose another allocation method.",
      );
    }
    drawPreview();
    const stats = plan?.totals ?? statistics(cached);
    get("report").innerHTML = inspector(
      project,
      analysis,
      stats,
      plan?.totals.bytes ?? 0,
    );
    refreshButton();
    const reduce = get("reduce");
    if (reduce && analysis.maxStrength !== null) {
      const pitch = Math.min(
        grid.horizontalEnabled ? grid.spacingY : Infinity,
        grid.verticalEnabled ? grid.spacingX : Infinity,
      );
      const target =
        sphere.strength >= 0
          ? Math.floor(100 * analysis.maxStrength) / 100
          : Math.ceil(100 * (analysis.recommended / pitch - 1)) / 100;
      reduce.onclick = () => {
        sphere.strength = target;
        update();
      };
    }
    const increase = get("increase");
    if (increase) {
      const required =
        Math.ceil((analysis.recommended / analysis.derivative) * 20) / 20;
      if (required > 10) {
        increase.textContent = "Reduce distortion first";
        (increase as HTMLButtonElement).disabled = true;
      } else
        increase.onclick = () => {
          if (grid.horizontalEnabled || grid.linked)
            grid.spacingY = Math.max(required, grid.spacingY);
          if (grid.verticalEnabled || grid.linked)
            grid.spacingX = Math.max(required, grid.spacingX);
          update();
        };
    }
  } catch (error) {
    showErrors([
      error instanceof Error ? error.message : "Cannot generate this drawing.",
    ]);
  }
}
function applyHistory(back: boolean) {
  const from = back ? undo : redo,
    to = back ? redo : undo;
  const value = from.pop();
  if (!value) return;
  to.push(committed);
  committed = value;
  project = JSON.parse(value);
  storeValid();
  update(false);
}
btn("undo").onclick = () => applyHistory(true);
btn("redo").onclick = () => applyHistory(false);
btn("a4-sphere").onclick = () => {
  project = copy(classic);
  setField(project, "paper.format", "A4");
  configure("family");
  resetView();
  update();
};
btn("reset").onclick = () => {
  configure("automatic");
  project = copy(classic);
  resetView();
  update();
};
btn("centre").onclick = () => {
  project.sphere.centre = {
    x: project.paper.width / 2,
    y: project.paper.height / 2,
  };
  update();
};
btn("maxradius").onclick = () => {
  const { x, y } = project.sphere.centre,
    { width, height, margin } = project.paper;
  project.sphere.radius = clamp(
    Math.min(x, y, width - x, height - y) - margin,
    5,
    150,
  );
  fitPosition(project);
  update();
};
const preset = get<HTMLSelectElement>("preset");
preset.add(new Option("Custom settings", ""));
preset.options[0].disabled = true;
for (const name of Object.keys(presets)) preset.add(new Option(name, name));
preset.onchange = () => {
  const name = preset.value as keyof typeof presets,
    [radius, strength, exponent, spacing] = presets[name];
  project.name = name;
  const { paper } = project;
  const short = Math.min(paper.width, paper.height) - 2 * paper.margin;
  Object.assign(project.sphere, {
    radius: clamp((radius * short) / 85, 5, 150),
    strength,
    exponent,
    centre: { x: paper.width / 2, y: paper.height / 2 },
  });
  Object.assign(project.grid, {
    spacingX: spacing,
    spacingY: spacing,
    linked: true,
  });
  fitPosition(project);
  update();
};
let downloads = 0;
function download(
  data: BlobPart,
  type: string,
  suffix: string,
  source = project,
) {
  const link = document.createElement("a"),
    url = URL.createObjectURL(new Blob([data], { type }));
  const date = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  link.href = url;
  link.download =
    "OPS-InvisibleSphere-" +
    source.paper.format +
    "-" +
    source.pen.profile +
    "-" +
    date +
    "-" +
    String(++downloads).padStart(3, "0") +
    "." +
    suffix;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  message("Downloaded " + link.download);
}
btn("export").onclick = async () => {
  if (exporting) return;
  if (queued) render();
  const selected = plan;
  if (!selected) return;
  if (selected.files.length === 1) {
    download(selected.files[0].svg, "image/svg+xml", "svg");
    return;
  }
  exporting = true;
  refreshButton();
  try {
    const image = await previewPng(selected);
    const zip = encodeArchive(selected, image);
    download(new Uint8Array(zip), "application/zip", "zip", selected.project);
  } catch (error) {
    message(
      error instanceof Error ? error.message : "Could not create the archive.",
    );
  } finally {
    exporting = false;
    refreshButton();
  }
};
btn("save").onclick = () =>
  download(JSON.stringify(project, null, 2), "application/json", "json");
const file = get<HTMLInputElement>("file");
btn("open").onclick = () => file.click();
file.onchange = async () => {
  try {
    const chosen = file.files?.[0];
    if (!chosen) return;
    if (chosen.size > fileLimit)
      throw Error("Choose a project smaller than 8 MiB.");
    const text = await chosen.text();
    const loaded = recover(text);
    configure("automatic");
    if (text.trim().startsWith("<")) {
      const details = new DOMParser()
        .parseFromString(text, "image/svg+xml")
        .querySelector("metadata#optical-plot-pass")?.textContent;
      if (details) {
        try {
          const opts = JSON.parse(details)?.options;
          if (
            opts &&
            ["automatic", "single", "family", "colour", "region"].includes(
              opts.mode,
            ) &&
            Number.isInteger(opts.target) &&
            opts.target >= 50000 &&
            opts.target <= 250000 &&
            typeof opts.registration === "boolean"
          )
            configure(opts.mode, opts.target, opts.registration);
        } catch {
          /* A drawing can be recovered independently of the export preferences. */
        }
      }
    }
    project = loaded;
    undo = [];
    redo = [];
    committed = JSON.stringify(project);
    storeValid();
    resetView();
    update(false);
    message("Opened " + chosen.name);
  } catch (error) {
    message(
      error instanceof Error ? error.message : "Could not open the project.",
    );
  } finally {
    file.value = "";
  }
};
function resetView() {
  zoom = 1;
  pan = { x: 0, y: 0 };
  fitPreview();
}
function zoomBy(factor: number) {
  zoom = clamp(zoom * factor, 0.5, 6);
  fitPreview();
}
btn("fit").onclick = resetView;
btn("zoomin").onclick = () => zoomBy(1.25);
btn("zoomout").onclick = () => zoomBy(0.8);
btn("guides").onclick = () => {
  guides = !guides;
  btn("guides").setAttribute("aria-pressed", String(guides));
  overlay();
};
get("simulate").onchange = () => {
  if (plan) drawPreview();
  else render();
};
new ResizeObserver(fitPreview).observe(get("board"));
get("board").addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1);
  },
  { passive: false },
);
function toPaper(e: PointerEvent): Point {
  const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(
    sheet.getScreenCTM()!.inverse(),
  );
  return { x: pt.x, y: pt.y };
}
let drag:
  | {
      start: Point;
      original: Project;
      mode: "pan" | "radius" | "centre";
      client: Point;
      previousPan: Point;
      id: number;
    }
  | undefined;
sheet.onpointerdown = (e) => {
  if (e.button !== 0 || drag) return;
  const start = toPaper(e),
    s = project.sphere;
  const radiusPoint = { x: s.centre.x + s.radius, y: s.centre.y };
  const mode = spaceDown
    ? "pan"
    : guides && distance(start, radiusPoint) < 3.5
      ? "radius"
      : "centre";
  drag = {
    start,
    original: copy(project),
    mode,
    client: { x: e.clientX, y: e.clientY },
    previousPan: { ...pan },
    id: e.pointerId,
  };
  sheet.setPointerCapture(e.pointerId);
};
sheet.onpointermove = (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  if (drag.mode === "pan") {
    pan = {
      x: drag.previousPan.x + e.clientX - drag.client.x,
      y: drag.previousPan.y + e.clientY - drag.client.y,
    };
    fitPreview();
    return;
  }
  const now = toPaper(e),
    s = project.sphere;
  if (drag.mode === "radius") {
    const [lo, hi] = limits(project, {
      key: "sphere.radius",
      min: 5,
      max: 150,
    });
    s.radius = clamp(Math.round(distance(now, s.centre) * 10) / 10, lo, hi);
  } else {
    let dx = now.x - drag.start.x,
      dy = now.y - drag.start.y;
    if (e.shiftKey) {
      if (Math.abs(dx) > Math.abs(dy)) dy = 0;
      else dx = 0;
    }
    s.centre = {
      x: drag.original.sphere.centre.x + dx,
      y: drag.original.sphere.centre.y + dy,
    };
    fitPosition(project);
  }
  update(false);
};
function endDrag(cancel: boolean) {
  if (!drag) return;
  if (cancel) {
    project = drag.original;
    pan = drag.previousPan;
  }
  if (sheet.hasPointerCapture(drag.id)) sheet.releasePointerCapture(drag.id);
  drag = undefined;
  update(!cancel);
}
sheet.onpointerup = () => endDrag(false);
sheet.onpointercancel = () => endDrag(true);
sheet.ondblclick = () => {
  if (guides) btn("centre").click();
  else resetView();
};
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    endDrag(true);
    return;
  }
  if ((e.target as Element).closest("input,select,button,textarea")) return;
  if (e.code === "Space") {
    spaceDown = true;
    e.preventDefault();
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
    e.preventDefault();
    applyHistory(!e.shiftKey);
  }
});
document.addEventListener("keyup", (e) => {
  if (e.code === "Space") spaceDown = false;
});
window.addEventListener("blur", () => {
  spaceDown = false;
  endDrag(true);
});
update(false);
render();
