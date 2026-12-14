export interface Point {
  x: number;
  y: number;
}
export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}
export interface DrawingPath {
  id: string;
  family: string;
  sourceIndex: number;
  sourceCurveId?: string;
  colour?: string;
  closed?: boolean;
  points: Point[];
}
export const paperSizes = {
  A6: [105, 148],
  A5: [148, 210],
  A4: [210, 297],
} as const;
export const nibs = { EF: 0.36, F: 0.46, M: 0.56, B: 0.675 } as const;
export const qualities = {
  draft: { tolerance: 0.05, maximumSegmentLength: 4, maximumDepth: 16 },
  standard: { tolerance: 0.025, maximumSegmentLength: 2, maximumDepth: 20 },
  fine: { tolerance: 0.01, maximumSegmentLength: 1, maximumDepth: 24 },
} as const;
export interface Project {
  schemaVersion: 2;
  algorithmVersion: 1;
  design: "invisible-sphere";
  name: string;
  seed: number;
  paper: {
    format: keyof typeof paperSizes | "Custom";
    orientation: "portrait" | "landscape";
    width: number;
    height: number;
    margin: number;
  };
  grid: {
    geometry: "rectangular";
    verticalColour?: string;
    spacingX: number;
    spacingY: number;
    linked: boolean;
    rotationDegrees: number;
    offsetX: number;
    offsetY: number;
    horizontalEnabled: boolean;
    verticalEnabled: boolean;
    borderEnabled: boolean;
  };
  sphere: {
    centre: Point;
    radius: number;
    strength: number;
    exponent: number;
    preventFolding: boolean;
    allowPartialSphere: boolean;
    autoFit: boolean;
  };
  pen: {
    profile: keyof typeof nibs | "Custom";
    width: number;
    inkSpread: number;
    spacingMultiplier: number;
    colour: string;
  };
  sampling: {
    quality: keyof typeof qualities;
    tolerance: number;
    maximumSegmentLength: number;
    maximumDepth: number;
  };
}
export const classic: Project = {
  schemaVersion: 2,
  algorithmVersion: 1,
  design: "invisible-sphere",
  name: "Classic Sphere",
  seed: 20261214,
  paper: {
    format: "A6",
    orientation: "portrait",
    width: 105,
    height: 148,
    margin: 10,
  },
  grid: {
    geometry: "rectangular",
    spacingX: 1.75,
    spacingY: 1.75,
    linked: true,
    rotationDegrees: 0,
    offsetX: 0,
    offsetY: 0,
    horizontalEnabled: true,
    verticalEnabled: true,
    borderEnabled: false,
  },
  sphere: {
    centre: { x: 52.5, y: 74 },
    radius: 41,
    strength: 0.78,
    exponent: 2,
    preventFolding: true,
    allowPartialSphere: false,
    autoFit: true,
  },
  pen: {
    profile: "EF",
    width: 0.36,
    inkSpread: 0,
    spacingMultiplier: 1.5,
    colour: "#000000",
  },
  sampling: { quality: "standard", ...qualities.standard },
};
/** Upgrade only the format. Leave every numeric setting and algorithm version intact. */
export function migrateProject(value: unknown): unknown {
  if (
    !value ||
    typeof value !== "object" ||
    !("schemaVersion" in value) ||
    value.schemaVersion !== 1 ||
    !("grid" in value) ||
    typeof value.grid !== "object" ||
    !value.grid ||
    Array.isArray(value.grid)
  )
    return value;
  return {
    ...value,
    schemaVersion: 2,
    grid: { geometry: "rectangular", ...value.grid },
  };
}
export function isPenColour(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
}
export function paperBounds(paper: Project["paper"]): Bounds {
  return {
    minX: paper.margin,
    minY: paper.margin,
    maxX: paper.width - paper.margin,
    maxY: paper.height - paper.margin,
  };
}
export const presets = {
  "Classic Sphere": [41, 0.78, 2, 1.75],
  "Gentle Bulge": [40, 0.4, 2, 1.25],
  "Strong Lens": [41, 0.95, 2, 2.5],
  "Concave Bowl": [40, -0.6, 2, 1.75],
  "Concentrated Lens": [41, 0.8, 4, 1.75],
  "Fine Mesh": [40, 0.35, 2, 0.9],
} as const;
