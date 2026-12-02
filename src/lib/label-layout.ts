/**
 * Where shipping labels go on paper. A label is always drawn as a 100 × 150 mm design and then scaled (and turned
 * sideways when that makes it bigger) to fit its spot: one per page on a label printer roll, or several per A4 sheet.
 * Shared by the PDF builder and the print dialog's preview, so the preview matches the PDF.
 */
export const LABEL_DESIGN = { w: 100, h: 150 };
export const A4 = { w: 210, h: 297 };

export const ROLL_SIZES = [
  { key: "100x150", w: 100, h: 150, label: "4 × 6 in", note: "100 × 150 mm · most common" },
  { key: "75x125", w: 75, h: 125, label: "3 × 5 in", note: "75 × 125 mm" },
] as const;

/** Labels per A4 sheet → columns × rows. Matches the common A4 sticker sheets. */
export const SHEET_GRIDS = { 1: [1, 1], 2: [1, 2], 3: [1, 3], 4: [2, 2], 6: [2, 3], 8: [2, 4] } as const;
export type PerSheet = keyof typeof SHEET_GRIDS;
export const PER_SHEET = [1, 2, 3, 4, 6, 8] as const satisfies readonly PerSheet[];

export type LabelLayout = {
  paper: "roll" | "a4";
  /** Label printer: page size in mm. */
  roll: { w: number; h: number };
  perSheet: PerSheet;
  /** Dashed lines between labels on A4, for cutting plain paper. */
  cutLines: boolean;
  /** A4 only: first spot to use (1-based), to finish a half-used sticker sheet. */
  start: number;
};

export const DEFAULT_LAYOUT: LabelLayout = { paper: "roll", roll: { w: 100, h: 150 }, perSheet: 4, cutLines: true, start: 1 };

export const ROLL_LIMITS = { min: 50, max: 300 };

/** Makes a stored or typed layout safe to use. */
export function cleanLayout(x: Partial<LabelLayout> | null | undefined): LabelLayout {
  const d = DEFAULT_LAYOUT;
  const mm = (v: unknown, fb: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(ROLL_LIMITS.max, Math.max(ROLL_LIMITS.min, Math.round(v))) : fb);
  const perSheet = (PER_SHEET as readonly number[]).includes(x?.perSheet as number) ? (x!.perSheet as PerSheet) : d.perSheet;
  const start = Math.min(perSheet, Math.max(1, Math.round(Number(x?.start) || 1)));
  return {
    paper: x?.paper === "a4" ? "a4" : "roll",
    roll: { w: mm(x?.roll?.w, d.roll.w), h: mm(x?.roll?.h, d.roll.h) },
    perSheet,
    cutLines: typeof x?.cutLines === "boolean" ? x.cutLines : d.cutLines,
    start,
  };
}

export type Spot = { x: number; y: number; w: number; h: number };
/** Where one label sits inside a spot: top-left corner of its box on the page, scale, and whether it's turned. */
export type Fit = { x: number; y: number; s: number; rotated: boolean; w: number; h: number };

export function sheet(layout: LabelLayout): { page: { w: number; h: number }; spots: Spot[]; pad: number } {
  if (layout.paper === "roll") return { page: layout.roll, spots: [{ x: 0, y: 0, ...layout.roll }], pad: 0 };
  const [cols, rows] = SHEET_GRIDS[layout.perSheet];
  const w = A4.w / cols;
  const h = A4.h / rows;
  const spots: Spot[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) spots.push({ x: c * w, y: r * h, w, h });
  return { page: A4, spots, pad: 4 };
}

/** Biggest fit of the 100 × 150 design in a spot, turned sideways only when that is clearly bigger. */
export function fit(spot: Spot, pad: number): Fit {
  const W = spot.w - 2 * pad;
  const H = spot.h - 2 * pad;
  const upright = Math.min(W / LABEL_DESIGN.w, H / LABEL_DESIGN.h);
  const turned = Math.min(W / LABEL_DESIGN.h, H / LABEL_DESIGN.w);
  const rotated = turned > upright * 1.05;
  const s = rotated ? turned : upright;
  const w = (rotated ? LABEL_DESIGN.h : LABEL_DESIGN.w) * s;
  const h = (rotated ? LABEL_DESIGN.w : LABEL_DESIGN.h) * s;
  return { x: spot.x + (spot.w - w) / 2, y: spot.y + (spot.h - h) / 2, s, rotated, w, h };
}

/** How many pages `count` labels take. */
export function pagesFor(layout: LabelLayout, count: number) {
  if (layout.paper === "roll") return count;
  return Math.ceil((count + layout.start - 1) / layout.perSheet);
}

export const mmText = (n: number) => `${Math.round(n)}`;
