# Optical Plot Studio v0.2 · Multi-pass preview

[Open the development preview](https://gwb2025.github.io/optical-plot-studio/preview/) · [Open v0.1](https://gwb2025.github.io/optical-plot-studio/) · [Classic Sphere A6 SVG](examples/Classic-Sphere-A6-EF.svg)

A browser-based op art instrument for the Writing Robot T-A4. The first prototype draws an Invisible Sphere by expanding or contracting two families of grid lines around a circular lens. All lengths are in millimetres. The app runs locally in the browser and works offline when you download and open `docs/preview/index.html`.

## Plot the A4 sphere in two passes

1. Choose **A4 · Two-pass sphere** in the preview. This loads the full-density Classic Sphere at 210 × 297 mm with 10 mm margins, a 1.75 mm grid and black 0.36 mm EF nib.
2. Click a pass to inspect its strokes. **All passes** restores the complete artwork. The export button always saves the whole collection.
3. Leave **Registration crosses** off for an unmarked print. For an alignment test, enable the crosses on scrap paper with at least 5 mm margins.
4. Choose **Export 2 passes · ZIP** and extract the folder. Check the combined preview and the instructions in the archive.
5. Fix the paper in place. Use the same origin, A4 portrait, **Actual size** and **Outline paths** for each SVG. Draw Pass-01.svg (159 horizontal strokes), let the ink dry, then draw Pass-02.svg (109 vertical strokes). Recentring each file or moving the paper can shift the two grids.
6. Open either SVG to recover the complete editable project and the pass settings. The JSON file holds the artwork settings. The preview remembers the splitting method, point target and registration choice across reloads. It uses separate autosave slots and can read existing v0.1 settings.

The full artwork measures 61.121 m of pen-down travel. Both passes use the same coordinates and occupy about 87% of the importer’s 250,000-point capacity. Physical alignment depends on the machine returning accurately to its origin.

## Choose a splitting method

| Mode | Behaviour |
| --- | --- |
| Automatic | Balances contiguous strokes with a default target of 200,000 points per file. The full-density A4 example takes three files. |
| Single SVG | Keeps one ink in one file up to 250,000 points. |
| By grid family | Keeps rows, columns and any border in separate files. Defaults to 250,000 points per file. |
| By colour | Groups strokes by ink. Choose a second colour for the columns to use two pens. |
| By region | Uses the vertical midpoint of each stroke’s bounding box to assign upper and lower groups. A stroke may extend across the centreline. |

Every multi-pass mode keeps different inks separate. Change the target from 50,000 to 250,000 points to control the file count. The partitioner keeps a stroke intact whenever it fits, splitting an oversized stroke at an existing vertex. Repeated margin crosses count towards each pass. The inspector shows estimated import points and pen travel per file. The ZIP includes numbered SVG files, a combined PNG, project.json, manifest.json and Plotting-Instructions.txt. Single-file designs download directly as SVG.

## Make a first A6 plot

1. Select **Classic Sphere**. The initial sheet is an A6 portrait postcard with a 10 mm centreline margin, a 41 mm lens, a 1.75 mm grid and a 0.36 mm EF pen.
2. Move **Distortion strength** to zero to see the underlying grid. Increase it to 0.78 for the reference sphere. **Undo** restores the previous adjustment.
3. Adjust the centre by dragging on the sheet. Turn on **Guides** and drag the handle on the right of the circle to change its radius. The centre and radius are constrained by the margins unless **Allow partial sphere** is selected. Space-drag pans a magnified view. **Fit** restores the whole sheet.
4. Expand **Pen** to choose a nib, colour and ink spread. The inspector predicts the tightest spacing and reports stroke lengths and estimated importer workload. Pen dimensions are nominal until calibrated on paper.
5. Choose **Export SVG** and open the file in SVG Plotter using **Actual size**, **A6** and **Outline paths**. Select the paper orientation indicated by the inspector. Each stroke is a separate SVG path.
6. Reopen the SVG or its companion JSON project to resume editing. Changes are also retained in this browser when local storage is available.

## Mathematical reference

For a point at normalised radius ρ inside the disk the displacement multiplies its vector from the centre by `1 + A(1 − ρ²)^p`. The exterior is unchanged. At the defaults the centre magnification is 1.78 and the minimum radial stretch is 0.376. The 122 independent paths comprise 49 columns and 73 rows. Setting the strength to zero gives an exact pen-down length of 12.477 m.

The displayed minimum spacing uses the smaller active pitch times the minimum stretch of the non-folding map. This is a conservative analytical prediction for the ideal grid. Sampling, ink spread and paper fibres affect the drawn result. The default prediction is 0.658 mm against a recommended 0.540 mm. The margin describes centrelines. Ink can extend half the effective width beyond a line endpoint. Travel statistics exclude homing, initial placement and final parking.

The T-A4 estimate models the resampling in [the reference importer](https://github.com/GWB2025/svg-plotter-ta4/blob/aa5324f9f17bf45048a0b0272232b5c7820b1a8b/assets/svg-import.js). Its 250,000-point limit is separate from the SVG vertex count. Browser float arithmetic can slightly affect the resampled count. No hardware connection is required to use the studio.

## Develop and verify

Use Node.js 22 with npm.

```sh
npm ci
npm test
npm run dev
```

`npm run build` type-checks TypeScript and produces a Vite site and a self-contained offline edition at `dist/Optical-Plot-Studio.html`. To update the checked-in Pages build, copy that file to `docs/preview/index.html`. Run `node scripts/example.mjs` to regenerate the reference SVG and JSON.

```sh
npm run build
npx playwright install chromium
npm run test:browser
```

The browser checks use the standalone file, exact SVG round trips, pointer controls, history, recovery, pen changes and viewport sizes. Set `CHROME_PATH` to use a separately installed Chrome executable. Set `TA4_IMPORTER` to the path to the reference importer's JavaScript to include the actual-size import test. CI checks the importer revision and records the browser screenshots and import result.

| Source | Responsibility |
| --- | --- |
| `src/project.ts` | Project schema, pen profiles and paper sizes |
| `src/core` | Millimetre geometry and clipping |
| `src/generators` | Sphere mapping, analytical derivative, grid sampling |
| `src/validation` | Parameter checks, predicted spacing, travel and importer estimates |
| `src/export` | Rounded geometry, SVG export and settings recovery |
| `src/ui`, `src/main.ts` | Controls, inspector, history and interactive sheet |
| `examples` | Reproducible A6 reference files |
| `docs/preview/index.html` | Standalone application served by GitHub Pages |

## Physical acceptance

Use the same EF nib for the A6 reference, the 3.10 mm single-pass A4 sphere and the 1.75 mm two-pass A4 sphere. For each, record paper, nib, ink, elapsed time, feathering and any visible joins. On a registration test sheet, measure the displacement of each pair of crosses after the second pass. The initial target is at most 0.2 mm. Record both readings before judging registration.

