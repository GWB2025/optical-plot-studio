import type { Mode, Options } from "../export/partition";
import type { Plan } from "../export/archive";
import { pointLimit } from "../validation/plotter";

const mode = document.querySelector<HTMLSelectElement>("#export-mode")!;
const target = document.querySelector<HTMLInputElement>("#export-target")!;
const marks = document.querySelector<HTMLInputElement>("#registration")!;
const help = document.getElementById("mode-help")!;
const list = document.getElementById("pass-list")!;
const count = document.getElementById("file-count")!;
const note = document.getElementById("plan-note")!;
const explain: Record<Mode, string> = {
  automatic: "Balance whole strokes across files, keeping each ink separate.",
  single: "One file for one ink, up to 250,000 sampled points.",
  family:
    "Separate rows, columns and border. Large families can span several files.",
  colour: "Group strokes by ink. Enable a second ink to separate the columns.",
  region:
    "Group by the vertical midpoint of each stroke’s bounds. Lines crossing the centre stay intact.",
};
const format = (n: number) => n.toLocaleString("en-GB");
export function settings(): Options {
  return {
    mode: mode.value as Mode,
    target: target.valueAsNumber,
    registration: marks.checked,
  };
}
export function configure(
  next: Mode,
  limit = next === "automatic" ? 200000 : pointLimit,
  registration = false,
) {
  mode.value = next;
  target.disabled = next === "single";
  target.value = String(limit);
  marks.checked = registration;
  help.textContent = explain[next];
}

export function bindPassControls(onChange: () => void) {
  configure("automatic");
  mode.onchange = () => {
    configure(mode.value as Mode, undefined, marks.checked);
    onChange();
  };
  target.onchange = onChange;
  marks.onchange = onChange;
}

export function clearPasses(error: string) {
  count.textContent = "";
  list.replaceChildren();
  note.textContent = error;
  note.classList.toggle("blocked", Boolean(error));
}
export function showPasses(
  plan: Plan,
  selected: number,
  onSelect: (index: number) => void,
) {
  list.replaceChildren();
  note.classList.remove("blocked");
  const multiple = plan.files.length > 1;
  count.textContent = plan.files.length + (multiple ? " files" : " file");
  if (multiple) {
    const all = document.createElement("button");
    all.className = "pass-all";
    all.textContent =
      "All passes · " + format(plan.totals.importPoints) + " points";
    all.setAttribute("aria-pressed", String(selected === -1));
    all.onclick = () => onSelect(-1);
    list.append(all);
  }
  for (const [index, pass] of plan.files.entries()) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "pass-row";
    button.dataset.pass = String(index + 1);
    const pct = (100 * pass.points) / pointLimit;
    const dot = document.createElement("i");
    dot.style.backgroundColor = pass.colour;
    const heading = document.createElement("b");
    heading.append(dot, index + 1 + " · " + pass.label);
    const load = document.createElement("span");
    load.textContent = format(pass.points) + " pts";
    const meter = document.createElement("span");
    meter.className = "meter";
    const fill = document.createElement("span");
    fill.style.width = pct + "%";
    meter.append(fill);
    const details = document.createElement("span");
    details.className = "pass-details";
    details.textContent =
      pass.stats.paths +
      " strokes · " +
      (pass.stats.down / 1000).toFixed(2) +
      " m · " +
      pct.toFixed(1) +
      "%";
    button.append(heading, load, meter, details);
    button.title =
      pass.file +
      " · " +
      pass.colour +
      " · " +
      format(pass.points) +
      " of " +
      format(pointLimit) +
      " points";
    if (multiple) {
      button.setAttribute("aria-pressed", String(index === selected));
      button.onclick = () => onSelect(selected === index ? -1 : index);
    } else button.disabled = true;
    list.append(button);
  }
  const instructions = [];
  if (multiple)
    instructions.push(
      "Select a pass to preview it. Export includes all passes.",
    );
  if (plan.rotate)
    instructions.push("Rotate every file by 90° in SVG Plotter.");
  if (plan.files.some((file) => file.points >= 0.95 * pointLimit))
    instructions.push(
      "Close to the importer limit. Lower the target for more headroom.",
    );
  instructions.push(
    "Use Actual size" + (multiple ? " and keep the sheet fixed." : "."),
  );
  note.textContent = instructions.join(" ");
}
