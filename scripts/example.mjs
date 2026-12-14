import { createServer } from "vite";
import { writeFile } from "node:fs/promises";
const vite = await createServer({
  server: { middlewareMode: true },
  appType: "custom",
});
try {
  const { classic } = await vite.ssrLoadModule("/src/project.ts");
  const { buildDrawing } = await vite.ssrLoadModule(
    "/src/generators/drawing.ts",
  );
  const { serialise } = await vite.ssrLoadModule("/src/export/svg.ts");
  await writeFile(
    "examples/Classic-Sphere-A6-EF.svg",
    serialise(classic, buildDrawing(classic)),
  );
  await writeFile(
    "examples/Classic-Sphere-A6-EF.json",
    JSON.stringify(classic, null, 2) + "\n",
  );
} finally {
  await vite.close();
}
