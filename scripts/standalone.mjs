import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
const dir = resolve("dist");
let html = readFileSync(resolve(dir, "index.html"), "utf8");
const asset = (ref) =>
  readFileSync(resolve(dir, ref.replace(/^\.\//, "")), "utf8");
html = html.replace(
  /<script type="module"[^>]+src="([^"]+)"[^>]*><\/script>/g,
  (_, ref) =>
    '<script type="module">' +
    asset(ref).replaceAll("</script", "<\\/script") +
    "</script>",
);
html = html.replace(
  /<link rel="stylesheet"[^>]+href="([^"]+)"[^>]*>/g,
  (_, ref) => "<style>" + asset(ref) + "</style>",
);
const licence = readFileSync("node_modules/fflate/LICENSE", "utf8");
html += "\n<!-- fflate\n" + licence + "\n-->\n";
writeFileSync(resolve(dir, "Optical-Plot-Studio.html"), html);
